import { Prisma } from "@prisma/client";
import {
  ANNUAL_CALENDAR_TEMPLATES,
  OPEN_TASK_STATUSES,
  SEASON_ERROR_CODES,
  calendarTemplateFamily,
  computeCompletionAdjustments,
  isoDateInZone,
  localNoonInZone,
  type ActiveSeasonSchedulePreview,
  type ApplyScheduleInput,
  type ApplyScheduleResult,
  type TaskAdjustment,
  type TaskScheduleMeta,
  type UndoAdjustmentItem,
  type UndoAdjustmentsResult,
  type VarietyHarvestTags,
  type VarietyProfiles,
} from "@vineyard/shared";
import { prisma } from "../../db/prisma.js";
import {
  parseTaskScheduleMeta,
  parseVarietyHarvestTags,
  parseVarietyProfiles,
} from "../../lib/serialize.js";
import { HttpError } from "../../middleware/error-handler.js";
import {
  buildLocationBasedSeasonCalendar,
  buildVarietySuggestions,
  fetchTenYearClimateHistory,
  resolveLocationTaskDefaults,
} from "../seasons/season-calendar.js";
import { withSeasonWrite } from "../seasons/season-routing.js";
import {
  assertSeasonWritable,
  buildFixedCalendarTasks,
  isVineyardDormant,
} from "../seasons/seasons.service.js";

const TEMPLATE_BY_KEY = new Map(
  ANNUAL_CALENDAR_TEMPLATES.map((t) => [t.templateKey, t]),
);

function parseVarietyCatalog(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0,
  );
}

/**
 * Preview a location + variety phenology schedule for the vineyard's current ACTIVE season.
 * Marks already-present tasks as `alreadyExists: true` and unchecked so power users can
 * build or top up their season schedule at any time without closing the season.
 */
export async function getActiveSeasonSchedulePreview(
  vineyardId: string,
  options: {
    fetchClimateHistory?: typeof fetchTenYearClimateHistory;
  } = {},
): Promise<ActiveSeasonSchedulePreview> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }

  const dormant = await isVineyardDormant(prisma, vineyardId);
  if (dormant.dormant) {
    throw new HttpError(
      409,
      SEASON_ERROR_CODES.VINEYARD_DORMANT,
      "Start a new season first before building a schedule.",
    );
  }

  const activeSeason = await prisma.season.findFirst({
    where: { vineyardId, status: "active" },
    orderBy: [{ year: "desc" }],
  });

  const timeZone = vineyard.timezone || "America/Chicago";
  const targetYear =
    activeSeason?.year ??
    Number(isoDateInZone(new Date(), timeZone).slice(0, 4));
  const seasonId = activeSeason?.id ?? "";
  const declinedList = activeSeason?.declinedTemplateKeys ?? [];

  const [rows, existingTasks] = await Promise.all([
    prisma.row.findMany({
      where: { vineyardId, deletedAt: null, status: { not: "retired" } },
      select: { variety: true },
    }),
    prisma.task.findMany({
      where: {
        vineyardId,
        ...(activeSeason ? { seasonId: activeSeason.id } : {}),
        deletedAt: null,
      },
      select: { templateKey: true, title: true },
    }),
  ]);

  const catalogSet = new Set<string>(parseVarietyCatalog(vineyard.varietyCatalog));
  for (const r of rows) {
    const v = r.variety.trim();
    if (v) catalogSet.add(v);
  }
  const catalog = [...catalogSet];

  const currentTags = parseVarietyHarvestTags(vineyard.varietyHarvestTags);
  const currentProfiles = parseVarietyProfiles(vineyard.varietyProfiles);
  const varieties = buildVarietySuggestions(catalog, currentTags, currentProfiles);

  const existingKeys = new Set(
    existingTasks
      .map((t) => t.templateKey)
      .filter((k): k is string => typeof k === "string" && k.length > 0),
  );
  const existingTitles = new Set(existingTasks.map((t) => t.title));
  const existingFamilies = new Set([...existingKeys].map(calendarTemplateFamily));
  const declinedKeys = new Set(declinedList);

  const fetcher = options.fetchClimateHistory ?? fetchTenYearClimateHistory;
  const historyDays = await fetcher({
    lat: vineyard.lat != null ? Number(vineyard.lat.toString()) : null,
    lng: vineyard.lng != null ? Number(vineyard.lng.toString()) : null,
    address: vineyard.address,
    timezone: timeZone,
  });

  const decorateTasks = (
    rawTasks: ActiveSeasonSchedulePreview["tasks"],
    isFixedFallback: boolean,
  ) =>
    rawTasks.map((task) => {
      const alreadyExists =
        existingKeys.has(task.templateKey) ||
        existingTitles.has(task.title) ||
        (isFixedFallback &&
          existingFamilies.has(calendarTemplateFamily(task.templateKey)));
      const declined = declinedKeys.has(task.templateKey);
      return {
        ...task,
        alreadyExists,
        checked: !alreadyExists && !declined,
      };
    });

  if (historyDays && historyDays.length >= 300) {
    const computed = buildLocationBasedSeasonCalendar({
      targetYear,
      historyDays,
      varieties: catalog,
      confirmedTags: currentTags,
      varietyProfiles: currentProfiles,
    });
    if (computed) {
      return {
        seasonId,
        year: targetYear,
        calendarSource: "location",
        calendarNote: `Dates estimated from ${computed.climateSummary.yearsAnalyzed} years of historical weather for ${vineyard.address}. Adjust any date or uncheck tasks you do not need.`,
        climateSummary: computed.climateSummary,
        varieties,
        tasks: decorateTasks(computed.tasks, false),
        existingTaskCount: existingTasks.length,
      };
    }
  }

  return {
    seasonId,
    year: targetYear,
    calendarSource: "fixed_fallback",
    calendarNote:
      "Historical weather was unavailable for this location, so standard fixed calendar dates are shown. You can edit any date before applying.",
    climateSummary: null,
    varieties,
    tasks: decorateTasks(buildFixedCalendarTasks(targetYear), true),
    existingTaskCount: existingTasks.length,
  };
}

/**
 * Apply reviewed schedule tasks (and optional confirmed variety profiles/tags) to the
 * vineyard's active season. Skips tasks that already exist on the season.
 */
export async function applyActiveSeasonSchedule(
  vineyardId: string,
  input: ApplyScheduleInput,
  now: Date = new Date(),
): Promise<ApplyScheduleResult> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }

  const dormant = await isVineyardDormant(prisma, vineyardId);
  if (dormant.dormant) {
    throw new HttpError(
      409,
      SEASON_ERROR_CODES.VINEYARD_DORMANT,
      "Start a new season first before applying a schedule.",
    );
  }

  const timeZone = vineyard.timezone || "America/Chicago";

  return withSeasonWrite(
    vineyardId,
    async (tx, seasonId) => {
      const season = await tx.season.findUnique({
        where: { id: seasonId },
        select: {
          id: true,
          year: true,
          status: true,
          declinedTemplateKeys: true,
        },
      });
      if (!season || season.status !== "active") {
        throw new HttpError(
          409,
          SEASON_ERROR_CODES.VINEYARD_DORMANT,
          "Start a new season first before applying a schedule.",
        );
      }

      if (input.varietyHarvestTags || input.varietyProfiles) {
        const mergedProfiles: VarietyProfiles = {
          ...parseVarietyProfiles(vineyard.varietyProfiles),
          ...(input.varietyProfiles ?? {}),
        };
        const mergedTags: VarietyHarvestTags = {
          ...parseVarietyHarvestTags(vineyard.varietyHarvestTags),
          ...(input.varietyHarvestTags ?? {}),
        };
        if (input.varietyProfiles) {
          for (const [name, profile] of Object.entries(input.varietyProfiles)) {
            if (profile.harvest) mergedTags[name] = profile.harvest;
          }
        }
        if (input.varietyHarvestTags) {
          for (const [name, timing] of Object.entries(input.varietyHarvestTags)) {
            mergedProfiles[name] = {
              ...(mergedProfiles[name] ?? {}),
              harvest: timing,
            };
          }
        }
        await tx.vineyard.update({
          where: { id: vineyardId },
          data: {
            varietyHarvestTags: mergedTags as unknown as Prisma.InputJsonValue,
            varietyProfiles: mergedProfiles as unknown as Prisma.InputJsonValue,
          },
        });
      }

      const existingTasks = await tx.task.findMany({
        where: { vineyardId, seasonId, deletedAt: null },
        select: { templateKey: true },
      });
      const seenKeys = new Set(
        existingTasks
          .map((t) => t.templateKey)
          .filter((k): k is string => typeof k === "string" && k.length > 0),
      );

      const declinedKeys = new Set<string>(season.declinedTemplateKeys);
      const checkedKeys = new Set(
        input.tasks.filter((t) => t.checked).map((t) => t.templateKey.trim()),
      );

      for (const item of input.tasks) {
        const key = item.templateKey.trim();
        if (!key) continue;
        if (item.checked) {
          declinedKeys.delete(key);
        } else if (!seenKeys.has(key) && !checkedKeys.has(key)) {
          declinedKeys.add(key);
        }
      }

      const nextDeclined = [...declinedKeys].sort();
      const prevDeclined = [...season.declinedTemplateKeys].sort();
      if (
        nextDeclined.length !== prevDeclined.length ||
        nextDeclined.some((k, idx) => k !== prevDeclined[idx])
      ) {
        await tx.season.update({
          where: { id: seasonId },
          data: { declinedTemplateKeys: nextDeclined },
        });
      }

      const catalog = parseVarietyCatalog(vineyard.varietyCatalog);
      let createdTaskCount = 0;
      let skippedExistingCount = 0;

      for (const item of input.tasks) {
        if (!item.checked) continue;
        const key = item.templateKey.trim();
        if (!key) continue;
        if (seenKeys.has(key)) {
          skippedExistingCount += 1;
          continue;
        }

        const fixedTemplate = TEMPLATE_BY_KEY.get(key);
        const locDefaults = fixedTemplate
          ? null
          : resolveLocationTaskDefaults(key, catalog);
        const fallback = fixedTemplate ?? locDefaults;

        const title = item.title?.trim() || fallback?.title || key;
        const body = item.body ?? fallback?.body ?? "";
        const relatedActivityType =
          item.relatedActivityType !== undefined
            ? item.relatedActivityType
            : (fallback?.relatedActivityType ?? null);
        const stage = item.stage ?? fallback?.stage ?? null;
        const variety =
          item.variety !== undefined
            ? item.variety
            : (locDefaults?.variety ?? null);
        const dueAt = localNoonInZone(item.dueDate, timeZone);
        const scheduleMeta: TaskScheduleMeta | null = item.scheduleMeta
          ? {
              ...item.scheduleMeta,
              originalDueAt:
                item.scheduleMeta.originalDueAt ?? dueAt.toISOString(),
            }
          : null;

        await tx.task.create({
          data: {
            vineyardId,
            seasonId,
            rowId: null,
            type: "maintenance",
            title,
            body,
            dueAt,
            status: "pending",
            relatedActivityType,
            templateKey: key,
            stage,
            variety,
            ...(scheduleMeta
              ? {
                  scheduleMeta:
                    scheduleMeta as unknown as Prisma.InputJsonValue,
                }
              : {}),
          },
        });
        seenKeys.add(key);
        createdTaskCount += 1;
      }

      return {
        seasonId,
        year: season.year,
        createdTaskCount,
        skippedExistingCount,
      };
    },
    now,
  );
}

/**
 * Transactional helper: when a task is completed, automatically slide downstream
 * unlocked cadence/dependent tasks in the same season and record audit reasons.
 */
export async function applyCompletionAdjustmentsTx(
  tx: Prisma.TransactionClient,
  input: {
    vineyardId: string;
    seasonId: string | null;
    completedTask: {
      id: string;
      templateKey: string | null;
      title: string;
    };
    completedAt: Date;
    timeZone: string;
  },
): Promise<TaskAdjustment[]> {
  if (!input.seasonId || !input.completedTask.templateKey) return [];

  const season = await tx.season.findUnique({
    where: { id: input.seasonId },
    select: { year: true, status: true },
  });
  if (!season || season.status === "closed") return [];

  const openTasks = await tx.task.findMany({
    where: {
      vineyardId: input.vineyardId,
      seasonId: input.seasonId,
      deletedAt: null,
      status: { in: [...OPEN_TASK_STATUSES] },
    },
    select: {
      id: true,
      templateKey: true,
      title: true,
      dueAt: true,
      status: true,
      scheduleMeta: true,
    },
  });

  const metaById = new Map<string, TaskScheduleMeta | null>();
  const adjustable = openTasks.map((t) => {
    const meta = parseTaskScheduleMeta(t.scheduleMeta);
    metaById.set(t.id, meta);
    return {
      id: t.id,
      templateKey: t.templateKey,
      title: t.title,
      dueAt: t.dueAt,
      status: t.status,
      scheduleMeta: meta,
    };
  });

  const completedDateIso = isoDateInZone(input.completedAt, input.timeZone);
  const adjustments = computeCompletionAdjustments({
    completedTask: input.completedTask,
    completedDateIso,
    seasonTasks: adjustable,
    seasonYear: season.year,
    timeZone: input.timeZone,
  });

  const adjustedAtIso = new Date().toISOString();
  for (const adj of adjustments) {
    const existingMeta = metaById.get(adj.taskId);
    const nextMeta: TaskScheduleMeta = {
      anchorType: existingMeta?.anchorType ?? "after_task",
      ...(existingMeta ?? {}),
      originalDueAt: existingMeta?.originalDueAt ?? adj.previousDueAt,
      lastAdjustedAt: adjustedAtIso,
      lastAdjustedReason: adj.reason,
    };

    await tx.task.update({
      where: { id: adj.taskId },
      data: {
        dueAt: new Date(adj.newDueAt),
        scheduleMeta: nextMeta as unknown as Prisma.InputJsonValue,
      },
    });
  }

  return adjustments;
}

/**
 * Revert a batch of recent auto-adjustments (triggered by the 1-click "Undo shifts" banner).
 */
export async function undoScheduleAdjustments(
  vineyardId: string,
  adjustments: UndoAdjustmentItem[],
): Promise<UndoAdjustmentsResult> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
    select: { id: true },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }

  return prisma.$transaction(async (tx) => {
    const revertedTaskIds: string[] = [];

    for (const item of adjustments) {
      const prevDate = new Date(item.previousDueAt);
      if (Number.isNaN(prevDate.getTime())) {
        throw new HttpError(
          400,
          "VALIDATION_ERROR",
          "Invalid previousDueAt timestamp",
        );
      }

      const existing = await tx.task.findFirst({
        where: { id: item.taskId, vineyardId, deletedAt: null },
        include: { season: { select: { status: true } } },
      });
      if (!existing) continue;

      await assertSeasonWritable(tx, existing);

      const meta = parseTaskScheduleMeta(existing.scheduleMeta);
      const nextMeta: TaskScheduleMeta | null = meta
        ? {
            ...meta,
            lastAdjustedAt: null,
            lastAdjustedReason: null,
          }
        : null;

      await tx.task.update({
        where: { id: existing.id },
        data: {
          dueAt: prevDate,
          ...(nextMeta
            ? { scheduleMeta: nextMeta as unknown as Prisma.InputJsonValue }
            : {}),
        },
      });
      revertedTaskIds.push(existing.id);
    }

    return {
      revertedCount: revertedTaskIds.length,
      revertedTaskIds,
    };
  });
}
