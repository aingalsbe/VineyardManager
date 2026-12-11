import { Prisma } from "@prisma/client";
import {
  DEFAULT_PACE_DEADBAND_DAYS,
  OPEN_TASK_STATUSES,
  addDaysToIsoDate,
  computeSeasonClimatePace,
  computeWeatherAndPaceSuggestions,
  diffIsoDates,
  isoDateInZone,
  type ApplyShiftItem,
  type ApplyShiftsResult,
  type DailyTempPrecipWind,
  type SchedulePaceReport,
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
import { fetchTenYearClimateHistory } from "../seasons/season-calendar.js";
import {
  assertSeasonWritable,
  hasActiveSeason,
  isVineyardDormant,
} from "../seasons/seasons.service.js";
import {
  fetchArchiveDateRange,
  geocodeAddress,
  type GeoPoint,
  type OpenMeteoHistoryDay,
} from "../weather/open-meteo.client.js";
import {
  getVineyardWeather,
  getVineyardWeatherHistory,
} from "../weather/weather.service.js";

type YtdCacheEntry = {
  expiresAtMs: number;
  days: OpenMeteoHistoryDay[];
};

const YTD_CACHE = new Map<string, YtdCacheEntry>();
const YTD_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export function clearYtdPaceCache(): void {
  YTD_CACHE.clear();
}

async function fetchYtdActualDays(
  point: GeoPoint,
  timeZone: string,
  seasonYear: number,
  asOfDateIso: string,
  archiveFn: typeof fetchArchiveDateRange = fetchArchiveDateRange,
): Promise<OpenMeteoHistoryDay[]> {
  const startIso = `${seasonYear}-01-01`;
  const yesterdayIso = addDaysToIsoDate(asOfDateIso, -1);
  if (yesterdayIso < startIso) return [];
  const endIso =
    yesterdayIso > `${seasonYear}-12-31` ? `${seasonYear}-12-31` : yesterdayIso;

  const cacheKey = `${point.lat.toFixed(3)},${point.lng.toFixed(3)}|${timeZone}|${startIso}:${endIso}`;
  const cached = YTD_CACHE.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.days;
  }

  try {
    const days = await archiveFn(point, timeZone, startIso, endIso, 6_000);
    if (YTD_CACHE.size >= 32) YTD_CACHE.clear();
    YTD_CACHE.set(cacheKey, {
      expiresAtMs: Date.now() + YTD_CACHE_TTL_MS,
      days,
    });
    return days;
  } catch {
    return [];
  }
}

/**
 * Evaluate live YTD GDD pace + 7-day prevailing weather rules for a vineyard's active season.
 * Returns Option A reviewable shift suggestions + advisories (never mutates tasks silently).
 * Persists the latest climatePace snapshot onto Season.climatePace when an active season exists.
 */
export async function evaluateVineyardSchedulePace(
  vineyardId: string,
  options: {
    asOf?: Date;
    deadbandDays?: number;
  } = {},
): Promise<SchedulePaceReport> {
  const asOf = options.asOf ?? new Date();
  const deadbandDays = options.deadbandDays ?? DEFAULT_PACE_DEADBAND_DAYS;

  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }

  const timeZone = vineyard.timezone || "America/Chicago";
  const asOfDateIso = isoDateInZone(asOf, timeZone);

  const dormant = await isVineyardDormant(prisma, vineyardId);
  if (dormant.dormant) {
    return {
      seasonId: "",
      year: Number(asOfDateIso.slice(0, 4)),
      available: false,
      unavailableReason: "Vineyard is dormant. Start a new season to track live weather pace.",
      climatePace: null,
      suggestedShifts: [],
      advisories: [],
      deadbandDays,
    };
  }

  const activeSeason = await prisma.season.findFirst({
    where: { vineyardId, status: "active" },
    orderBy: [{ year: "desc" }],
  });

  const seasonYear =
    activeSeason?.year ?? Number(asOfDateIso.slice(0, 4));
  const seasonId = activeSeason?.id ?? "";

  // Fetch 7-day forecast + 14-day recent history + 10-year normal archive in parallel
  // (gracefully degrading if forecast or archive is temporarily unreachable).
  const [weatherResult, historyResult, normalHistoryDays] = await Promise.all([
    getVineyardWeather(vineyardId).catch(() => null),
    getVineyardWeatherHistory(vineyardId, 14).catch(() => null),
    fetchTenYearClimateHistory({
      lat: vineyard.lat != null ? Number(vineyard.lat.toString()) : null,
      lng: vineyard.lng != null ? Number(vineyard.lng.toString()) : null,
      address: vineyard.address,
      timezone: timeZone,
    }),
  ]);

  let point: GeoPoint | null =
    weatherResult != null
      ? { lat: weatherResult.lat, lng: weatherResult.lng }
      : vineyard.lat != null && vineyard.lng != null
        ? {
            lat: Number(vineyard.lat.toString()),
            lng: Number(vineyard.lng.toString()),
          }
        : null;

  if (!point && vineyard.address.trim()) {
    point = await geocodeAddress(vineyard.address).catch(() => null);
  }

  if (!point || !normalHistoryDays || normalHistoryDays.length < 300) {
    return {
      seasonId,
      year: seasonYear,
      available: false,
      unavailableReason:
        "Historical climate data is currently unavailable for this location. Check your vineyard address in Setup or try again shortly.",
      climatePace: null,
      suggestedShifts: [],
      advisories: [],
      deadbandDays,
    };
  }

  const ytdActualDays = await fetchYtdActualDays(
    point,
    timeZone,
    seasonYear,
    asOfDateIso,
  );

  const forecastDays: DailyTempPrecipWind[] = (weatherResult?.daily ?? []).map(
    (d) => ({
      date: d.date,
      tempMaxF: d.tempMaxF,
      tempMinF: d.tempMinF,
      precipInches: d.precipInches,
      windMphMax: d.windMphMax,
    }),
  );

  const recentHistoryDays: DailyTempPrecipWind[] = (
    historyResult?.days ?? []
  ).map((d) => ({
    date: d.date,
    tempMaxF: d.tempMaxF,
    tempMinF: d.tempMinF,
    precipInches: d.precipInches,
    windMphMax: d.windMphMax,
  }));

  // Merge recent 14-day history into YTD actuals so the last few days (where Open-Meteo archive may lag 1-2d) are covered.
  const ytdByDate = new Map<string, DailyTempPrecipWind>();
  for (const d of ytdActualDays) ytdByDate.set(d.date, d);
  for (const d of recentHistoryDays) {
    if (d.date.startsWith(`${seasonYear}-`) && !ytdByDate.has(d.date)) {
      ytdByDate.set(d.date, d);
    }
  }

  const climatePace = computeSeasonClimatePace({
    seasonYear,
    asOfDateIso,
    normalHistoryDays,
    ytdActualDays: [...ytdByDate.values()],
    forecastDays,
    computedAtIso: asOf.toISOString(),
  });

  if (!climatePace) {
    return {
      seasonId,
      year: seasonYear,
      available: false,
      unavailableReason: "Not enough historical climate records to compute season pace.",
      climatePace: null,
      suggestedShifts: [],
      advisories: [],
      deadbandDays,
    };
  }

  // Field truth beats estimates: apply observed whole-vineyard milestones onto projectedMilestones
  if (activeSeason) {
    const observed = parseSeasonMilestones(activeSeason.milestones);
    const vineyardBud = observed.find(
      (m) => m.milestone === "bud_break" && !m.variety,
    );
    const vineyardBloom = observed.find(
      (m) => m.milestone === "bloom" && !m.variety,
    );
    const vineyardVeraison = observed.find(
      (m) => m.milestone === "veraison" && !m.variety,
    );
    if (vineyardBud) {
      climatePace.projectedMilestones.budBreak = vineyardBud.observedDate;
    }
    if (vineyardBloom) {
      climatePace.projectedMilestones.bloom = vineyardBloom.observedDate;
    }
    if (vineyardVeraison) {
      climatePace.projectedMilestones.veraison = vineyardVeraison.observedDate;
    }
  }

  // Persist latest climatePace snapshot onto the active season record (best-effort)
  if (activeSeason) {
    await prisma.season
      .update({
        where: { id: activeSeason.id },
        data: {
          climatePace: climatePace as unknown as Prisma.InputJsonValue,
        },
      })
      .catch(() => {});
  }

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

  const evaluatable = openTasks.map((t) => ({
    id: t.id,
    templateKey: t.templateKey,
    title: t.title,
    dueAt: t.dueAt,
    status: t.status,
    relatedActivityType: t.relatedActivityType,
    stage: t.stage,
    variety: t.variety,
    scheduleMeta: parseTaskScheduleMeta(t.scheduleMeta),
  }));

  const { suggestedShifts, advisories } = computeWeatherAndPaceSuggestions({
    climatePace,
    openTasks: evaluatable,
    forecastDays,
    recentHistoryDays,
    asOfDateIso,
    seasonYear,
    timeZone,
    varietyProfiles: parseVarietyProfiles(vineyard.varietyProfiles),
    deadbandDays,
  });

  return {
    seasonId,
    year: seasonYear,
    available: true,
    unavailableReason: null,
    climatePace,
    suggestedShifts,
    advisories,
    deadbandDays,
  };
}

/**
 * Apply user-approved weather/GDD schedule shifts (Option A 1-click review banner).
 * Preserves dateLocked=false (since this is an approved auto-shift, not a manual pin)
 * and returns TaskAdjustment[] so the UI offers an instant Undo button.
 */
export async function applySuggestedScheduleShifts(
  vineyardId: string,
  shifts: ApplyShiftItem[],
): Promise<ApplyShiftsResult> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
    select: { id: true, timezone: true },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }
  const timeZone = vineyard.timezone || "America/Chicago";

  return prisma.$transaction(async (tx) => {
    const adjustments: TaskAdjustment[] = [];
    const adjustedAtIso = new Date().toISOString();

    for (const shift of shifts) {
      const nextDue = new Date(shift.newDueAt);
      if (Number.isNaN(nextDue.getTime())) {
        throw new HttpError(400, "VALIDATION_ERROR", "Invalid newDueAt timestamp");
      }

      const existing = await tx.task.findFirst({
        where: {
          id: shift.taskId,
          vineyardId,
          deletedAt: null,
          status: { in: [...OPEN_TASK_STATUSES] },
        },
        include: { season: { select: { status: true } } },
      });
      if (!existing) continue;

      await assertSeasonWritable(tx, existing);

      const prevMeta = parseTaskScheduleMeta(existing.scheduleMeta);
      // Never overwrite a manually pinned task even if stale client payload included it
      if (prevMeta?.dateLocked) continue;

      const prevIso = isoDateInZone(existing.dueAt, timeZone);
      const nextIso = isoDateInZone(nextDue, timeZone);
      const deltaDays = diffIsoDates(nextIso, prevIso);
      if (deltaDays === 0) continue;

      const nextMeta: TaskScheduleMeta = {
        anchorType: prevMeta?.anchorType ?? "weather_rule",
        ...(prevMeta ?? {}),
        originalDueAt: prevMeta?.originalDueAt ?? existing.dueAt.toISOString(),
        lastAdjustedAt: adjustedAtIso,
        lastAdjustedReason: shift.reason,
      };

      await tx.task.update({
        where: { id: existing.id },
        data: {
          dueAt: nextDue,
          scheduleMeta: nextMeta as unknown as Prisma.InputJsonValue,
        },
      });

      adjustments.push({
        taskId: existing.id,
        templateKey: existing.templateKey,
        title: existing.title,
        previousDueAt: existing.dueAt.toISOString(),
        newDueAt: nextDue.toISOString(),
        deltaDays,
        reason: shift.reason,
      });
    }

    return {
      appliedCount: adjustments.length,
      adjustments,
    };
  });
}

/**
 * Daily cron helper: refresh Season.climatePace snapshots for vineyards with an active season.
 * Respects v1.2.0 active-season gating (skips dormant vineyards) and isolates errors per vineyard.
 */
export async function refreshClimatePaceForActiveVineyards(): Promise<
  Array<{ vineyardId: string; vineyardName: string; summary: string | null }>
> {
  const vineyards = await prisma.vineyard.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });

  const results: Array<{
    vineyardId: string;
    vineyardName: string;
    summary: string | null;
  }> = [];

  for (const vineyard of vineyards) {
    try {
      if (!(await hasActiveSeason(prisma, vineyard.id))) continue;
      const report = await evaluateVineyardSchedulePace(vineyard.id);
      results.push({
        vineyardId: vineyard.id,
        vineyardName: vineyard.name,
        summary: report.climatePace?.summary ?? null,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown climate-pace error";
      console.error(
        `[schedule] daily climate pace refresh failed for ${vineyard.name} (${vineyard.id}): ${message}`,
      );
    }
  }

  return results;
}
