import type {
  CalendarStage,
  TaskAdjustment,
  TaskScheduleMeta,
} from "./seasons.js";
import type { ActivityType, TaskStatus } from "./types.js";

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * Format a Date or ISO timestamp as YYYY-MM-DD in the given IANA timeZone.
 */
export function isoDateInZone(date: Date | string, timeZone: string): string {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(d);
    const y = parts.find((p) => p.type === "year")?.value ?? "";
    const m = parts.find((p) => p.type === "month")?.value ?? "";
    const day = parts.find((p) => p.type === "day")?.value ?? "";
    if (y && m && day) return `${y}-${m}-${day}`;
  } catch {
    // Fallback to UTC below.
  }
  return d.toISOString().slice(0, 10);
}

function parseIsoYmd(isoDate: string): [number, number, number] {
  const parts = isoDate.split("-");
  const y = Number(parts[0] ?? 1970) || 1970;
  const m = Number(parts[1] ?? 1) || 1;
  const d = Number(parts[2] ?? 1) || 1;
  return [y, m, d];
}

/**
 * Convert YYYY-MM-DD to noon UTC so calendar dates do not drift across timezones.
 */
export function isoDateToNoonUtc(isoDate: string): Date {
  const [y, m, d] = parseIsoYmd(isoDate);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0, 0));
}

/**
 * Add an integer number of calendar days to a YYYY-MM-DD string.
 */
export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = parseIsoYmd(isoDate);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Return signed calendar day difference (aIso - bIso).
 */
export function diffIsoDates(aIso: string, bIso: string): number {
  const [ay, am, ad] = parseIsoYmd(aIso);
  const [by, bm, bd] = parseIsoYmd(bIso);
  const aUtc = Date.UTC(ay, am - 1, ad);
  const bUtc = Date.UTC(by, bm - 1, bd);
  return Math.round((aUtc - bUtc) / 86_400_000);
}

/**
 * Format YYYY-MM-DD as a compact label like "May 18".
 */
export function formatShortMonthDay(isoDate: string): string {
  const [, m, d] = parseIsoYmd(isoDate);
  const month = MONTH_SHORT[m - 1] ?? "Jan";
  return `${month} ${d}`;
}

function clampIsoDate(isoDate: string, minIso: string, maxIso: string): string {
  if (isoDate < minIso) return minIso;
  if (isoDate > maxIso) return maxIso;
  return isoDate;
}

export interface AdjustableScheduleTask {
  id: string;
  templateKey: string | null;
  title: string;
  dueAt: Date | string;
  status: TaskStatus;
  scheduleMeta?: TaskScheduleMeta | null;
}

export interface ComputeCompletionAdjustmentsInput {
  completedTask: {
    id: string;
    templateKey: string | null;
    title: string;
  };
  completedDateIso: string;
  seasonTasks: AdjustableScheduleTask[];
  seasonYear: number;
  timeZone: string;
}

/**
 * Pure schedule-chain recalculation when a task is completed.
 * Slides downstream open, unlocked tasks (e.g. pest_scouting_1 -> pest_scouting_2 -> ...,
 * dormant_prune -> spring_feed, brix_check_<v> -> harvest_<v>) while respecting manual dateLocked pins.
 */
export function computeCompletionAdjustments(
  input: ComputeCompletionAdjustmentsInput,
): TaskAdjustment[] {
  const { completedTask, completedDateIso, seasonTasks, seasonYear, timeZone } =
    input;
  if (!completedTask.templateKey) return [];

  const minIso = `${seasonYear}-01-01`;
  const maxIso = `${seasonYear}-12-15`;

  const dependentsByParent = new Map<string, AdjustableScheduleTask[]>();
  for (const task of seasonTasks) {
    if (task.id === completedTask.id) continue;
    if (task.status !== "pending" && task.status !== "sent") continue;
    const meta = task.scheduleMeta;
    if (!meta || meta.dateLocked) continue;
    const parentKey = meta.dependsOnTemplateKey?.trim();
    if (!parentKey) continue;
    const stepDays = meta.cadenceDays ?? meta.offsetDays;
    if (typeof stepDays !== "number" || !Number.isFinite(stepDays)) continue;

    const bucket = dependentsByParent.get(parentKey) ?? [];
    bucket.push(task);
    dependentsByParent.set(parentKey, bucket);
  }

  const adjustments: TaskAdjustment[] = [];
  const visited = new Set<string>([completedTask.id]);
  const queue: Array<{ templateKey: string; anchorDateIso: string }> = [
    { templateKey: completedTask.templateKey, anchorDateIso: completedDateIso },
  ];

  const completedLabel = formatShortMonthDay(completedDateIso);

  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = dependentsByParent.get(current.templateKey);
    if (!children || children.length === 0) continue;

    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);

      const meta = child.scheduleMeta!;
      const stepDays = (meta.cadenceDays ?? meta.offsetDays ?? 0) as number;
      const targetIso = clampIsoDate(
        addDaysToIsoDate(current.anchorDateIso, stepDays),
        minIso,
        maxIso,
      );
      const prevDueDate =
        child.dueAt instanceof Date ? child.dueAt : new Date(child.dueAt);
      const prevIso = isoDateInZone(prevDueDate, timeZone);
      const deltaDays = diffIsoDates(targetIso, prevIso);

      if (deltaDays !== 0) {
        const deltaLabel = deltaDays > 0 ? `+${deltaDays}d` : `${deltaDays}d`;
        adjustments.push({
          taskId: child.id,
          templateKey: child.templateKey,
          title: child.title,
          previousDueAt: prevDueDate.toISOString(),
          newDueAt: isoDateToNoonUtc(targetIso).toISOString(),
          deltaDays,
          reason: `Moved ${formatShortMonthDay(prevIso)} → ${formatShortMonthDay(targetIso)} (${deltaLabel}): ${completedTask.title} completed ${completedLabel}`,
        });
      }

      if (child.templateKey) {
        queue.push({
          templateKey: child.templateKey,
          anchorDateIso: targetIso,
        });
      }
    }
  }

  return adjustments;
}

export interface MatchableTask {
  id: string;
  title: string;
  dueAt: string;
  status: TaskStatus;
  rowId?: string | null;
  relatedActivityType?: ActivityType | null;
  stage?: CalendarStage | null;
  variety?: string | null;
  templateKey?: string | null;
  seasonStatus?: string | null;
}

export interface FindMatchingTasksInput {
  tasks: MatchableTask[];
  activityType: ActivityType;
  rowId: string | null;
  performedDateIso: string;
  timeZone: string;
  windowDays?: number;
}

export interface MatchedOpenTask {
  task: MatchableTask;
  dueDateIso: string;
  dayDiff: number;
  exactRowMatch: boolean;
}

/**
 * Find open tasks in the active season that match a work log entry by activityType,
 * scope (exact row match or vineyard-wide task), and date window (default ±7 days).
 */
export function findMatchingOpenTasksForActivity(
  input: FindMatchingTasksInput,
): MatchedOpenTask[] {
  const {
    tasks,
    activityType,
    rowId,
    performedDateIso,
    timeZone,
    windowDays = 7,
  } = input;

  const matches: MatchedOpenTask[] = [];
  for (const task of tasks) {
    if (task.status !== "pending" && task.status !== "sent") continue;
    if (task.seasonStatus === "closed") continue;
    if (task.relatedActivityType !== activityType) continue;

    const taskRowId = task.rowId ?? null;
    if (rowId === null) {
      if (taskRowId !== null) continue;
    } else if (taskRowId !== null && taskRowId !== rowId) {
      continue;
    }

    const dueDateIso = isoDateInZone(task.dueAt, timeZone);
    const dayDiff = diffIsoDates(performedDateIso, dueDateIso);
    if (Math.abs(dayDiff) > windowDays) continue;

    matches.push({
      task,
      dueDateIso,
      dayDiff,
      exactRowMatch: rowId !== null && taskRowId === rowId,
    });
  }

  matches.sort((a, b) => {
    if (a.exactRowMatch !== b.exactRowMatch) {
      return a.exactRowMatch ? -1 : 1;
    }
    const absDiff = Math.abs(a.dayDiff) - Math.abs(b.dayDiff);
    if (absDiff !== 0) return absDiff;
    return a.dueDateIso.localeCompare(b.dueDateIso);
  });

  return matches;
}
