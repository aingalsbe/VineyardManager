import { z } from "zod";
import type {
  PaceEvaluatableTask,
  SuggestedScheduleShift,
} from "./climate-pace.js";
import { applyShiftItemSchema } from "./climate-pace.js";
import {
  addDaysToIsoDate,
  diffIsoDates,
  formatShortMonthDay,
  isoDateInZone,
  isoDateToNoonUtc,
} from "./schedule-adjust.js";
import type { CalendarStage, TaskAdjustment } from "./seasons.js";

export const PHENOLOGY_MILESTONES = [
  "bud_break",
  "bloom",
  "veraison",
  "first_harvest",
  "dormancy",
] as const;
export type PhenologyMilestone = (typeof PHENOLOGY_MILESTONES)[number];

export const PHENOLOGY_MILESTONE_LABELS: Record<PhenologyMilestone, string> = {
  bud_break: "First bud break",
  bloom: "Bloom (50% capfall)",
  veraison: "Veraison (color change)",
  first_harvest: "First harvest pick",
  dormancy: "Dormancy / leaf drop",
};

export const PHENOLOGY_MILESTONE_SHORT_LABELS: Record<
  PhenologyMilestone,
  string
> = {
  bud_break: "Bud break",
  bloom: "Bloom",
  veraison: "Veraison",
  first_harvest: "First harvest",
  dormancy: "Dormancy",
};

export const PHENOLOGY_MILESTONE_SOURCES = ["manual", "harvest_auto"] as const;
export type PhenologyMilestoneSource =
  (typeof PHENOLOGY_MILESTONE_SOURCES)[number];

export interface ObservedMilestone {
  id: string;
  milestone: PhenologyMilestone;
  variety: string | null;
  observedDate: string; // YYYY-MM-DD
  notes?: string | null;
  source: PhenologyMilestoneSource;
  recordedBy?: string | null;
  recordedAt: string; // ISO timestamp
}

export interface MilestonePreviewResult {
  milestone: PhenologyMilestone;
  variety: string | null;
  observedDate: string;
  baselineDate: string | null;
  deltaDays: number;
  suggestedShifts: SuggestedScheduleShift[];
}

export interface SeasonMilestonesResponse {
  seasonId: string;
  year: number;
  milestones: ObservedMilestone[];
  previousYear: number | null;
  previousYearMilestones: ObservedMilestone[];
}

export interface RecordMilestoneResult {
  seasonId: string;
  year: number;
  milestone: ObservedMilestone;
  milestones: ObservedMilestone[];
  adjustments: TaskAdjustment[];
}

export const phenologyMilestoneSchema = z.enum(PHENOLOGY_MILESTONES);

export const observedMilestoneSchema = z.object({
  id: z.string().trim().min(1).max(160),
  milestone: phenologyMilestoneSchema,
  variety: z.string().trim().max(80).nullable(),
  observedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD for observedDate"),
  notes: z.string().max(1000).nullable().optional(),
  source: z.enum(PHENOLOGY_MILESTONE_SOURCES).default("manual"),
  recordedBy: z.string().nullable().optional(),
  recordedAt: z.string(),
});

export const previewMilestoneSchema = z.object({
  milestone: phenologyMilestoneSchema,
  variety: z
    .union([z.string().trim().max(80), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  observedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD for observedDate"),
});

export type PreviewMilestoneInput = z.infer<typeof previewMilestoneSchema>;

export const recordMilestoneSchema = z.object({
  milestone: phenologyMilestoneSchema,
  variety: z
    .union([z.string().trim().max(80), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  observedDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD for observedDate"),
  notes: z
    .string()
    .max(1000)
    .nullable()
    .optional()
    .transform((v) => {
      const trimmed = v?.trim();
      return trimmed ? trimmed : null;
    }),
  applyShifts: z.array(applyShiftItemSchema).max(100).optional(),
});

export type RecordMilestoneInput = z.infer<typeof recordMilestoneSchema>;

export function buildMilestoneId(
  milestone: PhenologyMilestone,
  variety: string | null,
): string {
  const slug = variety
    ? variety
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "") || "variety"
    : "vineyard";
  return `${milestone}:${slug}`;
}

const STAGE_ORDER: Record<CalendarStage, number> = {
  dormant: 0,
  bud_break: 1,
  bloom: 2,
  bloom_to_veraison: 3,
  veraison: 4,
  harvest: 5,
  post_harvest: 6,
};

function inferStageForTask(task: PaceEvaluatableTask): CalendarStage | null {
  if (
    task.stage &&
    Object.prototype.hasOwnProperty.call(STAGE_ORDER, task.stage)
  ) {
    return task.stage as CalendarStage;
  }
  const key = task.templateKey ?? "";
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
  return null;
}

function isTaskDownstreamOfMilestone(
  milestone: PhenologyMilestone,
  task: PaceEvaluatableTask,
): boolean {
  const stage = inferStageForTask(task);
  if (!stage) return false;
  const key = task.templateKey ?? "";

  if (milestone === "bud_break") {
    if (key === "dormant_prune" || key === "frost_watch_early_bud") return false;
    return (
      STAGE_ORDER[stage] >= STAGE_ORDER.bud_break &&
      STAGE_ORDER[stage] <= STAGE_ORDER.harvest
    );
  }
  if (milestone === "bloom") {
    if (key === "strip_weed_pass_1") return false;
    return (
      STAGE_ORDER[stage] >= STAGE_ORDER.bloom_to_veraison &&
      STAGE_ORDER[stage] <= STAGE_ORDER.harvest
    );
  }
  if (milestone === "veraison") {
    return (
      key.startsWith("brix_check_") ||
      key.startsWith("harvest_") ||
      key === "harvest_window" ||
      stage === "harvest"
    );
  }
  if (milestone === "dormancy") {
    return stage === "post_harvest" || key === "winterize_hill_up";
  }
  // first_harvest doesn't shift future phenology tasks automatically
  return false;
}

/**
 * Pure deterministic preview of downstream open, unlocked tasks that would shift
 * when a grower logs an observed phenology milestone (field truth beats estimates).
 *
 * Scope isolation:
 * - Recording a variety-specific milestone (e.g. Chardonel bud break) ONLY shifts
 *   unlocked downstream tasks for that variety — leaving other varieties untouched.
 * - Recording a whole-vineyard milestone shifts vineyard-wide downstream tasks and
 *   any variety tasks that do NOT already have their own variety-specific observation
 *   for this milestone.
 */
export function computeMilestoneShiftPreview(input: {
  milestone: PhenologyMilestone;
  variety: string | null;
  observedDateIso: string;
  baselineDateIso: string | null;
  openTasks: PaceEvaluatableTask[];
  existingMilestones?: ObservedMilestone[];
  seasonYear: number;
  timeZone: string;
}): MilestonePreviewResult {
  const {
    milestone,
    variety,
    observedDateIso,
    baselineDateIso,
    openTasks,
    existingMilestones = [],
    seasonYear,
    timeZone,
  } = input;

  if (milestone === "first_harvest") {
    return {
      milestone,
      variety,
      observedDate: observedDateIso,
      baselineDate: baselineDateIso,
      deltaDays: baselineDateIso
        ? diffIsoDates(observedDateIso, baselineDateIso)
        : 0,
      suggestedShifts: [],
    };
  }

  const deltaDays = baselineDateIso
    ? diffIsoDates(observedDateIso, baselineDateIso)
    : 0;

  // Dormancy can anchor winterize_hill_up directly to observedDate + 7d even without a baselineDate
  if (milestone !== "dormancy" && (!baselineDateIso || deltaDays === 0)) {
    return {
      milestone,
      variety,
      observedDate: observedDateIso,
      baselineDate: baselineDateIso,
      deltaDays,
      suggestedShifts: [],
    };
  }

  const minIso = `${seasonYear}-01-01`;
  const maxIso = `${seasonYear}-12-15`;
  const clampIso = (iso: string) =>
    iso < minIso ? minIso : iso > maxIso ? maxIso : iso;

  const targetVarietyLower = variety?.trim().toLowerCase() ?? null;
  const varietiesWithOwnObservation = new Set(
    existingMilestones
      .filter((m) => m.milestone === milestone && m.variety)
      .map((m) => m.variety!.trim().toLowerCase()),
  );

  const milestoneLabel = PHENOLOGY_MILESTONE_SHORT_LABELS[milestone].toLowerCase();
  const scopePrefix = variety ? `${variety} ${milestoneLabel}` : `Vineyard ${milestoneLabel}`;
  const obsLabel = formatShortMonthDay(observedDateIso);

  const suggestedShifts: SuggestedScheduleShift[] = [];

  for (const task of openTasks) {
    if (task.status !== "pending" && task.status !== "sent") continue;
    if (task.scheduleMeta?.dateLocked) continue;
    if (!isTaskDownstreamOfMilestone(milestone, task)) continue;

    const taskVarietyLower = task.variety?.trim().toLowerCase() ?? null;
    if (targetVarietyLower) {
      // Variety-specific observation ONLY affects tasks for that variety
      if (taskVarietyLower !== targetVarietyLower) continue;
    } else if (
      taskVarietyLower &&
      varietiesWithOwnObservation.has(taskVarietyLower)
    ) {
      // Whole-vineyard observation respects existing variety-specific observations
      continue;
    }

    const prevDate =
      task.dueAt instanceof Date ? task.dueAt : new Date(task.dueAt);
    const prevIso = isoDateInZone(prevDate, timeZone);

    let targetIso: string;
    let reason: string;

    if (milestone === "dormancy") {
      targetIso = clampIso(addDaysToIsoDate(observedDateIso, 7));
      const shiftDelta = diffIsoDates(targetIso, prevIso);
      if (shiftDelta === 0) continue;
      const dStr = shiftDelta > 0 ? `+${shiftDelta}d` : `${shiftDelta}d`;
      reason = `Move ${formatShortMonthDay(prevIso)} → ${formatShortMonthDay(targetIso)} (${dStr}): ${scopePrefix} observed ${obsLabel}`;
      suggestedShifts.push({
        id: `milestone:${milestone}:${task.id}`,
        category: "gdd_pace",
        severity: "info",
        taskId: task.id,
        templateKey: task.templateKey,
        title: task.title,
        variety: task.variety ?? null,
        currentDueAt: prevDate.toISOString(),
        suggestedDueAt: isoDateToNoonUtc(targetIso).toISOString(),
        deltaDays: shiftDelta,
        reason,
      });
      continue;
    }

    targetIso = clampIso(addDaysToIsoDate(prevIso, deltaDays));
    const shiftDelta = diffIsoDates(targetIso, prevIso);
    if (shiftDelta === 0) continue;

    const dStr = shiftDelta > 0 ? `+${shiftDelta}d` : `${shiftDelta}d`;
    const paceWords =
      deltaDays < 0
        ? `${Math.abs(deltaDays)}d earlier than est.`
        : `${deltaDays}d later than est.`;
    reason = `Move ${formatShortMonthDay(prevIso)} → ${formatShortMonthDay(targetIso)} (${dStr}): ${scopePrefix} observed ${obsLabel} (${paceWords})`;

    suggestedShifts.push({
      id: `milestone:${milestone}:${task.id}`,
      category: "gdd_pace",
      severity: "info",
      taskId: task.id,
      templateKey: task.templateKey,
      title: task.title,
      variety: task.variety ?? null,
      currentDueAt: prevDate.toISOString(),
      suggestedDueAt: isoDateToNoonUtc(targetIso).toISOString(),
      deltaDays: shiftDelta,
      reason,
    });
  }

  suggestedShifts.sort((a, b) =>
    a.suggestedDueAt.localeCompare(b.suggestedDueAt),
  );

  return {
    milestone,
    variety,
    observedDate: observedDateIso,
    baselineDate: baselineDateIso,
    deltaDays,
    suggestedShifts,
  };
}
