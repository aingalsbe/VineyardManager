import { useMemo } from "react";
import {
  CALENDAR_STAGES,
  CALENDAR_STAGE_LABELS,
  STAGE_TO_MILESTONE,
  TIMELINE_PROGRESS_STEPS,
  computeCurrentTimelineStepId,
  inferTaskTimelineStage,
  isoDateInZone,
  type CalendarStage,
  type ObservedMilestone,
  type PhenologyMilestone,
  type SchedulePaceReport,
  type ScheduledTask,
  type TaskStatus,
} from "@vineyard/shared";
import { CalendarCheck2, Check, CheckCircle2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TaskCard } from "@/components/tasks/TaskCard";
import { formatShortDate } from "@/lib/format";
import type { RowVarietyLookup } from "@/lib/rowLabel";

function resolveMilestoneAnchor(input: {
  kind: PhenologyMilestone;
  selectedVariety: string;
  milestones: ObservedMilestone[];
  paceReport: SchedulePaceReport | null;
}): {
  dateIso: string | null;
  observed: boolean;
  varietyLabel: string | null;
} {
  const { kind, selectedVariety, milestones, paceReport } = input;
  const targetLower = selectedVariety.trim().toLowerCase();

  // Prefer variety-specific observation when a variety chip is active
  if (targetLower) {
    const varObs = milestones.find(
      (m) =>
        m.milestone === kind &&
        m.variety?.trim().toLowerCase() === targetLower,
    );
    if (varObs) {
      return {
        dateIso: varObs.observedDate,
        observed: true,
        varietyLabel: varObs.variety,
      };
    }
  }

  // Otherwise vineyard-wide observation, or any recorded observation for this kind
  const vineyardObs =
    milestones.find((m) => m.milestone === kind && !m.variety) ??
    milestones.find((m) => m.milestone === kind) ??
    null;
  if (vineyardObs) {
    return {
      dateIso: vineyardObs.observedDate,
      observed: true,
      varietyLabel: vineyardObs.variety,
    };
  }

  const proj = paceReport?.climatePace?.projectedMilestones;
  if (proj) {
    if (kind === "bud_break") {
      return { dateIso: proj.budBreak, observed: false, varietyLabel: null };
    }
    if (kind === "bloom") {
      return { dateIso: proj.bloom, observed: false, varietyLabel: null };
    }
    if (kind === "veraison") {
      return { dateIso: proj.veraison, observed: false, varietyLabel: null };
    }
    if (kind === "first_harvest") {
      return { dateIso: proj.harvestMid, observed: false, varietyLabel: null };
    }
  }

  return { dateIso: null, observed: false, varietyLabel: null };
}

function stepIndexForStage(stage: CalendarStage): number {
  if (stage === "dormant") return 0;
  if (stage === "bud_break") return 1;
  if (stage === "bloom" || stage === "bloom_to_veraison") return 2;
  if (stage === "veraison") return 3;
  if (stage === "harvest") return 4;
  return 5;
}

export function SeasonTimelineView({
  tasks,
  varieties,
  selectedVariety,
  onSelectVariety,
  timeZone,
  seasonYear,
  paceReport,
  milestones,
  varietyLookup,
  canOperate,
  isClosedSeason,
  onRecordMilestone,
  onEdit,
  onStatusChange,
  onDelete,
}: {
  tasks: ScheduledTask[];
  varieties: string[];
  selectedVariety: string;
  onSelectVariety: (variety: string) => void;
  timeZone: string;
  seasonYear: number;
  paceReport: SchedulePaceReport | null;
  milestones: ObservedMilestone[];
  varietyLookup: RowVarietyLookup;
  canOperate: boolean;
  isClosedSeason: boolean;
  onRecordMilestone?: (kind: PhenologyMilestone, variety?: string | null) => void;
  onEdit?: (task: ScheduledTask) => void;
  onStatusChange?: (task: ScheduledTask, status: TaskStatus) => void;
  onDelete?: (task: ScheduledTask) => void;
}) {
  const todayIso = useMemo(
    () => isoDateInZone(new Date(), timeZone),
    [timeZone],
  );

  const currentStepStage = useMemo(
    () =>
      computeCurrentTimelineStepId({
        asOfDateIso: todayIso,
        seasonYear,
        projectedMilestones: paceReport?.climatePace?.projectedMilestones ?? null,
        observedMilestones: milestones,
      }),
    [todayIso, seasonYear, paceReport, milestones],
  );
  const currentStepIdx = stepIndexForStage(currentStepStage);

  const groupedByStage = useMemo(() => {
    const map = new Map<CalendarStage, ScheduledTask[]>();
    for (const stage of CALENDAR_STAGES) {
      map.set(stage, []);
    }
    for (const task of tasks) {
      const stage = inferTaskTimelineStage({
        stage: task.stage,
        templateKey: task.templateKey,
        dueAt: task.dueAt,
        timeZone,
      });
      map.get(stage)?.push(task);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime(),
      );
    }
    return map;
  }, [tasks, timeZone]);

  const scrollToStage = (stage: CalendarStage) => {
    const target =
      document.getElementById(`timeline-stage-${stage}`) ??
      (stage === "bloom"
        ? document.getElementById("timeline-stage-bloom_to_veraison")
        : null);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="space-y-5">
      {/* Variety filter chips */}
      {varieties.length > 0 ? (
        <div className="space-y-1.5">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Filter timeline by grape variety"
          >
            <button
              type="button"
              aria-pressed={selectedVariety === ""}
              onClick={() => onSelectVariety("")}
              className={
                selectedVariety === ""
                  ? "min-h-11 rounded-full border border-primary bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition-colors"
                  : "min-h-11 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors"
              }
            >
              All vineyard
            </button>
            {varieties.map((variety) => {
              const active = selectedVariety === variety;
              return (
                <button
                  key={variety}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectVariety(active ? "" : variety)}
                  className={
                    active
                      ? "min-h-11 rounded-full border border-primary bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition-colors"
                      : "min-h-11 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors"
                  }
                >
                  {variety}
                </button>
              );
            })}
          </div>
          {selectedVariety ? (
            <p className="text-xs text-muted">
              Showing{" "}
              <span className="font-semibold text-foreground">
                {selectedVariety}
              </span>{" "}
              + whole-vineyard tasks across the full season arc.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Horizontal 6-stage progress bar with live Today marker */}
      <Card className="p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-primary">
            {seasonYear} Season Progress
          </h2>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
            <Clock className="size-3.5" />
            Today: {formatShortDate(todayIso)}
          </span>
        </div>

        <ol
          className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
          aria-label="Season phenology stages"
        >
          {TIMELINE_PROGRESS_STEPS.map((step, idx) => {
            const isPast = idx < currentStepIdx;
            const isCurrent = idx === currentStepIdx;
            const anchor = step.milestone
              ? resolveMilestoneAnchor({
                  kind: step.milestone,
                  selectedVariety,
                  milestones,
                  paceReport,
                })
              : null;

            return (
              <li key={step.id}>
                <button
                  type="button"
                  onClick={() => scrollToStage(step.stage)}
                  className={`flex min-h-[4.5rem] w-full flex-col justify-between rounded-lg border px-3 py-2 text-left transition-colors ${
                    isCurrent
                      ? "border-primary bg-primary/10 ring-1 ring-primary/30"
                      : isPast
                        ? "border-emerald-700/30 bg-emerald-50/50 hover:bg-emerald-50"
                        : "border-border bg-background/60 hover:border-primary/40 hover:bg-card"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-xs font-semibold ${
                        isCurrent
                          ? "text-primary"
                          : isPast
                            ? "text-emerald-900"
                            : "text-foreground"
                      }`}
                    >
                      {step.shortLabel}
                    </span>
                    {isCurrent ? (
                      <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary-foreground">
                        Today
                      </span>
                    ) : isPast ? (
                      <Check className="size-3.5 shrink-0 text-emerald-700" />
                    ) : null}
                  </div>

                  <div className="mt-1.5 text-[11px] leading-tight">
                    {anchor?.dateIso ? (
                      <span
                        className={
                          anchor.observed
                            ? "inline-flex items-center gap-1 font-semibold text-emerald-800"
                            : "text-muted"
                        }
                      >
                        {anchor.observed ? (
                          <CheckCircle2 className="size-3 shrink-0" />
                        ) : null}
                        {anchor.observed ? "" : "Est. "}
                        {formatShortDate(anchor.dateIso)}
                      </span>
                    ) : (
                      <span className="text-muted">
                        {step.stage === "dormant" ? "Jan–Mar" : "Nov"}
                      </span>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </Card>

      {/* Vertical stage-grouped timeline */}
      <div className="space-y-6">
        {CALENDAR_STAGES.map((stage) => {
          const stageTasks = groupedByStage.get(stage) ?? [];
          const milestoneKind = STAGE_TO_MILESTONE[stage] ?? null;
          const anchor = milestoneKind
            ? resolveMilestoneAnchor({
                kind: milestoneKind,
                selectedVariety,
                milestones,
                paceReport,
              })
            : null;

          // Hide stages with 0 tasks unless they carry a milestone anchor on an active season
          if (stageTasks.length === 0 && !milestoneKind) {
            return null;
          }

          const completedCount = stageTasks.filter(
            (t) => t.status === "acknowledged",
          ).length;
          const isCurrentStage =
            stage === currentStepStage ||
            (currentStepStage === "bloom" && stage === "bloom_to_veraison");

          return (
            <section
              key={stage}
              id={`timeline-stage-${stage}`}
              className="scroll-mt-4 space-y-3"
              aria-labelledby={`timeline-heading-${stage}`}
            >
              <div className="flex flex-col gap-2 rounded-xl border border-border bg-card/90 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <h3
                    id={`timeline-heading-${stage}`}
                    className="text-base font-semibold tracking-tight text-foreground"
                  >
                    {CALENDAR_STAGE_LABELS[stage]}
                  </h3>
                  {isCurrentStage ? (
                    <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                      Current stage
                    </span>
                  ) : null}
                  {stageTasks.length > 0 ? (
                    <span className="text-xs font-medium text-muted">
                      {completedCount} / {stageTasks.length} done
                    </span>
                  ) : (
                    <span className="text-xs text-muted">No scheduled tasks</span>
                  )}
                </div>

                {milestoneKind ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {anchor?.dateIso ? (
                      anchor.observed ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/30 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900">
                          <CheckCircle2 className="size-3.5 text-emerald-700" />
                          Observed {formatShortDate(anchor.dateIso)}
                          {anchor.varietyLabel ? ` (${anchor.varietyLabel})` : ""}
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-muted">
                          Estimated {formatShortDate(anchor.dateIso)}
                        </span>
                      )
                    ) : null}

                    {canOperate && !isClosedSeason && onRecordMilestone ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="smTouch"
                        onClick={() =>
                          onRecordMilestone(
                            milestoneKind,
                            selectedVariety || null,
                          )
                        }
                      >
                        <CalendarCheck2 className="mr-1.5 size-3.5 text-primary" />
                        {anchor?.observed
                          ? "Update actual date"
                          : "Record actual date"}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {stageTasks.length > 0 ? (
                <ol className="relative ml-3 space-y-3 border-l-2 border-border pl-5 sm:ml-4 sm:pl-6">
                  {stageTasks.map((task) => {
                    const dueIso = isoDateInZone(task.dueAt, timeZone);
                    const isDone = task.status === "acknowledged";
                    const isDismissed = task.status === "dismissed";
                    const isInProgress = task.status === "sent";
                    const isOverdue =
                      !isDone && !isDismissed && dueIso < todayIso;

                    const dotClass = isDone
                      ? "border-emerald-700 bg-emerald-600"
                      : isOverdue
                        ? "border-health-red bg-health-red"
                        : isInProgress
                          ? "border-primary bg-primary"
                          : isDismissed
                            ? "border-border bg-muted/40"
                            : "border-primary/60 bg-card";

                    return (
                      <li key={task.id} className="relative">
                        <span
                          aria-hidden
                          className={`absolute -left-[27px] top-6 size-3.5 rounded-full border-2 sm:-left-[31px] ${dotClass}`}
                        />
                        <TaskCard
                          task={task}
                          varietyLookup={varietyLookup}
                          onEdit={onEdit}
                          onStatusChange={onStatusChange}
                          onDelete={onDelete}
                        />
                      </li>
                    );
                  })}
                </ol>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}
