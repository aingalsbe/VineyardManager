import { z } from "zod";
import {
  addDaysToIsoDate,
  diffIsoDates,
  formatShortMonthDay,
  isoDateInZone,
  isoDateToNoonUtc,
} from "./schedule-adjust.js";
import type { TaskAdjustment, TaskScheduleMeta } from "./seasons.js";
import type { ActivityType, TaskStatus } from "./types.js";
import type { VarietyProfiles } from "./variety-rules.js";
import { SEASON_CALENDAR_RULES } from "./variety-rules.js";

export const DEFAULT_PACE_DEADBAND_DAYS = 3;

export const WEATHER_SHIFT_CATEGORIES = [
  "gdd_pace",
  "spray_window",
  "wet_disease",
  "frost_watch",
  "dry_spell",
] as const;
export type WeatherScheduleShiftCategory =
  (typeof WEATHER_SHIFT_CATEGORIES)[number];

export const WEATHER_SHIFT_CATEGORY_LABELS: Record<
  WeatherScheduleShiftCategory,
  string
> = {
  gdd_pace: "GDD pace",
  spray_window: "Spray / wind window",
  wet_disease: "Wet-spell disease watch",
  frost_watch: "Frost watch",
  dry_spell: "Dry-spell watering",
};

export interface DailyTempPrecipWind {
  date: string; // YYYY-MM-DD
  tempMaxF: number | null;
  tempMinF: number | null;
  precipInches: number | null;
  windMphMax?: number | null;
}

export interface SeasonClimatePace {
  asOfDate: string;
  seasonYear: number;
  gddYtdJan1: number;
  gddYtdApr1: number;
  normalGddJan1: number;
  normalGddApr1: number;
  gddDelta: number;
  paceDays: number;
  status: "ahead" | "on_pace" | "behind";
  summary: string;
  projectedMilestones: {
    budBreak: string;
    bloom: string;
    veraison: string;
    harvestEarly: string;
    harvestMid: string;
    harvestLate: string;
  };
  yearsAnalyzed: number;
  computedAt: string;
}

export interface SuggestedScheduleShift {
  id: string;
  category: WeatherScheduleShiftCategory;
  severity: "info" | "advisory" | "urgent";
  taskId: string;
  templateKey: string | null;
  title: string;
  variety?: string | null;
  currentDueAt: string;
  suggestedDueAt: string;
  deltaDays: number;
  reason: string;
}

export interface WeatherPaceAdvisory {
  id: string;
  category: "frost_watch" | "wet_disease" | "dry_spell";
  severity: "advisory" | "urgent";
  title: string;
  body: string;
  suggestedDate: string;
  relatedActivityType: ActivityType;
  variety?: string | null;
}

export interface SchedulePaceReport {
  seasonId: string;
  year: number;
  available: boolean;
  unavailableReason: string | null;
  climatePace: SeasonClimatePace | null;
  suggestedShifts: SuggestedScheduleShift[];
  advisories: WeatherPaceAdvisory[];
  deadbandDays: number;
}

export interface ApplyShiftsResult {
  appliedCount: number;
  adjustments: TaskAdjustment[];
}

export const seasonClimatePaceSchema = z.object({
  asOfDate: z.string(),
  seasonYear: z.number().int(),
  gddYtdJan1: z.number(),
  gddYtdApr1: z.number(),
  normalGddJan1: z.number(),
  normalGddApr1: z.number(),
  gddDelta: z.number(),
  paceDays: z.number().int(),
  status: z.enum(["ahead", "on_pace", "behind"]),
  summary: z.string(),
  projectedMilestones: z.object({
    budBreak: z.string(),
    bloom: z.string(),
    veraison: z.string(),
    harvestEarly: z.string(),
    harvestMid: z.string(),
    harvestLate: z.string(),
  }),
  yearsAnalyzed: z.number().int(),
  computedAt: z.string(),
});

export const applyShiftItemSchema = z.object({
  taskId: z.string().uuid(),
  newDueAt: z.string().min(1),
  reason: z.string().trim().min(1).max(400),
});

export type ApplyShiftItem = z.infer<typeof applyShiftItemSchema>;

export const applyShiftsSchema = z.object({
  shifts: z.array(applyShiftItemSchema).min(1).max(100),
});

export type ApplyShiftsInput = z.infer<typeof applyShiftsSchema>;

function dayOfYearFromIso(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return 1;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const jan1 = Date.UTC(year, 0, 1);
  const current = Date.UTC(year, month - 1, day);
  return Math.max(1, Math.min(365, Math.floor((current - jan1) / 86_400_000) + 1));
}

function doyToIso(year: number, doy: number): string {
  const clamped = Math.max(1, Math.min(365, Math.round(doy)));
  const ms = Date.UTC(year, 0, 1) + (clamped - 1) * 86_400_000;
  const d = new Date(ms);
  const yy = String(d.getUTCFullYear()).padStart(4, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function dailyGddBase50F(
  tempMaxF: number | null,
  tempMinF: number | null,
): number {
  if (tempMaxF == null || tempMinF == null) return 0;
  return Math.max(0, (tempMaxF + tempMinF) / 2 - 50);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Compute live season GDD pace vs. multi-year historical normal and project
 * milestone dates by blending actual YTD GDD with remaining normal daily GDD.
 */
export function computeSeasonClimatePace(input: {
  seasonYear: number;
  asOfDateIso: string;
  normalHistoryDays: DailyTempPrecipWind[];
  ytdActualDays: DailyTempPrecipWind[];
  forecastDays?: DailyTempPrecipWind[];
  computedAtIso?: string;
}): SeasonClimatePace | null {
  const { seasonYear, asOfDateIso, normalHistoryDays, ytdActualDays } = input;
  const computedAt = input.computedAtIso ?? new Date().toISOString();

  // Group multi-year archive by calendar year and compute average daily GDD per DOY (1..365)
  const byYear = new Map<number, DailyTempPrecipWind[]>();
  for (const day of normalHistoryDays) {
    const year = Number(day.date.slice(0, 4));
    if (!Number.isInteger(year) || year < 1900) continue;
    const list = byYear.get(year) ?? [];
    list.push(day);
    byYear.set(year, list);
  }

  const dailySumByDoy = new Array<number>(366).fill(0);
  const dailyCountByDoy = new Array<number>(366).fill(0);
  let yearsAnalyzed = 0;

  for (const [, days] of byYear.entries()) {
    if (days.length < 300) continue;
    yearsAnalyzed += 1;
    for (const day of days) {
      const doy = dayOfYearFromIso(day.date);
      dailySumByDoy[doy] =
        (dailySumByDoy[doy] ?? 0) + dailyGddBase50F(day.tempMaxF, day.tempMinF);
      dailyCountByDoy[doy] = (dailyCountByDoy[doy] ?? 0) + 1;
    }
  }

  if (yearsAnalyzed === 0) return null;

  const avgDailyGdd = new Array<number>(366).fill(0);
  const normalCumJan1 = new Array<number>(366).fill(0);
  const normalCumApr1 = new Array<number>(366).fill(0);
  const apr1Doy = dayOfYearFromIso(`${seasonYear}-04-01`);

  for (let doy = 1; doy <= 365; doy += 1) {
    const count = dailyCountByDoy[doy] ?? 0;
    const avg = count > 0 ? (dailySumByDoy[doy] ?? 0) / count : 0;
    avgDailyGdd[doy] = avg;
    normalCumJan1[doy] = (normalCumJan1[doy - 1] ?? 0) + avg;
    normalCumApr1[doy] =
      doy >= apr1Doy ? (normalCumApr1[doy - 1] ?? 0) + avg : 0;
  }

  // Merge YTD actuals + forecast (prefer actuals when both contain a date)
  const observedByDate = new Map<string, DailyTempPrecipWind>();
  for (const d of input.forecastDays ?? []) {
    if (d.date.startsWith(`${seasonYear}-`)) {
      observedByDate.set(d.date, d);
    }
  }
  for (const d of ytdActualDays) {
    if (d.date.startsWith(`${seasonYear}-`)) {
      observedByDate.set(d.date, d);
    }
  }

  const currentDoy = dayOfYearFromIso(asOfDateIso);

  // Build hybrid daily GDD array across the full seasonYear:
  // observed/forecast where available up through asOfDateIso (or forecast horizon),
  // falling back to 10-year normal daily GDD for missing/future days.
  const hybridCumJan1 = new Array<number>(366).fill(0);
  const hybridCumApr1 = new Array<number>(366).fill(0);

  for (let doy = 1; doy <= 365; doy += 1) {
    const iso = doyToIso(seasonYear, doy);
    const obs = observedByDate.get(iso);
    const daily =
      obs && obs.tempMaxF != null && obs.tempMinF != null
        ? dailyGddBase50F(obs.tempMaxF, obs.tempMinF)
        : (avgDailyGdd[doy] ?? 0);
    hybridCumJan1[doy] = (hybridCumJan1[doy - 1] ?? 0) + daily;
    hybridCumApr1[doy] =
      doy >= apr1Doy ? (hybridCumApr1[doy - 1] ?? 0) + daily : 0;
  }

  const gddYtdJan1 = round1(hybridCumJan1[currentDoy] ?? 0);
  const gddYtdApr1 = round1(hybridCumApr1[currentDoy] ?? 0);
  const normalGddJan1 = round1(normalCumJan1[currentDoy] ?? 0);
  const normalGddApr1 = round1(normalCumApr1[currentDoy] ?? 0);

  const useAprWindow = currentDoy >= apr1Doy;
  const activeActual = useAprWindow ? gddYtdApr1 : gddYtdJan1;
  const activeNormal = useAprWindow ? normalGddApr1 : normalGddJan1;
  const activeNormalCurve = useAprWindow ? normalCumApr1 : normalCumJan1;
  const gddDelta = round1(activeActual - activeNormal);

  // Convert cumulative GDD difference into calendar pace days via normal curve lookup.
  // In deep winter (<20 GDD both actual & normal), report 0 pace days to avoid noise.
  let paceDays = 0;
  if (activeActual >= 20 || activeNormal >= 20) {
    let equivalentDoy = currentDoy;
    let bestDiff = Number.POSITIVE_INFINITY;
    const startSearch = useAprWindow ? apr1Doy : 1;
    for (let doy = startSearch; doy <= 365; doy += 1) {
      const diff = Math.abs((activeNormalCurve[doy] ?? 0) - activeActual);
      if (diff < bestDiff) {
        bestDiff = diff;
        equivalentDoy = doy;
      }
    }
    paceDays = Math.max(-30, Math.min(30, equivalentDoy - currentDoy));
  }

  const status: SeasonClimatePace["status"] =
    paceDays >= DEFAULT_PACE_DEADBAND_DAYS
      ? "ahead"
      : paceDays <= -DEFAULT_PACE_DEADBAND_DAYS
        ? "behind"
        : "on_pace";

  const signedGdd = `${gddDelta >= 0 ? "+" : ""}${Math.round(gddDelta)}`;
  const summary =
    status === "ahead"
      ? `Running ${paceDays} days ahead of 10-year normal (${signedGdd} GDD)`
      : status === "behind"
        ? `Running ${Math.abs(paceDays)} days behind 10-year normal (${signedGdd} GDD)`
        : `Tracking near 10-year normal (${signedGdd} GDD)`;

  const firstDoyReaching = (curve: number[], target: number, fallbackDoy: number) => {
    for (let doy = 1; doy <= 365; doy += 1) {
      if ((curve[doy] ?? 0) >= target) return doy;
    }
    return fallbackDoy;
  };

  const budBreakDoy = firstDoyReaching(
    hybridCumJan1,
    SEASON_CALENDAR_RULES.budBreak.gddTarget,
    105,
  );
  const halfWeightEarlyDoy = firstDoyReaching(
    hybridCumApr1,
    SEASON_CALENDAR_RULES.halfWeightEarly.gddTarget,
    budBreakDoy + 75,
  );
  const bloomDoy = Math.max(
    budBreakDoy + 25,
    halfWeightEarlyDoy - SEASON_CALENDAR_RULES.bloom.daysBeforeHalfWeight,
  );
  const veraisonDoy = Math.max(
    bloomDoy + 35,
    firstDoyReaching(
      hybridCumApr1,
      SEASON_CALENDAR_RULES.veraison.gddTarget,
      bloomDoy + 55,
    ),
  );
  const harvestEarlyDoy = Math.min(
    284,
    Math.max(
      veraisonDoy + 21,
      firstDoyReaching(
        hybridCumApr1,
        SEASON_CALENDAR_RULES.harvestEarly.gddTarget,
        veraisonDoy + 30,
      ),
    ),
  );
  const harvestMidDoy = Math.min(
    291,
    Math.max(
      harvestEarlyDoy + 10,
      firstDoyReaching(
        hybridCumApr1,
        SEASON_CALENDAR_RULES.harvestMid.gddTarget,
        harvestEarlyDoy + 14,
      ),
    ),
  );
  const harvestLateDoy = Math.min(
    298,
    Math.max(
      harvestMidDoy + 10,
      firstDoyReaching(
        hybridCumApr1,
        SEASON_CALENDAR_RULES.harvestLate.gddTarget,
        harvestMidDoy + 14,
      ),
    ),
  );

  return {
    asOfDate: asOfDateIso,
    seasonYear,
    gddYtdJan1,
    gddYtdApr1,
    normalGddJan1,
    normalGddApr1,
    gddDelta,
    paceDays,
    status,
    summary,
    projectedMilestones: {
      budBreak: doyToIso(seasonYear, budBreakDoy),
      bloom: doyToIso(seasonYear, bloomDoy),
      veraison: doyToIso(seasonYear, veraisonDoy),
      harvestEarly: doyToIso(seasonYear, harvestEarlyDoy),
      harvestMid: doyToIso(seasonYear, harvestMidDoy),
      harvestLate: doyToIso(seasonYear, harvestLateDoy),
    },
    yearsAnalyzed,
    computedAt,
  };
}

export interface PaceEvaluatableTask {
  id: string;
  templateKey: string | null;
  title: string;
  dueAt: Date | string;
  status: TaskStatus;
  relatedActivityType?: ActivityType | null;
  stage?: string | null;
  variety?: string | null;
  scheduleMeta?: TaskScheduleMeta | null;
}

/**
 * Pure weather & GDD pace shift evaluator (Option A: returns reviewable suggestions
 * and advisories without mutating tasks). Never moves manually dateLocked tasks.
 */
export function computeWeatherAndPaceSuggestions(input: {
  climatePace: SeasonClimatePace;
  openTasks: PaceEvaluatableTask[];
  forecastDays: DailyTempPrecipWind[];
  recentHistoryDays: DailyTempPrecipWind[];
  asOfDateIso: string;
  seasonYear: number;
  timeZone: string;
  varietyProfiles?: VarietyProfiles;
  deadbandDays?: number;
}): {
  suggestedShifts: SuggestedScheduleShift[];
  advisories: WeatherPaceAdvisory[];
} {
  const {
    climatePace,
    openTasks,
    forecastDays,
    recentHistoryDays,
    asOfDateIso,
    seasonYear,
    timeZone,
    varietyProfiles = {},
    deadbandDays = DEFAULT_PACE_DEADBAND_DAYS,
  } = input;

  const unlockedOpen = openTasks.filter(
    (t) =>
      (t.status === "pending" || t.status === "sent") &&
      !t.scheduleMeta?.dateLocked,
  );

  const shiftByTaskId = new Map<string, SuggestedScheduleShift>();
  const advisories: WeatherPaceAdvisory[] = [];

  const minIso = asOfDateIso;
  const maxIso = `${seasonYear}-12-15`;
  const clampTarget = (iso: string) =>
    iso < minIso ? minIso : iso > maxIso ? maxIso : iso;

  const forecastByDate = new Map<string, DailyTempPrecipWind>();
  for (const d of forecastDays) forecastByDate.set(d.date, d);

  const registerShift = (
    task: PaceEvaluatableTask,
    category: WeatherScheduleShiftCategory,
    severity: SuggestedScheduleShift["severity"],
    targetIso: string,
    reason: string,
  ) => {
    const clampedTarget = clampTarget(targetIso);
    const prevDate =
      task.dueAt instanceof Date ? task.dueAt : new Date(task.dueAt);
    const prevIso = isoDateInZone(prevDate, timeZone);
    const deltaDays = diffIsoDates(clampedTarget, prevIso);
    if (deltaDays === 0) return;
    shiftByTaskId.set(task.id, {
      id: `${category}:${task.id}`,
      category,
      severity,
      taskId: task.id,
      templateKey: task.templateKey,
      title: task.title,
      variety: task.variety ?? null,
      currentDueAt: prevDate.toISOString(),
      suggestedDueAt: isoDateToNoonUtc(clampedTarget).toISOString(),
      deltaDays,
      reason,
    });
  };

  // --- Rule 1: GDD Pace Shifts for future GDD-anchored tasks ---
  if (
    Math.abs(climatePace.paceDays) >= deadbandDays &&
    (climatePace.gddYtdJan1 >= 30 || climatePace.normalGddJan1 >= 30)
  ) {
    const signLabel =
      climatePace.paceDays > 0
        ? `${climatePace.paceDays}d ahead`
        : `${Math.abs(climatePace.paceDays)}d behind`;
    const gddSigned = `${climatePace.gddDelta >= 0 ? "+" : ""}${Math.round(climatePace.gddDelta)} GDD`;

    for (const task of unlockedOpen) {
      const meta = task.scheduleMeta;
      if (!meta) continue;
      const isGddEligible =
        meta.anchorType === "milestone_gdd" ||
        (meta.anchorType === "after_task" &&
          (task.templateKey?.startsWith("harvest_") ?? false));
      if (!isGddEligible) continue;

      const currentIso = isoDateInZone(task.dueAt, timeZone);
      if (currentIso < asOfDateIso) continue;

      const baseIso = meta.originalDueAt
        ? isoDateInZone(meta.originalDueAt, timeZone)
        : currentIso;
      // Positive paceDays (ahead/warmer) pulls milestones EARLIER (-paceDays);
      // Negative paceDays (behind/cooler) pushes milestones LATER (+|paceDays|).
      const targetIso = clampTarget(
        addDaysToIsoDate(baseIso, -climatePace.paceDays),
      );
      const deltaDays = diffIsoDates(targetIso, currentIso);
      if (Math.abs(deltaDays) < deadbandDays) continue;

      const deltaStr = deltaDays > 0 ? `+${deltaDays}d` : `${deltaDays}d`;
      registerShift(
        task,
        "gdd_pace",
        "info",
        targetIso,
        `Move ${formatShortMonthDay(currentIso)} → ${formatShortMonthDay(targetIso)} (${deltaStr}): Season running ${signLabel} of 10-year normal (${gddSigned})`,
      );
    }
  }

  // --- Rule 2: 7-Day Spray / Weed Pass Rain & Wind Window ---
  const sortedForecast = [...forecastDays].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const isBadSprayDay = (day: DailyTempPrecipWind) =>
    (day.precipInches ?? 0) >= 0.25 || (day.windMphMax ?? 0) >= 15;
  const isClearSprayDay = (day: DailyTempPrecipWind) =>
    (day.precipInches ?? 0) < 0.15 && (day.windMphMax ?? 0) < 15;

  for (const task of unlockedOpen) {
    if (
      task.relatedActivityType !== "weed_prevention" &&
      task.relatedActivityType !== "pest_prevention"
    ) {
      continue;
    }
    const currentIso = isoDateInZone(task.dueAt, timeZone);
    const dayForecast = forecastByDate.get(currentIso);
    if (!dayForecast || !isBadSprayDay(dayForecast)) continue;

    // Pick nearest clear day in the 7-day forecast (prefer forward first, else 1 day earlier)
    const clearForward = sortedForecast.find(
      (d) => d.date > currentIso && isClearSprayDay(d),
    );
    const clearBackward = [...sortedForecast]
      .reverse()
      .find(
        (d) => d.date >= asOfDateIso && d.date < currentIso && isClearSprayDay(d),
      );
    const bestDay = clearForward ?? clearBackward;
    if (!bestDay) continue;

    const deltaDays = diffIsoDates(bestDay.date, currentIso);
    const deltaStr = deltaDays > 0 ? `+${deltaDays}d` : `${deltaDays}d`;
    const hazards: string[] = [];
    if ((dayForecast.precipInches ?? 0) >= 0.25) {
      hazards.push(`${round1(dayForecast.precipInches ?? 0)}" rain`);
    }
    if ((dayForecast.windMphMax ?? 0) >= 15) {
      hazards.push(`${Math.round(dayForecast.windMphMax ?? 0)} mph wind`);
    }

    registerShift(
      task,
      "spray_window",
      "advisory",
      bestDay.date,
      `Move ${formatShortMonthDay(currentIso)} → ${formatShortMonthDay(bestDay.date)} (${deltaStr}): ${hazards.join(" & ")} forecast on ${formatShortMonthDay(currentIso)}; ${formatShortMonthDay(bestDay.date)} looks calmer & drier`,
    );
  }

  // --- Rule 3: Wet-Spell Disease Pressure (>=1.5" rain over 4 days in bud break -> veraison) ---
  const growingWindowStart = addDaysToIsoDate(
    climatePace.projectedMilestones.budBreak,
    -7,
  );
  const growingWindowEnd = addDaysToIsoDate(
    climatePace.projectedMilestones.veraison,
    21,
  );
  const inDiseaseWindow =
    asOfDateIso >= growingWindowStart && asOfDateIso <= growingWindowEnd;

  const recent4 = [...recentHistoryDays]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 4);
  const next2 = sortedForecast
    .filter((d) => d.date >= asOfDateIso)
    .slice(0, 2);
  const wetTotalInches = round1(
    [...recent4, ...next2].reduce((sum, d) => sum + (d.precipInches ?? 0), 0),
  );

  if (inDiseaseWindow && wetTotalInches >= 1.5) {
    const tightVarieties = Object.entries(varietyProfiles)
      .filter(([, p]) => p.traits?.includes("tight_clusters"))
      .map(([name]) => name);
    const pullTargetIso = addDaysToIsoDate(asOfDateIso, 2);
    const candidatePestTask = unlockedOpen
      .filter((t) => t.relatedActivityType === "pest_prevention")
      .map((t) => ({
        task: t,
        dueIso: isoDateInZone(t.dueAt, timeZone),
      }))
      .filter(
        ({ dueIso }) =>
          diffIsoDates(dueIso, asOfDateIso) >= 4 &&
          diffIsoDates(dueIso, asOfDateIso) <= 14,
      )
      .sort((a, b) => a.dueIso.localeCompare(b.dueIso))[0];

    if (candidatePestTask) {
      const deltaDays = diffIsoDates(pullTargetIso, candidatePestTask.dueIso);
      registerShift(
        candidatePestTask.task,
        "wet_disease",
        "advisory",
        pullTargetIso,
        `Pull forward ${formatShortMonthDay(candidatePestTask.dueIso)} → ${formatShortMonthDay(pullTargetIso)} (${deltaDays}d): ${wetTotalInches}" rain over recent/upcoming days raises mildew & bunch-rot pressure`,
      );
    } else {
      advisories.push({
        id: `wet_disease:${asOfDateIso}`,
        category: "wet_disease",
        severity: "advisory",
        title:
          tightVarieties.length > 0
            ? `Wet-spell disease check (${tightVarieties.join(", ")})`
            : "Wet-spell mildew & canopy check",
        body: `${wetTotalInches}" rain across recent and forecasted days increases downy/powdery mildew and bunch-rot risk. Walk canopy and clusters once foliage dries.`,
        suggestedDate: pullTargetIso,
        relatedActivityType: "pest_prevention",
        variety:
          tightVarieties.length > 0 ? tightVarieties.join(", ") : null,
      });
    }
  }

  // --- Rule 4: Post-Bud-Break Frost Watch (<= 34°F forecast after early bud break) ---
  const earlyBudStart = addDaysToIsoDate(
    climatePace.projectedMilestones.budBreak,
    SEASON_CALENDAR_RULES.budBreak.earlyOffsetDays,
  );
  const frostWindowEnd = `${seasonYear}-06-15`;
  if (asOfDateIso >= earlyBudStart && asOfDateIso <= frostWindowEnd) {
    const frostDay = sortedForecast.find(
      (d) =>
        d.date >= asOfDateIso &&
        d.tempMinF != null &&
        d.tempMinF <= 34,
    );
    if (frostDay) {
      const earlyBudVarieties = Object.entries(varietyProfiles)
        .filter(([, p]) => p.budBreak === "early")
        .map(([name]) => name);
      const watchTargetIso = clampTarget(addDaysToIsoDate(frostDay.date, -1));
      const existingFrostTask = unlockedOpen.find(
        (t) => t.templateKey === "frost_watch_early_bud",
      );

      if (
        existingFrostTask &&
        diffIsoDates(
          isoDateInZone(existingFrostTask.dueAt, timeZone),
          frostDay.date,
        ) > 0
      ) {
        const curIso = isoDateInZone(existingFrostTask.dueAt, timeZone);
        const deltaDays = diffIsoDates(watchTargetIso, curIso);
        registerShift(
          existingFrostTask,
          "frost_watch",
          "urgent",
          watchTargetIso,
          `Pull forward ${formatShortMonthDay(curIso)} → ${formatShortMonthDay(watchTargetIso)} (${deltaDays}d): ${Math.round(frostDay.tempMinF ?? 32)}°F low forecast for ${formatShortMonthDay(frostDay.date)} after bud break`,
        );
      } else {
        advisories.push({
          id: `frost_watch:${frostDay.date}`,
          category: "frost_watch",
          severity: "urgent",
          title:
            earlyBudVarieties.length > 0
              ? `Frost watch — ${earlyBudVarieties.join(", ")}`
              : "Post-bud-break frost watch",
          body: `Overnight low of ${Math.round(frostDay.tempMinF ?? 32)}°F forecast for ${formatShortMonthDay(frostDay.date)} after bud break. Check tender shoots and prepare frost protection.`,
          suggestedDate: watchTargetIso,
          relatedActivityType: "health_observation",
          variety:
            earlyBudVarieties.length > 0 ? earlyBudVarieties.join(", ") : null,
        });
      }
    }
  }

  // --- Rule 5: Dry-Spell Irrigation Pull-Forward (7+ dry days + highs >= 85°F) ---
  const recent7 = [...recentHistoryDays]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 7);
  if (recent7.length >= 7) {
    const rain7d = recent7.reduce((sum, d) => sum + (d.precipInches ?? 0), 0);
    const hotDays = [...recent7, ...sortedForecast.slice(0, 3)].filter(
      (d) => (d.tempMaxF ?? 0) >= 85,
    ).length;

    if (rain7d < 0.15 && hotDays >= 2) {
      const targetIso = addDaysToIsoDate(asOfDateIso, 1);
      const candidateWaterTask = unlockedOpen
        .filter((t) => t.relatedActivityType === "watering")
        .map((t) => ({
          task: t,
          dueIso: isoDateInZone(t.dueAt, timeZone),
        }))
        .filter(
          ({ dueIso }) =>
            diffIsoDates(dueIso, asOfDateIso) >= 4 &&
            diffIsoDates(dueIso, asOfDateIso) <= 21,
        )
        .sort((a, b) => a.dueIso.localeCompare(b.dueIso))[0];

      if (candidateWaterTask) {
        const deltaDays = diffIsoDates(targetIso, candidateWaterTask.dueIso);
        registerShift(
          candidateWaterTask.task,
          "dry_spell",
          "advisory",
          targetIso,
          `Pull forward ${formatShortMonthDay(candidateWaterTask.dueIso)} → ${formatShortMonthDay(targetIso)} (${deltaDays}d): Only ${round1(rain7d)}" rain in past 7 days with highs ≥85°F`,
        );
      } else {
        advisories.push({
          id: `dry_spell:${asOfDateIso}`,
          category: "dry_spell",
          severity: "advisory",
          title: "Dry-spell soil moisture check",
          body: `Less than ${round1(rain7d)}" of rain over the past 7 days with highs ≥85°F. Check soil moisture and run drip if shoot tips show stress.`,
          suggestedDate: targetIso,
          relatedActivityType: "watering",
          variety: null,
        });
      }
    }
  }

  const suggestedShifts = [...shiftByTaskId.values()].sort((a, b) =>
    a.suggestedDueAt.localeCompare(b.suggestedDueAt),
  );

  return { suggestedShifts, advisories };
}
