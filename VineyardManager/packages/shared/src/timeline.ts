import type { SeasonClimatePace } from "./climate-pace.js";
import { CALENDAR_STAGES } from "./constants.js";
import {
  PHENOLOGY_MILESTONE_SHORT_LABELS,
  type ObservedMilestone,
  type PhenologyMilestone,
} from "./milestones.js";
import {
  diffIsoDates,
  formatShortMonthDay,
  isoDateInZone,
} from "./schedule-adjust.js";
import type { CalendarStage } from "./seasons.js";

export interface TimelineStageStep {
  id: string;
  stage: CalendarStage;
  shortLabel: string;
  milestone: PhenologyMilestone | null;
}

/**
 * Six-step horizontal progress arc shown at the top of the Season Timeline.
 * Maps cleanly onto CALENDAR_STAGES (combining bloom & bloom_to_veraison in the progress bar).
 */
export const TIMELINE_PROGRESS_STEPS: readonly TimelineStageStep[] = [
  { id: "dormant", stage: "dormant", shortLabel: "Dormant", milestone: null },
  {
    id: "bud_break",
    stage: "bud_break",
    shortLabel: "Bud Break",
    milestone: "bud_break",
  },
  { id: "bloom", stage: "bloom", shortLabel: "Bloom", milestone: "bloom" },
  {
    id: "veraison",
    stage: "veraison",
    shortLabel: "Veraison",
    milestone: "veraison",
  },
  {
    id: "harvest",
    stage: "harvest",
    shortLabel: "Harvest",
    milestone: "first_harvest",
  },
  {
    id: "post_harvest",
    stage: "post_harvest",
    shortLabel: "Winterize",
    milestone: "dormancy",
  },
] as const;

export const STAGE_TO_MILESTONE: Partial<
  Record<CalendarStage, PhenologyMilestone>
> = {
  bud_break: "bud_break",
  bloom: "bloom",
  veraison: "veraison",
  harvest: "first_harvest",
  post_harvest: "dormancy",
};

const VALID_STAGES = new Set<string>(CALENDAR_STAGES);

/**
 * Determine which CalendarStage a task belongs to on the Season Timeline.
 * Priority: explicit task.stage -> known templateKey -> due-date month heuristic.
 */
export function inferTaskTimelineStage(input: {
  stage?: CalendarStage | string | null;
  templateKey?: string | null;
  dueAt: Date | string;
  timeZone?: string;
}): CalendarStage {
  if (input.stage && VALID_STAGES.has(input.stage)) {
    return input.stage as CalendarStage;
  }

  const key = input.templateKey ?? "";
  if (key === "dormant_prune") return "dormant";
  if (
    key === "spring_feed" ||
    key === "vine_replacement_check" ||
    key === "frost_watch_early_bud" ||
    key.startsWith("shoot_thinning_")
  ) {
    return "bud_break";
  }
  if (key === "strip_weed_pass_1") return "bloom";
  if (
    key === "strip_weed_pass_2" ||
    key.startsWith("pest_scouting_") ||
    key.startsWith("canopy_airflow_")
  ) {
    return "bloom_to_veraison";
  }
  if (key === "midsummer_watering" || key.startsWith("brix_check_")) {
    return "veraison";
  }
  if (key === "harvest_window" || key.startsWith("harvest_")) {
    return "harvest";
  }
  if (key === "winterize_hill_up") return "post_harvest";

  const iso = isoDateInZone(input.dueAt, input.timeZone || "America/Chicago");
  const month = Number(iso.slice(5, 7)) || 1;
  if (month <= 3) return "dormant";
  if (month <= 5) return "bud_break";
  if (month === 6) return "bloom";
  if (month === 7) return "bloom_to_veraison";
  if (month === 8) return "veraison";
  if (month <= 10) return "harvest";
  return "post_harvest";
}

export interface NextMilestoneInfo {
  milestone: PhenologyMilestone;
  label: string;
  dateIso: string;
  daysUntil: number;
  observed: boolean;
  summaryText: string;
}

function findMilestoneDate(
  kind: PhenologyMilestone,
  observedMilestones: ObservedMilestone[],
  projectedMilestones: SeasonClimatePace["projectedMilestones"] | null | undefined,
): { dateIso: string; observed: boolean } | null {
  const obs =
    observedMilestones.find((m) => m.milestone === kind && !m.variety) ??
    observedMilestones.find((m) => m.milestone === kind) ??
    null;
  if (obs) {
    return { dateIso: obs.observedDate, observed: true };
  }
  if (!projectedMilestones) return null;
  if (kind === "bud_break") {
    return { dateIso: projectedMilestones.budBreak, observed: false };
  }
  if (kind === "bloom") {
    return { dateIso: projectedMilestones.bloom, observed: false };
  }
  if (kind === "veraison") {
    return { dateIso: projectedMilestones.veraison, observed: false };
  }
  if (kind === "first_harvest") {
    return { dateIso: projectedMilestones.harvestMid, observed: false };
  }
  return null;
}

/**
 * Find the next upcoming phenology milestone on or after asOfDateIso,
 * favoring observed field dates over climate estimates.
 * Returns null if no milestone dates are available.
 */
export function computeNextMilestoneInfo(input: {
  asOfDateIso: string;
  projectedMilestones?: SeasonClimatePace["projectedMilestones"] | null;
  observedMilestones?: ObservedMilestone[];
}): NextMilestoneInfo | null {
  const { asOfDateIso, projectedMilestones, observedMilestones = [] } = input;
  const order: PhenologyMilestone[] = [
    "bud_break",
    "bloom",
    "veraison",
    "first_harvest",
    "dormancy",
  ];

  const candidates: Array<{
    milestone: PhenologyMilestone;
    dateIso: string;
    daysUntil: number;
    observed: boolean;
  }> = [];

  for (const kind of order) {
    const resolved = findMilestoneDate(
      kind,
      observedMilestones,
      projectedMilestones,
    );
    if (!resolved) continue;
    const daysUntil = diffIsoDates(resolved.dateIso, asOfDateIso);
    candidates.push({
      milestone: kind,
      dateIso: resolved.dateIso,
      daysUntil,
      observed: resolved.observed,
    });
  }

  if (candidates.length === 0) return null;

  const upcoming = candidates.find((c) => c.daysUntil >= 0);
  if (upcoming) {
    const label = PHENOLOGY_MILESTONE_SHORT_LABELS[upcoming.milestone];
    const qualifier = upcoming.observed ? "observed" : "estimated";
    const timing =
      upcoming.daysUntil === 0
        ? "today"
        : upcoming.daysUntil === 1
          ? "tomorrow"
          : `in ~${upcoming.daysUntil} days (${formatShortMonthDay(upcoming.dateIso)})`;
    return {
      milestone: upcoming.milestone,
      label,
      dateIso: upcoming.dateIso,
      daysUntil: upcoming.daysUntil,
      observed: upcoming.observed,
      summaryText: `${label} ${qualifier} ${timing}`,
    };
  }

  // All seasonal milestones have passed — surface the most recent milestone reached.
  const latest = candidates[candidates.length - 1]!;
  const label = PHENOLOGY_MILESTONE_SHORT_LABELS[latest.milestone];
  const qualifier = latest.observed ? "observed" : "est.";
  return {
    milestone: latest.milestone,
    label,
    dateIso: latest.dateIso,
    daysUntil: latest.daysUntil,
    observed: latest.observed,
    summaryText: `${label} ${qualifier} ${formatShortMonthDay(latest.dateIso)}`,
  };
}

/**
 * Determine which of the 6 TIMELINE_PROGRESS_STEPS "Today" sits in,
 * anchored to observed milestones first, climate projections second,
 * and calendar-month fallback third.
 */
export function computeCurrentTimelineStepId(input: {
  asOfDateIso: string;
  seasonYear: number;
  projectedMilestones?: SeasonClimatePace["projectedMilestones"] | null;
  observedMilestones?: ObservedMilestone[];
}): CalendarStage {
  const { asOfDateIso, seasonYear, projectedMilestones, observedMilestones = [] } =
    input;

  const bud =
    findMilestoneDate("bud_break", observedMilestones, projectedMilestones)
      ?.dateIso ?? `${seasonYear}-04-15`;
  const bloom =
    findMilestoneDate("bloom", observedMilestones, projectedMilestones)
      ?.dateIso ?? `${seasonYear}-06-01`;
  const veraison =
    findMilestoneDate("veraison", observedMilestones, projectedMilestones)
      ?.dateIso ?? `${seasonYear}-07-25`;
  const harvest =
    findMilestoneDate("first_harvest", observedMilestones, projectedMilestones)
      ?.dateIso ?? `${seasonYear}-09-10`;
  const dormancy =
    findMilestoneDate("dormancy", observedMilestones, projectedMilestones)
      ?.dateIso ?? `${seasonYear}-11-01`;

  if (asOfDateIso < bud) return "dormant";
  if (asOfDateIso < bloom) return "bud_break";
  if (asOfDateIso < veraison) return "bloom";
  if (asOfDateIso < harvest) return "veraison";
  if (asOfDateIso < dormancy) return "harvest";
  return "post_harvest";
}
