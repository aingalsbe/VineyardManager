import { ACTIVITY_TYPE_LABELS, type Activity } from "@vineyard/shared";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { RemovedFooter } from "@/components/ListChrome";
import { Button } from "@/components/ui/button";
import {
  activityPhotoUrl,
  ApiError,
  deleteActivityPhoto,
} from "@/lib/api";
import {
  rowFullLabel,
  rowLabel,
  type RowVarietyLookup,
} from "@/lib/rowLabel";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function weatherRainBadge(activity: Activity): string | null {
  if (activity.source !== "weather") return null;
  const details = activity.details;
  const rain =
    details && typeof details === "object"
      ? (details as { rainInches?: unknown }).rainInches
      : undefined;
  if (typeof rain === "number" && Number.isFinite(rain)) {
    const rounded = Math.round(rain * 100) / 100;
    return `Auto: rain ${rounded} in`;
  }
  return "Auto: rain";
}

function notesExcerpt(details: Activity["details"]): string | null {
  if (!details || typeof details !== "object") return null;
  const notes = (details as { notes?: unknown }).notes;
  if (typeof notes !== "string" || !notes.trim()) return null;
  return notes.length > 140 ? `${notes.slice(0, 137)}…` : notes;
}

export function ActivityCard({
  activity,
  varietyLookup,
  onEdit,
  onDelete,
  onRestore,
  onPhotoChanged,
}: {
  activity: Activity;
  varietyLookup?: RowVarietyLookup;
  onEdit?: (activity: Activity) => void;
  onDelete?: (activity: Activity) => void;
  onRestore?: (activity: Activity) => void;
  onPhotoChanged?: () => Promise<void> | void;
}) {
  const scopeLabel =
    activity.scopeType === "row" && activity.row
      ? rowLabel(activity.row, varietyLookup)
      : "Whole vineyard";
  const notes = notesExcerpt(activity.details);
  const rainBadge = weatherRainBadge(activity);
  const isClosedSeason = activity.seasonStatus === "closed";
  const isDeleted = Boolean(activity.deletedAt);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoUrl = activity.hasPhoto
    ? activityPhotoUrl(activity.vineyardId, activity.id, activity.updatedAt)
    : null;
  const canChangePhoto = Boolean(onEdit) && !isDeleted && !isClosedSeason;

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightboxOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxOpen]);

  async function removePhoto() {
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      await deleteActivityPhoto(activity.vineyardId, activity.id);
      setLightboxOpen(false);
      await onPhotoChanged?.();
    } catch (error) {
      setPhotoError(
        error instanceof ApiError ? error.message : "Could not remove the photo.",
      );
    } finally {
      setPhotoBusy(false);
    }
  }

  return (
    <article className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p
            className="text-sm font-medium text-primary"
            title={
              activity.scopeType === "row" && activity.row
                ? rowFullLabel(activity.row, varietyLookup)
                : undefined
            }
          >
            {scopeLabel}
          </p>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight">
            {ACTIVITY_TYPE_LABELS[activity.activityType]}
          </h2>
          {notes ? <p className="mt-1 text-muted">{notes}</p> : null}
          {activity.performedByDisplayName ? (
            <p className="mt-1 text-sm text-muted">
              Logged by {activity.performedByDisplayName}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isClosedSeason ? <Badge variant="muted">Closed season</Badge> : null}
          {rainBadge ? <Badge variant="default">{rainBadge}</Badge> : null}
          <Badge variant="muted">{formatDate(activity.performedAt)}</Badge>
          {activity.activityType === "harvest" ? (
            <Badge variant="yellow">Note only</Badge>
          ) : null}
          {isDeleted ? null : !isClosedSeason ? (
            <>
              {onEdit ? (
                <Button
                  type="button"
                  variant="outline"
                  size="smTouch"
                  onClick={() => onEdit(activity)}
                >
                  Edit
                </Button>
              ) : null}
              {onDelete ? (
                <Button
                  type="button"
                  variant="outline"
                  size="smTouch"
                  onClick={() => onDelete(activity)}
                >
                  Delete
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
      {photoUrl ? (
        <div className="mt-4">
          <button
            type="button"
            className="block overflow-hidden rounded-lg border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            onClick={() => setLightboxOpen(true)}
            aria-label="View field photo full size"
          >
            <img
              src={photoUrl}
              alt="Field photo"
              className={
                activity.activityType === "health_observation"
                  ? "max-h-64 w-full object-cover"
                  : "h-28 w-40 object-cover"
              }
            />
          </button>
          {canChangePhoto ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="smTouch"
                onClick={() => onEdit?.(activity)}
              >
                Replace photo
              </Button>
              <Button
                type="button"
                variant="outline"
                size="smTouch"
                disabled={photoBusy}
                onClick={() => void removePhoto()}
              >
                {photoBusy ? "Removing…" : "Delete photo"}
              </Button>
            </div>
          ) : null}
          {photoError ? (
            <p className="mt-2 text-sm font-medium text-health-red" role="alert">
              {photoError}
            </p>
          ) : null}
        </div>
      ) : null}
      {lightboxOpen && photoUrl ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Field photo"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative max-h-[90dvh] max-w-full"
            onClick={(event) => event.stopPropagation()}
          >
            <Button
              type="button"
              variant="outline"
              size="smTouch"
              className="absolute right-2 top-2"
              onClick={() => setLightboxOpen(false)}
            >
              Close
            </Button>
            <img
              src={photoUrl}
              alt="Field photo full size"
              className="max-h-[90dvh] max-w-full rounded-lg object-contain"
            />
          </div>
        </div>
      ) : null}
      {isDeleted ? (
        <RemovedFooter
          deletedAt={activity.deletedAt}
          onRestore={onRestore ? () => onRestore(activity) : undefined}
          lockedReason={isClosedSeason ? "Closed season, so it can't be restored." : undefined}
        />
      ) : null}
    </article>
  );
}
