import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CALENDAR_STAGES,
  CALENDAR_STAGE_LABELS,
  type ActiveSeasonSchedulePreview,
  type ApplyScheduleResult,
  type NewSeasonSuggestedTask,
} from "@vineyard/shared";
import { CalendarClock, CheckCircle2, Link2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DiscardChangesDialog } from "@/components/ui/discard-changes-dialog";
import { useModalFocus } from "@/hooks/useModalFocus";
import {
  formSnapshotsDiffer,
  useUnsavedDialogClose,
} from "@/hooks/useUnsavedDialogClose";
import {
  ApiError,
  applyActiveSchedule,
  getActiveSchedulePreview,
} from "@/lib/api";
import { formatShortDate } from "@/lib/format";

function describeDependency(
  task: NewSeasonSuggestedTask,
  titleByKey: Map<string, string>,
): string | null {
  const meta = task.scheduleMeta;
  if (!meta?.dependsOnTemplateKey) return null;
  const parentTitle =
    titleByKey.get(meta.dependsOnTemplateKey) ?? meta.dependsOnTemplateKey;
  const days = meta.cadenceDays ?? meta.offsetDays;
  if (typeof days === "number" && days > 0) {
    return `Auto-slides +${days}d after ${parentTitle}`;
  }
  return `Linked to ${parentTitle}`;
}

export function ScheduleBuilderDialog({
  vineyardId,
  open,
  onClose,
  onApplied,
}: {
  vineyardId: string;
  open: boolean;
  onClose: () => void;
  onApplied: (result: ApplyScheduleResult) => Promise<void> | void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<ActiveSeasonSchedulePreview | null>(
    null,
  );
  const [tasks, setTasks] = useState<NewSeasonSuggestedTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [baselineTasks, setBaselineTasks] = useState<NewSeasonSuggestedTask[]>(
    [],
  );
  const dirty = formSnapshotsDiffer(
    tasks.map((t) => ({
      templateKey: t.templateKey,
      checked: t.checked,
      dueDate: t.dueDate,
    })),
    baselineTasks.map((t) => ({
      templateKey: t.templateKey,
      checked: t.checked,
      dueDate: t.dueDate,
    })),
  );
  const { requestClose, discardOpen, confirmDiscard, cancelDiscard } =
    useUnsavedDialogClose({ dirty, busy: submitting, onClose });

  useModalFocus(panelRef, open, {
    onEscape: discardOpen ? undefined : requestClose,
    busy: submitting,
  });

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    setSubmitError(null);
    setPreview(null);
    setTasks([]);
    setBaselineTasks([]);

    getActiveSchedulePreview(vineyardId, controller.signal)
      .then((data) => {
        setPreview(data);
        const nextTasks = data.tasks.map((t) => ({ ...t }));
        setTasks(nextTasks);
        setBaselineTasks(nextTasks.map((t) => ({ ...t })));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(
          err instanceof ApiError
            ? err.message
            : "Could not load the season schedule preview.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [open, vineyardId]);

  const titleByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tasks) map.set(t.templateKey, t.title);
    return map;
  }, [tasks]);

  const grouped = useMemo(() => {
    return CALENDAR_STAGES.map((stage) => ({
      stage,
      label: CALENDAR_STAGE_LABELS[stage],
      items: tasks.filter((t) => t.stage === stage),
    })).filter((g) => g.items.length > 0);
  }, [tasks]);

  const newSelectedCount = tasks.filter(
    (t) => t.checked && !t.alreadyExists,
  ).length;
  const alreadyPresentCount = tasks.filter((t) => t.alreadyExists).length;

  function toggleTask(templateKey: string, checked: boolean) {
    setTasks((prev) =>
      prev.map((t) =>
        t.templateKey === templateKey ? { ...t, checked } : t,
      ),
    );
  }

  function setTaskDate(templateKey: string, dueDate: string) {
    setTasks((prev) =>
      prev.map((t) =>
        t.templateKey === templateKey ? { ...t, dueDate } : t,
      ),
    );
  }

  async function handleApply() {
    if (!preview) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await applyActiveSchedule(vineyardId, {
        tasks: tasks.map((t) => ({
          templateKey: t.templateKey,
          dueDate: t.dueDate,
          checked: t.checked && !t.alreadyExists,
          title: t.title,
          body: t.body,
          relatedActivityType: t.relatedActivityType,
          stage: t.stage,
          variety: t.variety ?? null,
          scheduleMeta: t.scheduleMeta ?? null,
        })),
      });
      await onApplied(result);
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : "Could not apply the schedule. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) return null;

  return (
    <>
      {createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-foreground/45 p-3 sm:p-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) requestClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl outline-none"
      >
        <div className="border-b border-border px-5 py-4">
          <div className="flex items-center gap-2 text-sm font-medium text-primary">
            <CalendarClock className="size-4" />
            <span>Adaptive season schedule</span>
          </div>
          <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-tight">
            {preview
              ? `Build & review ${preview.year} schedule`
              : "Loading season schedule…"}
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            Built from your location’s historical weather and confirmed grape
            profiles. Follow-up tasks automatically slide when earlier work is
            completed.
          </p>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="space-y-3" aria-busy="true">
              <div className="h-16 animate-pulse rounded-lg bg-background/70" />
              <div className="h-24 animate-pulse rounded-lg bg-background/70" />
              <div className="h-24 animate-pulse rounded-lg bg-background/70" />
              <p className="sr-only">Building location and variety schedule</p>
            </div>
          ) : null}

          {loadError ? (
            <p
              className="rounded-lg border border-health-red/30 bg-health-red/5 p-3 text-sm font-medium text-health-red"
              role="alert"
            >
              {loadError}
            </p>
          ) : null}

          {preview ? (
            <>
              <div className="rounded-lg border border-border bg-background/50 p-3.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-foreground">
                    {preview.calendarSource === "location"
                      ? `Location climate model (${preview.climateSummary?.yearsAnalyzed ?? 10}-year history)`
                      : "Fixed calendar fallback"}
                  </p>
                  <Badge variant="muted">
                    {preview.existingTaskCount} tasks currently in {preview.year}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted">{preview.calendarNote}</p>

                {preview.climateSummary ? (
                  <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {preview.climateSummary.avgLastSpringFrost ? (
                      <MilestonePill
                        label="Last spring frost"
                        value={formatShortDate(
                          preview.climateSummary.avgLastSpringFrost,
                        )}
                      />
                    ) : null}
                    {preview.climateSummary.estimatedBudBreak ? (
                      <MilestonePill
                        label="Est. bud break"
                        value={formatShortDate(
                          preview.climateSummary.estimatedBudBreak,
                        )}
                      />
                    ) : null}
                    {preview.climateSummary.estimatedBloom ? (
                      <MilestonePill
                        label="Est. bloom"
                        value={formatShortDate(
                          preview.climateSummary.estimatedBloom,
                        )}
                      />
                    ) : null}
                    {preview.climateSummary.estimatedVeraison ? (
                      <MilestonePill
                        label="Est. veraison"
                        value={formatShortDate(
                          preview.climateSummary.estimatedVeraison,
                        )}
                      />
                    ) : null}
                    {preview.climateSummary.avgFirstFallFrost ? (
                      <MilestonePill
                        label="First fall frost"
                        value={formatShortDate(
                          preview.climateSummary.avgFirstFallFrost,
                        )}
                      />
                    ) : null}
                  </dl>
                ) : null}
              </div>

              {grouped.map((group) => (
                <section key={group.stage} className="space-y-2">
                  <h3 className="text-sm font-semibold text-primary">
                    {group.label}
                  </h3>
                  <ul className="space-y-2">
                    {group.items.map((task) => {
                      const depHint = describeDependency(task, titleByKey);
                      const disabled = Boolean(task.alreadyExists) || submitting;
                      return (
                        <li
                          key={task.templateKey}
                          className={
                            task.alreadyExists
                              ? "rounded-lg border border-border/60 bg-background/30 p-3 opacity-75"
                              : "rounded-lg border border-border bg-background/50 p-3"
                          }
                        >
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={
                                  task.alreadyExists ? true : task.checked
                                }
                                disabled={disabled}
                                onChange={(event) =>
                                  toggleTask(
                                    task.templateKey,
                                    event.target.checked,
                                  )
                                }
                                className="mt-1 size-4 shrink-0 accent-primary"
                              />
                              <span className="min-w-0">
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium text-foreground">
                                    {task.title}
                                  </span>
                                  {task.variety ? (
                                    <Badge variant="muted">{task.variety}</Badge>
                                  ) : null}
                                  {task.isEstimate ? (
                                    <Badge variant="muted">Estimate</Badge>
                                  ) : null}
                                  {task.alreadyExists ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
                                      <CheckCircle2 className="size-3" />
                                      Already on schedule
                                    </span>
                                  ) : null}
                                </span>
                                <span className="mt-0.5 block text-xs text-muted">
                                  {task.body}
                                </span>
                                {depHint ? (
                                  <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary">
                                    <Link2 className="size-3 shrink-0" />
                                    {depHint}
                                  </span>
                                ) : null}
                              </span>
                            </label>
                            <div className="shrink-0 sm:w-40">
                              <Input
                                type="date"
                                aria-label={`Due date for ${task.title}`}
                                value={task.dueDate}
                                disabled={
                                  Boolean(task.alreadyExists) ||
                                  !task.checked ||
                                  submitting
                                }
                                onChange={(event) =>
                                  setTaskDate(
                                    task.templateKey,
                                    event.target.value,
                                  )
                                }
                              />
                            </div>
                          </div>
                          <details className="mt-1.5 pl-6.5 text-xs text-muted">
                            <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-primary sm:min-h-0">
                              Why this date?
                            </summary>
                            <p className="mt-1">{task.source}</p>
                          </details>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </>
          ) : null}

          {submitError ? (
            <p className="text-sm font-medium text-health-red" role="alert">
              {submitError}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-border bg-background/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted">
            {preview
              ? `${newSelectedCount} new ${newSelectedCount === 1 ? "task" : "tasks"} selected${
                  alreadyPresentCount > 0
                    ? ` · ${alreadyPresentCount} already on schedule`
                    : ""
                }`
              : ""}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={submitting}
              onClick={requestClose}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={
                loading || !preview || submitting || newSelectedCount === 0
              }
              onClick={() => void handleApply()}
            >
              {submitting
                ? "Applying…"
                : preview
                  ? `Add ${newSelectedCount} ${newSelectedCount === 1 ? "task" : "tasks"} to ${preview.year}`
                  : "Apply schedule"}
            </Button>
          </div>
        </div>
      </div>
    </div>,
        document.body,
      )}
      <DiscardChangesDialog
        open={discardOpen}
        onKeepEditing={cancelDiscard}
        onDiscard={confirmDiscard}
      />
    </>
  );
}

function MilestonePill({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border/80 bg-card px-2.5 py-1.5">
      <dt className="text-[11px] font-medium text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-foreground">{value}</dd>
    </div>
  );
}
