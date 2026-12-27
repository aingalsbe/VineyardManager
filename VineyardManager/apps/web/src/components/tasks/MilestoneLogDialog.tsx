import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  PHENOLOGY_MILESTONES,
  PHENOLOGY_MILESTONE_LABELS,
  formatShortMonthDay,
  isoDateInZone,
  type MilestonePreviewResult,
  type PhenologyMilestone,
  type RecordMilestoneResult,
} from "@vineyard/shared";
import { CalendarCheck2, CalendarClock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DiscardChangesDialog } from "@/components/ui/discard-changes-dialog";
import { useModalFocus } from "@/hooks/useModalFocus";
import {
  formSnapshotsDiffer,
  useUnsavedDialogClose,
} from "@/hooks/useUnsavedDialogClose";
import { ApiError, previewMilestone, recordMilestone } from "@/lib/api";
import { formatShortDate } from "@/lib/format";

function todayIsoDate(): string {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${m}-${d}`;
}

export function MilestoneLogDialog({
  vineyardId,
  timeZone,
  varieties,
  initialMilestone = "bud_break",
  initialVariety = null,
  presetVariety,
  presetRowId,
  open,
  onClose,
  onSaved,
}: {
  vineyardId: string;
  timeZone: string;
  varieties: string[];
  initialMilestone?: PhenologyMilestone;
  initialVariety?: string | null;
  /** Prefill variety scope from a dashboard row action. */
  presetVariety?: string | null;
  /** Optional row context from the dashboard quick-action sheet. */
  presetRowId?: string;
  open: boolean;
  onClose: () => void;
  onSaved: (result: RecordMilestoneResult) => Promise<void> | void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  const [milestone, setMilestone] =
    useState<PhenologyMilestone>(initialMilestone);
  const resolvedVariety = presetVariety ?? initialVariety ?? "";
  const [variety, setVariety] = useState<string>(resolvedVariety);
  const [observedDate, setObservedDate] = useState<string>(todayIsoDate());
  const [notes, setNotes] = useState<string>("");

  const [preview, setPreview] = useState<MilestonePreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [selectedShiftIds, setSelectedShiftIds] = useState<Set<string>>(
    new Set(),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = formSnapshotsDiffer(
    {
      milestone,
      variety,
      observedDate,
      notes,
      shifts: [...selectedShiftIds].sort(),
    },
    {
      milestone: initialMilestone,
      variety: presetVariety ?? initialVariety ?? "",
      observedDate: todayIsoDate(),
      notes: "",
      shifts: preview ? preview.suggestedShifts.map((s) => s.id).sort() : [],
    },
  );
  const { requestClose, discardOpen, confirmDiscard, cancelDiscard } =
    useUnsavedDialogClose({ dirty, busy: saving, onClose });

  useModalFocus(panelRef, open, {
    onEscape: discardOpen ? undefined : requestClose,
    busy: saving,
  });

  useEffect(() => {
    if (!open) return;
    setMilestone(initialMilestone);
    setVariety(presetVariety ?? initialVariety ?? "");
    setObservedDate(todayIsoDate());
    setNotes("");
    setError(null);
    setPreview(null);
    setSelectedShiftIds(new Set());
  }, [open, initialMilestone, initialVariety, presetVariety]);

  // Live preview of downstream shifts whenever milestone, variety, or date changes
  useEffect(() => {
    if (!open || !/^\d{4}-\d{2}-\d{2}$/.test(observedDate)) return;
    const controller = new AbortController();
    setPreviewLoading(true);
    previewMilestone(
      vineyardId,
      {
        milestone,
        variety: variety || null,
        observedDate,
      },
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setPreview(data);
        setSelectedShiftIds(new Set(data.suggestedShifts.map((s) => s.id)));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPreview(null);
          setSelectedShiftIds(new Set());
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPreviewLoading(false);
      });

    return () => controller.abort();
  }, [open, vineyardId, milestone, variety, observedDate]);

  if (!open) return null;

  const toggleShift = (id: string, checked: boolean) => {
    setSelectedShiftIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const chosenShifts = (preview?.suggestedShifts ?? []).filter((s) =>
    selectedShiftIds.has(s.id),
  );

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const result = await recordMilestone(vineyardId, {
        milestone,
        variety: variety || null,
        observedDate,
        notes: notes.trim() || null,
        applyShifts: chosenShifts.map((s) => ({
          taskId: s.taskId,
          newDueAt: s.suggestedDueAt,
          reason: s.reason,
        })),
      });
      await onSaved(result);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not record observed milestone.",
      );
    } finally {
      setSaving(false);
    }
  }

  const dialog = createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-foreground/45 p-3 sm:p-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) requestClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl outline-none"
      >
        <div className="border-b border-border px-5 py-4">
          <div className="flex items-center gap-2 text-sm font-medium text-primary">
            <CalendarCheck2 className="size-4" />
            <span>Field observation</span>
          </div>
          <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-tight">
            Record observed milestone
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            Anchor this season’s schedule to what you see in the vineyard. Field
            truth overrides climate estimates.
          </p>
        </div>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => void handleSubmit(event)}
        >
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="milestone-kind">Milestone</Label>
                <select
                  id="milestone-kind"
                  className="mt-1 h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                  value={milestone}
                  disabled={saving}
                  onChange={(event) =>
                    setMilestone(event.target.value as PhenologyMilestone)
                  }
                >
                  {PHENOLOGY_MILESTONES.map((m) => (
                    <option key={m} value={m}>
                      {PHENOLOGY_MILESTONE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="milestone-variety">Scope</Label>
                <select
                  id="milestone-variety"
                  className="mt-1 h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                  value={variety}
                  disabled={saving || Boolean(presetVariety || presetRowId)}
                  onChange={(event) => setVariety(event.target.value)}
                >
                  <option value="">Whole vineyard</option>
                  {varieties.map((v) => (
                    <option key={v} value={v}>
                      {v} only
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <Label htmlFor="milestone-date">Observed date</Label>
              <Input
                id="milestone-date"
                type="date"
                value={observedDate}
                disabled={saving}
                onChange={(event) => setObservedDate(event.target.value)}
              />
              {preview?.baselineDate ? (
                <p className="mt-1 text-xs text-muted">
                  Climate estimate was {formatShortDate(preview.baselineDate)}
                  {preview.deltaDays !== 0
                    ? ` (${
                        preview.deltaDays < 0
                          ? `${Math.abs(preview.deltaDays)} days earlier`
                          : `${preview.deltaDays} days later`
                      })`
                    : " (right on estimate)"}
                  .
                </p>
              ) : null}
            </div>

            <div>
              <Label htmlFor="milestone-notes">Notes (optional)</Label>
              <Textarea
                id="milestone-notes"
                value={notes}
                disabled={saving}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="e.g., 50% green tip visible on North Slope rows"
              />
            </div>

            {previewLoading ? (
              <p className="text-xs text-muted" aria-busy="true">
                Checking downstream tasks…
              </p>
            ) : preview && preview.suggestedShifts.length > 0 ? (
              <section className="rounded-lg border border-primary/30 bg-primary/5 p-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <CalendarClock className="size-4 text-primary" />
                  <span>
                    Downstream tasks to adjust ({preview.suggestedShifts.length})
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {variety
                    ? `Only unlocked tasks for ${variety} are included; other varieties stay untouched.`
                    : "Uncheck any task you want to keep on its current date. Manually pinned tasks are never moved."}
                </p>
                <ul className="mt-2.5 space-y-2">
                  {preview.suggestedShifts.map((shift) => {
                    const curIso = isoDateInZone(shift.currentDueAt, timeZone);
                    const nextIso = isoDateInZone(shift.suggestedDueAt, timeZone);
                    const deltaLabel =
                      shift.deltaDays > 0
                        ? `+${shift.deltaDays}d`
                        : `${shift.deltaDays}d`;
                    return (
                      <li
                        key={shift.id}
                        className="rounded-md border border-border/80 bg-card p-2.5 text-sm"
                      >
                        <label className="flex cursor-pointer items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={selectedShiftIds.has(shift.id)}
                            disabled={saving}
                            onChange={(event) =>
                              toggleShift(shift.id, event.target.checked)
                            }
                            className="mt-1 size-4 shrink-0 accent-primary"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-foreground">
                                {shift.title}
                              </span>
                              {shift.variety ? (
                                <Badge variant="muted">{shift.variety}</Badge>
                              ) : null}
                              <span className="ml-auto text-xs font-semibold text-primary">
                                {formatShortMonthDay(curIso)} →{" "}
                                {formatShortMonthDay(nextIso)} ({deltaLabel})
                              </span>
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : preview ? (
              <p className="rounded-lg border border-border bg-background/50 px-3 py-2 text-xs text-muted">
                No downstream unlocked tasks need to move for this date.
              </p>
            ) : null}

            {error ? (
              <p className="text-sm font-medium text-health-red" role="alert">
                {error}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-border bg-background/60 px-5 py-4 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={saving}
              onClick={requestClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="w-full sm:w-auto"
              disabled={saving}
            >
              {saving
                ? "Saving…"
                : chosenShifts.length > 0
                  ? `Record & shift ${chosenShifts.length} ${chosenShifts.length === 1 ? "task" : "tasks"}`
                  : "Record milestone"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );

  return (
    <>
      {dialog}
      <DiscardChangesDialog
        open={discardOpen}
        onKeepEditing={cancelDiscard}
        onDiscard={confirmDiscard}
      />
    </>
  );
}
