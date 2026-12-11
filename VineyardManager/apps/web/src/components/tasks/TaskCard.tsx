import {
  CALENDAR_STAGE_LABELS,
  TASK_TYPE_LABELS,
  type ScheduledTask,
  type TaskStatus,
} from "@vineyard/shared";
import { CalendarClock, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { RemovedFooter } from "@/components/ListChrome";
import { Button } from "@/components/ui/button";
import { TaskStatusBadge } from "@/components/tasks/TaskStatusBadge";
import {
  rowFullLabel,
  rowLabel,
  type RowVarietyLookup,
} from "@/lib/rowLabel";

function formatDue(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function TaskCard({
  task,
  onEdit,
  onStatusChange,
  onDelete,
  onRestore,
  varietyLookup,
}: {
  task: ScheduledTask;
  onEdit?: (task: ScheduledTask) => void;
  onStatusChange?: (task: ScheduledTask, status: TaskStatus) => void;
  /** Caller confirms before deleting. Omit for viewers. */
  onDelete?: (task: ScheduledTask) => void;
  onRestore?: (task: ScheduledTask) => void;
  varietyLookup?: RowVarietyLookup;
}) {
  const rowText = task.row ? rowLabel(task.row, varietyLookup) : "Whole vineyard";
  const rowTitle = task.row
    ? rowFullLabel(task.row, varietyLookup)
    : undefined;
  const isClosedSeason = task.seasonStatus === "closed";
  const isDeleted = Boolean(task.deletedAt);
  const dateLocked = Boolean(task.scheduleMeta?.dateLocked);
  const adjustedReason = task.scheduleMeta?.lastAdjustedReason ?? null;

  return (
    <article className="min-w-0 rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p
            className="text-sm font-medium [overflow-wrap:anywhere] text-primary"
            title={rowTitle}
          >
            {rowText}
            {task.stage ? (
              <span className="font-normal text-muted">
                {" "}
                · {CALENDAR_STAGE_LABELS[task.stage]}
              </span>
            ) : null}
          </p>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">
            {task.title}
          </h2>
          {task.body ? (
            <p className="mt-1 [overflow-wrap:anywhere] text-muted">{task.body}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {task.variety ? <Badge variant="muted">{task.variety}</Badge> : null}
          {isClosedSeason ? <Badge variant="muted">Closed season</Badge> : null}
          <Badge variant="muted">{TASK_TYPE_LABELS[task.type]}</Badge>
          <TaskStatusBadge status={task.status} />
        </div>
      </div>

      {adjustedReason ? (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs font-medium text-foreground">
          <CalendarClock className="mt-0.5 size-3.5 shrink-0 text-primary" />
          <span className="[overflow-wrap:anywhere]">{adjustedReason}</span>
        </div>
      ) : null}

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            <span className="text-muted">Due </span>
            <span className="font-medium">{formatDue(task.dueAt)}</span>
          </span>
          {dateLocked ? (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-xs font-medium text-muted"
              title="Date manually pinned — automatic schedule shifts will not move this task."
            >
              <Lock className="size-3" />
              Pinned date
            </span>
          ) : null}
        </div>
        {isDeleted ? null : !isClosedSeason && (onEdit || onStatusChange || onDelete) ? (
          <div className="flex flex-wrap gap-2">
            {onStatusChange && task.status !== "acknowledged" ? (
              <Button
                type="button"
                size="smTouch"
                onClick={() => onStatusChange(task, "acknowledged")}
              >
                Mark complete
              </Button>
            ) : null}
            {onStatusChange && task.status === "pending" ? (
              <Button
                type="button"
                variant="outline"
                size="smTouch"
                onClick={() => onStatusChange(task, "sent")}
              >
                Start
              </Button>
            ) : null}
            {onEdit ? (
              <Button
                type="button"
                variant="outline"
                size="smTouch"
                onClick={() => onEdit(task)}
              >
                Edit
              </Button>
            ) : null}
            {onDelete ? (
              <Button
                type="button"
                variant="outline"
                size="smTouch"
                onClick={() => onDelete(task)}
              >
                Delete
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {isDeleted ? (
        <RemovedFooter
          deletedAt={task.deletedAt}
          onRestore={onRestore ? () => onRestore(task) : undefined}
          lockedReason={
            isClosedSeason
              ? "Closed season, so it can't be restored."
              : undefined
          }
        />
      ) : null}
    </article>
  );
}
