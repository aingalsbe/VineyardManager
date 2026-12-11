import {
  OPEN_TASK_STATUSES,
  addCalendarDays,
  calendarDateInZone,
  computeNextMilestoneInfo,
  seasonClimatePaceSchema,
} from "@vineyard/shared";
import { config } from "../../config.js";
import { prisma } from "../../db/prisma.js";
import {
  parseSeasonMilestones,
  parseTaskScheduleMeta,
} from "../../lib/serialize.js";
import { HttpError } from "../../middleware/error-handler.js";
import { computeVineyardHealth } from "../health/health.service.js";
import { getVineyardWeather } from "../weather/weather.service.js";
import type {
  DigestData,
  DigestScheduleAdjustment,
  DigestSeasonSchedule,
  DigestTask,
} from "./digest.types.js";

export const DIGEST_TASK_LIST_LIMIT = 10;
export const DIGEST_ADJUSTMENT_LIST_LIMIT = 8;
const UPCOMING_DAYS = 7;

/** Monday (YYYY-MM-DD) of the week containing isoDate. */
export function mondayOf(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dow = new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)).getUTCDay();
  return addCalendarDays(isoDate, -((dow + 6) % 7));
}

function firstVariety(value: string | null | undefined): string | null {
  const parts = (value ?? "")
    .split(/\s*[,;/&]\s*|\s+\+\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0]! : `${parts[0]} +${parts.length - 1}`;
}

/** Mirrors apps/web/src/lib/rowLabel.ts: removed rows → "Removed row". */
function digestRowLabel(
  row: { code: string; name: string; variety: string; deletedAt: Date | null } | null,
): { label: string | null; removed: boolean } {
  if (!row) return { label: null, removed: false };
  if (row.deletedAt || /__old_[0-9a-f]+$/i.test(row.code)) {
    return { label: "Removed row", removed: true };
  }
  const variety = firstVariety(row.variety);
  if (variety) return { label: `${row.code} ${variety}`, removed: false };
  return { label: row.name ? `${row.code} ${row.name}` : row.code, removed: false };
}

export async function buildDigestData(
  vineyardId: string,
  asOf: Date = new Date(),
): Promise<DigestData> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
    select: { id: true, name: true, timezone: true },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }
  const timeZone = vineyard.timezone || "America/Chicago";
  const asOfDate = calendarDateInZone(asOf, timeZone);
  const upcomingEnd = addCalendarDays(asOfDate, UPCOMING_DAYS - 1);
  const sevenDaysAgoMs = asOf.getTime() - 7 * 86_400_000;

  const [openTasks, weather, health, activeSeason] = await Promise.all([
    prisma.task.findMany({
      where: {
        vineyardId,
        deletedAt: null,
        status: { in: [...OPEN_TASK_STATUSES] },
        OR: [{ seasonId: null }, { season: { status: { not: "closed" } } }],
      },
      include: {
        row: { select: { code: true, name: true, variety: true, deletedAt: true } },
      },
      orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
    }),
    getVineyardWeather(vineyardId)
      .then(
        (w): DigestData["weather"] => ({
          available: true,
          unavailableReason: null,
          alerts: w.alerts.map((alert) => ({
            hazard: alert.hazard,
            severity: alert.severity,
            title: alert.title,
            description: alert.description,
            startsAt: alert.startsAt,
          })),
          outlook: w.daily.map((day) => ({
            date: day.date,
            summary: day.summary,
            tempMaxF: day.tempMaxF,
            tempMinF: day.tempMinF,
            precipInches: day.precipInches,
            precipProbabilityPct: day.precipProbabilityPct,
          })),
        }),
      )
      .catch((error): DigestData["weather"] => {
        const detail = error instanceof Error ? error.message : "unknown";
        console.warn(`[digest] weather unavailable for vineyard ${vineyardId}: ${detail}`);
        return {
          available: false,
          unavailableReason: "Weather unavailable this week",
          alerts: [],
          outlook: [],
        };
      }),
    computeVineyardHealth(vineyardId, asOf),
    prisma.season.findFirst({
      where: { vineyardId, status: "active" },
      orderBy: [{ year: "desc" }],
      select: { id: true, year: true, climatePace: true, milestones: true },
    }),
  ]);

  const overdue: DigestTask[] = [];
  const upcoming: DigestTask[] = [];
  const recentAdjustments: DigestScheduleAdjustment[] = [];

  for (const task of openTasks) {
    const dueDate = calendarDateInZone(task.dueAt, timeZone);
    const row = digestRowLabel(task.row);
    const item: DigestTask = {
      id: task.id,
      title: task.title,
      dueDate,
      status: task.status,
      rowLabel: row.label,
      removedRow: row.removed,
    };
    if (dueDate < asOfDate) overdue.push(item);
    else if (dueDate <= upcomingEnd) upcoming.push(item);

    const meta = parseTaskScheduleMeta(task.scheduleMeta);
    if (meta?.lastAdjustedAt && meta.lastAdjustedReason) {
      const adjMs = Date.parse(meta.lastAdjustedAt);
      if (
        !Number.isNaN(adjMs) &&
        adjMs >= sevenDaysAgoMs &&
        adjMs <= asOf.getTime() + 60_000
      ) {
        const originalDueDate = meta.originalDueAt
          ? calendarDateInZone(new Date(meta.originalDueAt), timeZone)
          : null;
        recentAdjustments.push({
          taskId: task.id,
          title: task.title,
          dueDate,
          originalDueDate,
          reason: meta.lastAdjustedReason,
          adjustedAt: meta.lastAdjustedAt,
          variety: task.variety ?? null,
        });
      }
    }
  }

  recentAdjustments.sort((a, b) => b.adjustedAt.localeCompare(a.adjustedAt));

  let schedule: DigestSeasonSchedule | undefined;
  if (activeSeason || recentAdjustments.length > 0) {
    const parsedPace = activeSeason
      ? seasonClimatePaceSchema.safeParse(activeSeason.climatePace)
      : null;
    const pace = parsedPace?.success ? parsedPace.data : null;
    const milestones = activeSeason
      ? parseSeasonMilestones(activeSeason.milestones)
      : [];
    const nextMilestone = computeNextMilestoneInfo({
      asOfDateIso: asOfDate,
      projectedMilestones: pace?.projectedMilestones ?? null,
      observedMilestones: milestones,
    });
    const trimmedAdjustments = recentAdjustments.slice(
      0,
      DIGEST_ADJUSTMENT_LIST_LIMIT,
    );
    if (
      pace?.summary ||
      nextMilestone?.summaryText ||
      trimmedAdjustments.length > 0
    ) {
      schedule = {
        seasonYear: activeSeason?.year ?? Number(asOfDate.slice(0, 4)),
        paceSummary: pace?.summary ?? null,
        nextMilestoneText: nextMilestone?.summaryText ?? null,
        adjustmentsThisWeek: trimmedAdjustments,
      };
    }
  }

  return {
    vineyard: { id: vineyard.id, name: vineyard.name, timeZone },
    weekStart: mondayOf(asOfDate),
    asOfDate,
    generatedAt: new Date().toISOString(),
    appUrl: config.appUrl,
    tasks: {
      overdueCount: overdue.length,
      upcomingCount: upcoming.length,
      overdue: overdue.slice(0, DIGEST_TASK_LIST_LIMIT),
      upcoming: upcoming.slice(0, DIGEST_TASK_LIST_LIMIT),
      listLimit: DIGEST_TASK_LIST_LIMIT,
    },
    ...(schedule ? { schedule } : {}),
    weather,
    health: {
      score: health.overall.score,
      color: health.overall.color,
      reasons: health.overall.reasons.slice(0, 3).map((reason) => ({
        message: reason.message,
        severity: reason.severity,
      })),
    },
  };
}
