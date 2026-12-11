import { Prisma } from "@prisma/client";
import {
  OPEN_TASK_STATUSES,
  SEASON_CALENDAR_RULES,
  SEASON_ERROR_CODES,
  addDaysToIsoDate,
  buildMilestoneId,
  computeMilestoneShiftPreview,
  diffIsoDates,
  isoDateInZone,
  seasonClimatePaceSchema,
  type MilestonePreviewResult,
  type ObservedMilestone,
  type PhenologyMilestone,
  type PreviewMilestoneInput,
  type RecordMilestoneInput,
  type RecordMilestoneResult,
  type SeasonMilestonesResponse,
  type TaskAdjustment,
  type TaskScheduleMeta,
} from "@vineyard/shared";
import { prisma } from "../../db/prisma.js";
import {
  parseSeasonMilestones,
  parseTaskScheduleMeta,
  parseVarietyProfiles,
} from "../../lib/serialize.js";
import { HttpError } from "../../middleware/error-handler.js";
import {
  computeClimateMilestones,
  doyToIsoDate,
  fetchTenYearClimateHistory,
} from "../seasons/season-calendar.js";
import { withSeasonWrite } from "../seasons/season-routing.js";
import {
  assertSeasonWritable,
  isVineyardDormant,
} from "../seasons/seasons.service.js";

function baselineDateFromMilestonesOrFallback(input: {
  milestone: PhenologyMilestone;
  variety: string | null;
  seasonYear: number;
  savedClimatePace: unknown;
  varietyProfiles: ReturnType<typeof parseVarietyProfiles>;
  climateMilestones: ReturnType<typeof computeClimateMilestones> | null;
}): string | null {
  const {
    milestone,
    variety,
    seasonYear,
    savedClimatePace,
    varietyProfiles,
    climateMilestones,
  } = input;

  const parsedPace = seasonClimatePaceSchema.safeParse(savedClimatePace);
  const paceProj = parsedPace.success ? parsedPace.data.projectedMilestones : null;

  const budOffset = (() => {
    if (!variety) return 0;
    const timing = varietyProfiles[variety]?.budBreak;
    if (timing === "early") return SEASON_CALENDAR_RULES.budBreak.earlyOffsetDays;
    if (timing === "late") return SEASON_CALENDAR_RULES.budBreak.lateOffsetDays;
    return 0;
  })();

  if (milestone === "bud_break") {
    const base =
      paceProj?.budBreak ??
      (climateMilestones
        ? doyToIsoDate(seasonYear, climateMilestones.budBreakDoy)
        : `${seasonYear}-04-15`);
    return addDaysToIsoDate(base, budOffset);
  }
  if (milestone === "bloom") {
    return (
      paceProj?.bloom ??
      (climateMilestones
        ? doyToIsoDate(seasonYear, climateMilestones.bloomDoy)
        : `${seasonYear}-06-01`)
    );
  }
  if (milestone === "veraison") {
    return (
      paceProj?.veraison ??
      (climateMilestones
        ? doyToIsoDate(seasonYear, climateMilestones.veraisonDoy)
        : `${seasonYear}-07-25`)
    );
  }
  if (milestone === "first_harvest") {
    const harvestBand = variety ? varietyProfiles[variety]?.harvest : undefined;
    if (harvestBand === "early") {
      return (
        paceProj?.harvestEarly ??
        (climateMilestones
          ? doyToIsoDate(seasonYear, climateMilestones.harvestEarlyDoy)
          : `${seasonYear}-08-25`)
      );
    }
    if (harvestBand === "late") {
      return (
        paceProj?.harvestLate ??
        (climateMilestones
          ? doyToIsoDate(seasonYear, climateMilestones.harvestLateDoy)
          : `${seasonYear}-09-25`)
      );
    }
    return (
      paceProj?.harvestMid ??
      (climateMilestones
        ? doyToIsoDate(seasonYear, climateMilestones.harvestMidDoy)
        : `${seasonYear}-09-10`)
    );
  }
  if (milestone === "dormancy") {
    return climateMilestones?.firstFallFrostDoy != null
      ? doyToIsoDate(seasonYear, climateMilestones.firstFallFrostDoy)
      : `${seasonYear}-11-01`;
  }
  return null;
}

/**
 * List observed phenology milestones for the active season alongside the most recent
 * closed season's milestones for multi-year comparison.
 */
export async function getSeasonMilestones(
  vineyardId: string,
): Promise<SeasonMilestonesResponse> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
    select: { id: true, timezone: true },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }

  const timeZone = vineyard.timezone || "America/Chicago";
  const seasons = await prisma.season.findMany({
    where: { vineyardId },
    orderBy: [{ year: "desc" }],
    select: { id: true, year: true, status: true, milestones: true },
  });

  const active = seasons.find((s) => s.status === "active") ?? null;
  const lastClosed = seasons.find((s) => s.status === "closed") ?? null;

  const year = active?.year ?? Number(isoDateInZone(new Date(), timeZone).slice(0, 4));
  return {
    seasonId: active?.id ?? "",
    year,
    milestones: active ? parseSeasonMilestones(active.milestones) : [],
    previousYear: lastClosed?.year ?? null,
    previousYearMilestones: lastClosed
      ? parseSeasonMilestones(lastClosed.milestones)
      : [],
  };
}

/**
 * Preview downstream schedule shifts when a grower prepares to log an observed milestone.
 */
export async function previewMilestoneObservation(
  vineyardId: string,
  input: PreviewMilestoneInput,
): Promise<MilestonePreviewResult> {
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
      "Start a new season first before recording observed milestones.",
    );
  }

  const timeZone = vineyard.timezone || "America/Chicago";
  const activeSeason = await prisma.season.findFirst({
    where: { vineyardId, status: "active" },
    orderBy: [{ year: "desc" }],
  });

  const seasonYear =
    activeSeason?.year ?? Number(isoDateInZone(new Date(), timeZone).slice(0, 4));
  const varietyProfiles = parseVarietyProfiles(vineyard.varietyProfiles);

  let climateMilestones: ReturnType<typeof computeClimateMilestones> = null;
  if (!activeSeason?.climatePace) {
    const historyDays = await fetchTenYearClimateHistory({
      lat: vineyard.lat != null ? Number(vineyard.lat.toString()) : null,
      lng: vineyard.lng != null ? Number(vineyard.lng.toString()) : null,
      address: vineyard.address,
      timezone: timeZone,
    });
    if (historyDays && historyDays.length >= 300) {
      climateMilestones = computeClimateMilestones(historyDays, seasonYear);
    }
  }

  const baselineDateIso = baselineDateFromMilestonesOrFallback({
    milestone: input.milestone,
    variety: input.variety,
    seasonYear,
    savedClimatePace: activeSeason?.climatePace ?? null,
    varietyProfiles,
    climateMilestones,
  });

  const openTasks = await prisma.task.findMany({
    where: {
      vineyardId,
      ...(activeSeason ? { seasonId: activeSeason.id } : {}),
      deletedAt: null,
      status: { in: [...OPEN_TASK_STATUSES] },
    },
    select: {
      id: true,
      templateKey: true,
      title: true,
      dueAt: true,
      status: true,
      relatedActivityType: true,
      stage: true,
      variety: true,
      scheduleMeta: true,
    },
  });

  return computeMilestoneShiftPreview({
    milestone: input.milestone,
    variety: input.variety,
    observedDateIso: input.observedDate,
    baselineDateIso,
    openTasks: openTasks.map((t) => ({
      id: t.id,
      templateKey: t.templateKey,
      title: t.title,
      dueAt: t.dueAt,
      status: t.status,
      relatedActivityType: t.relatedActivityType,
      stage: t.stage,
      variety: t.variety,
      scheduleMeta: parseTaskScheduleMeta(t.scheduleMeta),
    })),
    existingMilestones: activeSeason
      ? parseSeasonMilestones(activeSeason.milestones)
      : [],
    seasonYear,
    timeZone,
  });
}

/**
 * Record (upsert) an observed phenology milestone on the active season and atomically
 * apply any user-approved downstream schedule shifts, returning adjustments[] for Undo.
 */
export async function recordMilestoneObservation(
  vineyardId: string,
  input: RecordMilestoneInput,
  actorId: string,
  now: Date = new Date(),
): Promise<RecordMilestoneResult> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
    select: { id: true, timezone: true },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }

  const dormant = await isVineyardDormant(prisma, vineyardId);
  if (dormant.dormant) {
    throw new HttpError(
      409,
      SEASON_ERROR_CODES.VINEYARD_DORMANT,
      "Start a new season first before recording observed milestones.",
    );
  }

  const timeZone = vineyard.timezone || "America/Chicago";

  return withSeasonWrite(
    vineyardId,
    async (tx, seasonId) => {
      const season = await tx.season.findUnique({
        where: { id: seasonId },
        select: { id: true, year: true, status: true, milestones: true },
      });
      if (!season || season.status !== "active") {
        throw new HttpError(
          409,
          SEASON_ERROR_CODES.VINEYARD_DORMANT,
          "Start a new season first before recording observed milestones.",
        );
      }

      const existing = parseSeasonMilestones(season.milestones);
      const id = buildMilestoneId(input.milestone, input.variety);
      const recorded: ObservedMilestone = {
        id,
        milestone: input.milestone,
        variety: input.variety,
        observedDate: input.observedDate,
        notes: input.notes ?? null,
        source: "manual",
        recordedBy: actorId,
        recordedAt: now.toISOString(),
      };

      const nextList = [
        ...existing.filter((m) => m.id !== id),
        recorded,
      ].sort(
        (a, b) =>
          a.observedDate.localeCompare(b.observedDate) ||
          a.milestone.localeCompare(b.milestone),
      );

      await tx.season.update({
        where: { id: seasonId },
        data: {
          milestones: nextList as unknown as Prisma.InputJsonValue,
        },
      });

      const adjustments: TaskAdjustment[] = [];
      const adjustedAtIso = now.toISOString();

      for (const shift of input.applyShifts ?? []) {
        const nextDue = new Date(shift.newDueAt);
        if (Number.isNaN(nextDue.getTime())) continue;

        const task = await tx.task.findFirst({
          where: {
            id: shift.taskId,
            vineyardId,
            seasonId,
            deletedAt: null,
            status: { in: [...OPEN_TASK_STATUSES] },
          },
          include: { season: { select: { status: true } } },
        });
        if (!task) continue;
        await assertSeasonWritable(tx, task);

        const prevMeta = parseTaskScheduleMeta(task.scheduleMeta);
        if (prevMeta?.dateLocked) continue;

        const prevIso = isoDateInZone(task.dueAt, timeZone);
        const nextIso = isoDateInZone(nextDue, timeZone);
        const deltaDays = diffIsoDates(nextIso, prevIso);
        if (deltaDays === 0) continue;

        const nextMeta: TaskScheduleMeta = {
          anchorType: prevMeta?.anchorType ?? "milestone_gdd",
          ...(prevMeta ?? {}),
          originalDueAt: prevMeta?.originalDueAt ?? task.dueAt.toISOString(),
          lastAdjustedAt: adjustedAtIso,
          lastAdjustedReason: shift.reason,
        };

        await tx.task.update({
          where: { id: task.id },
          data: {
            dueAt: nextDue,
            scheduleMeta: nextMeta as unknown as Prisma.InputJsonValue,
          },
        });

        adjustments.push({
          taskId: task.id,
          templateKey: task.templateKey,
          title: task.title,
          previousDueAt: task.dueAt.toISOString(),
          newDueAt: nextDue.toISOString(),
          deltaDays,
          reason: shift.reason,
        });
      }

      return {
        seasonId,
        year: season.year,
        milestone: recorded,
        milestones: nextList,
        adjustments,
      };
    },
    now,
  );
}

/**
 * Remove a recorded milestone from the active season.
 */
export async function deleteMilestoneObservation(
  vineyardId: string,
  milestoneId: string,
): Promise<{ seasonId: string; milestones: ObservedMilestone[] }> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
    select: { id: true },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }

  return prisma.$transaction(async (tx) => {
    const activeSeason = await tx.season.findFirst({
      where: { vineyardId, status: "active" },
      orderBy: [{ year: "desc" }],
      select: { id: true, status: true, milestones: true },
    });
    if (!activeSeason) {
      throw new HttpError(404, "NOT_FOUND", "No active season found");
    }

    const existing = parseSeasonMilestones(activeSeason.milestones);
    const nextList = existing.filter((m) => m.id !== milestoneId);
    if (nextList.length === existing.length) {
      throw new HttpError(404, "NOT_FOUND", "Milestone not found");
    }

    await tx.season.update({
      where: { id: activeSeason.id },
      data: { milestones: nextList as unknown as Prisma.InputJsonValue },
    });

    return { seasonId: activeSeason.id, milestones: nextList };
  });
}

/**
 * Transactional hook called inside POST /harvests: automatically records the first
 * harvest date for a variety on Season.milestones if not already recorded.
 */
export async function autoRecordFirstHarvestMilestoneTx(
  tx: Prisma.TransactionClient,
  input: {
    seasonId: string | null;
    variety: string;
    harvestedAt: Date;
    timeZone: string;
    actorId?: string | null;
  },
): Promise<ObservedMilestone | null> {
  if (!input.seasonId) return null;
  const varietyName = input.variety.trim();
  if (!varietyName) return null;

  const season = await tx.season.findUnique({
    where: { id: input.seasonId },
    select: { id: true, status: true, milestones: true },
  });
  if (!season || season.status === "closed") return null;

  const existing = parseSeasonMilestones(season.milestones);
  const id = buildMilestoneId("first_harvest", varietyName);
  const alreadyRecorded = existing.some(
    (m) =>
      m.id === id ||
      (m.milestone === "first_harvest" &&
        m.variety?.trim().toLowerCase() === varietyName.toLowerCase()),
  );
  if (alreadyRecorded) return null;

  const entry: ObservedMilestone = {
    id,
    milestone: "first_harvest",
    variety: varietyName,
    observedDate: isoDateInZone(input.harvestedAt, input.timeZone),
    notes: "Auto-recorded from first harvest entry",
    source: "harvest_auto",
    recordedBy: input.actorId ?? null,
    recordedAt: new Date().toISOString(),
  };

  const nextList = [...existing, entry].sort(
    (a, b) =>
      a.observedDate.localeCompare(b.observedDate) ||
      a.milestone.localeCompare(b.milestone),
  );

  await tx.season.update({
    where: { id: season.id },
    data: { milestones: nextList as unknown as Prisma.InputJsonValue },
  });

  return entry;
}
