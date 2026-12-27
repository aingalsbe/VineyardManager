import {
  ACTIVITY_TYPE_LABELS,
  ACTIVITY_TYPES,
  WATERING_METHODS,
  createActivitySchema,
  findMatchingOpenTasksForActivity,
  formatShortMonthDay,
  updateActivitySchema,
  type Activity,
  type ActivityType,
  type Row,
  type ScheduledTask,
  type TaskAdjustment,
  type WateringMethod,
} from "@vineyard/shared";
import { CheckSquare } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import { DiscardChangesDialog } from "@/components/ui/discard-changes-dialog";
import {
  FormDialogBody,
  FormDialogOverlay,
  FormDialogPanel,
} from "@/components/ui/form-dialog-overlay";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useModalFocus } from "@/hooks/useModalFocus";
import {
  formSnapshotsDiffer,
  useUnsavedDialogClose,
} from "@/hooks/useUnsavedDialogClose";
import {
  ApiError,
  createActivityWithMeta,
  listTasks,
  updateActivity,
  uploadActivityPhoto,
} from "@/lib/api";
import { resizePhotoForUpload } from "@/lib/resizePhoto";
import { rowLabel } from "@/lib/rowLabel";

type FormValues = {
  activityType: ActivityType;
  scopeType: "vineyard" | "row";
  rowId: string;
  performedAt: string;
  notes: string;
  durationMin: string;
  method: WateringMethod;
};

function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function isoDatePart(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return todayIsoDate();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function emptyValues(presetType?: ActivityType): FormValues {
  return {
    activityType: presetType ?? "pruning",
    scopeType: "row",
    rowId: "",
    performedAt: todayIsoDate(),
    notes: "",
    durationMin: "",
    method: "drip",
  };
}

function valuesFromActivity(activity: Activity): FormValues {
  const details =
    activity.details && typeof activity.details === "object"
      ? (activity.details as Record<string, unknown>)
      : {};
  const notes = typeof details.notes === "string" ? details.notes : "";
  const durationMin =
    typeof details.durationMin === "number" && Number.isFinite(details.durationMin)
      ? String(details.durationMin)
      : "";
  const rawMethod = typeof details.method === "string" ? details.method : "drip";
  const method = (WATERING_METHODS as readonly string[]).includes(rawMethod)
    ? (rawMethod as WateringMethod)
    : "drip";
  return {
    activityType: activity.activityType,
    scopeType: activity.scopeType === "row" ? "row" : "vineyard",
    rowId: activity.rowId ?? "",
    performedAt: isoDatePart(activity.performedAt),
    notes,
    durationMin,
    method,
  };
}

function formatDayDiff(dayDiff: number): string {
  if (dayDiff === 0) return "due on this date";
  if (dayDiff < 0) {
    const abs = Math.abs(dayDiff);
    return `${abs} ${abs === 1 ? "day" : "days"} early`;
  }
  return `${dayDiff} ${dayDiff === 1 ? "day" : "days"} after due date`;
}

export function ActivityFormDialog({
  vineyardId,
  rows,
  timeZone,
  activity,
  presetType,
  presetRowId,
  open,
  onClose,
  onSaved,
}: {
  vineyardId: string;
  rows: Row[];
  timeZone?: string;
  /** Present when editing an existing work log entry (F1, D-06). */
  activity?: Activity | null;
  presetType?: ActivityType;
  presetRowId?: string;
  open: boolean;
  onClose: () => void;
  onSaved: (meta?: {
    completedTask?: ScheduledTask | null;
    adjustedTasks?: TaskAdjustment[];
  }) => Promise<void> | void;
}) {
  const titleId = useId();
  const isEditing = Boolean(activity);
  const [values, setValues] = useState<FormValues>(emptyValues(presetType));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [openTasks, setOpenTasks] = useState<ScheduledTask[]>([]);
  const [markTaskComplete, setMarkTaskComplete] = useState(true);
  const [selectedTaskId, setSelectedTaskId] = useState<string>("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);

  useEffect(() => {
    if (!open) return;
    if (activity) {
      setValues(valuesFromActivity(activity));
    } else {
      const next = emptyValues(presetType);
      if (presetRowId) {
        next.scopeType = "row";
        next.rowId = presetRowId;
      }
      setValues(next);
    }
    setFieldErrors({});
    setFormError(null);
    setMarkTaskComplete(true);
    setSelectedTaskId("");
    setPhotoFile(null);
  }, [open, activity, presetType, presetRowId]);

  useEffect(() => {
    if (!open || isEditing) {
      setOpenTasks([]);
      return;
    }
    const controller = new AbortController();
    listTasks(vineyardId, controller.signal, { seasonId: "current" })
      .then((tasks) => {
        setOpenTasks(
          tasks.filter(
            (t) => t.status === "pending" || t.status === "sent",
          ),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setOpenTasks([]);
      });
    return () => controller.abort();
  }, [open, isEditing, vineyardId]);

  const effectiveTimeZone =
    timeZone ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    "America/Chicago";

  const matchingTasks = useMemo(() => {
    if (isEditing || openTasks.length === 0 || !values.performedAt) return [];
    return findMatchingOpenTasksForActivity({
      tasks: openTasks,
      activityType: values.activityType,
      rowId: values.scopeType === "row" ? values.rowId || null : null,
      performedDateIso: values.performedAt,
      timeZone: effectiveTimeZone,
      windowDays: 7,
    });
  }, [
    isEditing,
    openTasks,
    values.activityType,
    values.scopeType,
    values.rowId,
    values.performedAt,
    effectiveTimeZone,
  ]);

  const topMatchId = matchingTasks[0]?.task.id ?? "";
  useEffect(() => {
    if (!topMatchId) {
      setSelectedTaskId("");
      return;
    }
    setSelectedTaskId((current) =>
      matchingTasks.some((m) => m.task.id === current) ? current : topMatchId,
    );
    setMarkTaskComplete(true);
  }, [topMatchId, matchingTasks]);

  const panelRef = useRef<HTMLDivElement>(null);
  const baseline = useMemo(() => {
    if (activity) return valuesFromActivity(activity);
    const next = emptyValues(presetType);
    if (presetRowId) {
      next.scopeType = "row";
      next.rowId = presetRowId;
    }
    return next;
  }, [activity, presetType, presetRowId]);
  const dirty =
    formSnapshotsDiffer(values, baseline) ||
    photoFile !== null ||
    (!isEditing && (!markTaskComplete || (topMatchId !== "" && selectedTaskId !== topMatchId)));
  const { requestClose, discardOpen, confirmDiscard, cancelDiscard } =
    useUnsavedDialogClose({ dirty, busy: saving, onClose });
  useModalFocus(panelRef, open, {
    onEscape: discardOpen ? undefined : requestClose,
    busy: saving,
  });

  if (!open) return null;

  const setField = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const activeMatch =
    matchingTasks.find((m) => m.task.id === selectedTaskId) ??
    matchingTasks[0] ??
    null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (values.scopeType === "row" && !values.rowId) {
      setFieldErrors({ rowId: "Select a row" });
      return;
    }

    const existingDetails =
      activity?.details && typeof activity.details === "object"
        ? { ...(activity.details as Record<string, unknown>) }
        : {};
    const details: Record<string, unknown> = { ...existingDetails };
    if (values.notes.trim()) details.notes = values.notes.trim();
    else delete details.notes;

    if (values.activityType === "watering") {
      if (values.durationMin) {
        details.durationMin = Number(values.durationMin);
      } else {
        delete details.durationMin;
      }
      details.method = values.method;
    }

    if (activity) {
      const parsed = updateActivitySchema.safeParse({
        scopeType: values.scopeType,
        scopeId: values.scopeType === "vineyard" ? vineyardId : values.rowId,
        activityType: values.activityType,
        performedAt: values.performedAt,
        details,
      });

      if (!parsed.success) {
        const next: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = issue.path[0];
          if (typeof key === "string" && !next[key]) next[key] = issue.message;
        }
        setFieldErrors(next);
        return;
      }

      setFieldErrors({});
      setSaving(true);
      try {
        await updateActivity(activity.id, parsed.data);
        if (photoFile) {
          const resized = await resizePhotoForUpload(photoFile);
          await uploadActivityPhoto(vineyardId, activity.id, resized);
        }
        await onSaved();
        onClose();
      } catch (error) {
        setFormError(
          error instanceof ApiError
            ? error.message
            : "Could not save changes. Try again.",
        );
      } finally {
        setSaving(false);
      }
      return;
    }

    const completeTaskId =
      markTaskComplete && activeMatch ? activeMatch.task.id : null;

    const parsed = createActivitySchema.safeParse({
      scopeType: values.scopeType,
      scopeId: values.scopeType === "vineyard" ? vineyardId : values.rowId,
      activityType: values.activityType,
      performedAt: values.performedAt,
      details,
      source: "manual",
      completeTaskId,
    });

    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string" && !next[key]) next[key] = issue.message;
      }
      setFieldErrors(next);
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const result = await createActivityWithMeta(vineyardId, parsed.data);
      if (photoFile) {
        const resized = await resizePhotoForUpload(photoFile);
        await uploadActivityPhoto(vineyardId, result.activity.id, resized);
      }
      await onSaved({
        completedTask: result.completedTask,
        adjustedTasks: result.adjustedTasks,
      });
      onClose();
    } catch (error) {
      setFormError(
        error instanceof ApiError
          ? error.message
          : "Could not save the work log. Try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <FormDialogOverlay onBackdropMouseDown={requestClose}>
      <FormDialogPanel panelRef={panelRef} labelledBy={titleId} className="max-w-lg">
        <FormDialogBody>
        <h2 id={titleId} className="text-2xl font-semibold tracking-tight">
          {isEditing ? "Edit work entry" : "Log work"}
        </h2>
        <p className="mt-1 text-muted">
          {isEditing
            ? "Update what happened on the vineyard or a single row."
            : "Record what happened on the vineyard or a single row."}
        </p>

        <form className="mt-6 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
          <Field
            label="Type"
            htmlFor="activity-type"
            error={fieldErrors.activityType}
          >
            <select
              id="activity-type"
              className="h-11 w-full rounded-md border border-border bg-card px-3 text-base"
              value={values.activityType}
              onChange={(event) =>
                setField("activityType", event.target.value as ActivityType)
              }
            >
              {ACTIVITY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {ACTIVITY_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </Field>

          {values.activityType === "harvest" ? (
            <p className="text-sm text-muted">
              Yield still lives on Harvests. This is only a work note.
            </p>
          ) : null}

          <Field label="Scope" htmlFor="activity-scope" error={fieldErrors.scopeType}>
            <select
              id="activity-scope"
              className="h-11 w-full rounded-md border border-border bg-card px-3 text-base"
              value={values.scopeType}
              disabled={!isEditing && Boolean(presetRowId)}
              onChange={(event) =>
                setField("scopeType", event.target.value as "vineyard" | "row")
              }
            >
              <option value="vineyard">Whole vineyard</option>
              <option value="row">Specific row</option>
            </select>
          </Field>

          {values.scopeType === "row" ? (
            <Field label="Row" htmlFor="activity-row" error={fieldErrors.rowId}>
              <select
                id="activity-row"
                className="h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                value={values.rowId}
                disabled={!isEditing && Boolean(presetRowId)}
                onChange={(event) => setField("rowId", event.target.value)}
              >
                <option value="">Select a row</option>
                {rows.map((row) => (
                  <option key={row.id} value={row.id}>
                    {rowLabel(row)}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          <Field label="Date" htmlFor="activity-date" error={fieldErrors.performedAt}>
            <Input
              id="activity-date"
              type="date"
              value={values.performedAt}
              onChange={(event) => setField("performedAt", event.target.value)}
            />
          </Field>

          {values.activityType === "watering" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Duration (min)" htmlFor="activity-duration">
                <Input
                  id="activity-duration"
                  inputMode="numeric"
                  value={values.durationMin}
                  onChange={(event) => setField("durationMin", event.target.value)}
                  placeholder="45"
                />
              </Field>
              <Field label="Method" htmlFor="activity-method">
                <select
                  id="activity-method"
                  className="h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                  value={values.method}
                  onChange={(event) =>
                    setField("method", event.target.value as WateringMethod)
                  }
                >
                  {WATERING_METHODS.map((method) => (
                    <option key={method} value={method}>
                      {method.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          ) : null}

          {!isEditing && activeMatch ? (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-3.5">
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={markTaskComplete}
                  disabled={saving}
                  onChange={(event) => setMarkTaskComplete(event.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <span className="min-w-0">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                    <CheckSquare className="size-4 shrink-0 text-primary" />
                    Also mark “{activeMatch.task.title}” complete
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    Due {formatShortMonthDay(activeMatch.dueDateIso)} (
                    {formatDayDiff(activeMatch.dayDiff)}). Any linked follow-up
                    tasks will adjust automatically.
                  </span>
                </span>
              </label>
              {matchingTasks.length > 1 && markTaskComplete ? (
                <div className="mt-2.5 pl-6.5">
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-muted">
                      Matching scheduled task
                    </span>
                    <select
                      aria-label="Choose matching task to complete"
                      className="h-10 w-full rounded-md border border-border bg-card px-2.5 text-sm"
                      value={activeMatch.task.id}
                      onChange={(event) => setSelectedTaskId(event.target.value)}
                    >
                      {matchingTasks.map((m) => (
                        <option key={m.task.id} value={m.task.id}>
                          {m.task.title} (Due {formatShortMonthDay(m.dueDateIso)})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}
            </div>
          ) : null}

          <Field
            label={
              values.activityType === "health_observation"
                ? "Field photo (recommended)"
                : "Field photo (optional)"
            }
            htmlFor="activity-photo"
          >
            <Input
              id="activity-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={saving}
              onChange={(event) =>
                setPhotoFile(event.target.files?.[0] ?? null)
              }
            />
            <p className="mt-1 text-xs text-muted">
              One PNG, JPEG, or WebP photo. It is resized on this device before
              upload.
            </p>
          </Field>

          <Field label="Notes" htmlFor="activity-notes">
            <Textarea
              id="activity-notes"
              value={values.notes}
              onChange={(event) => setField("notes", event.target.value)}
              placeholder="Optional"
            />
          </Field>

          {formError ? (
            <p className="text-sm text-health-red" role="alert">
              {formError}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={requestClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" className="w-full sm:w-auto" disabled={saving}>
              {saving ? "Saving…" : isEditing ? "Save changes" : "Log work"}
            </Button>
          </div>
        </form>
        </FormDialogBody>
      </FormDialogPanel>
    </FormDialogOverlay>
    <DiscardChangesDialog
      open={discardOpen}
      onKeepEditing={cancelDiscard}
      onDiscard={confirmDiscard}
    />
    </>
  );
}

function Field({
  label,
  htmlFor,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? (
        <p className="mt-1 text-sm text-health-red" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
