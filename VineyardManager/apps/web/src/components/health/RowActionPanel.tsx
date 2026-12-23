import { Link } from "react-router-dom";
import {
  type ActivityType,
  type Row,
  type RowHealth,
  type ScheduledTask,
} from "@vineyard/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DORMANT_SWATCH, healthSwatch, isDormantHealth } from "@/lib/health";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useModalFocus } from "@/hooks/useModalFocus";
import { dueTasksForRow } from "@/lib/dueTasksForRow";
import { rowLabel, rowSecondaryLabel } from "@/lib/rowLabel";

function isOpenTask(task: ScheduledTask): boolean {
  return task.status !== "acknowledged" && task.status !== "dismissed";
}

function titleFromTaskReason(message: string): string | null {
  const overdue = /^Overdue:\s*(.+)$/.exec(message);
  if (overdue?.[1]) return overdue[1];
  const soon = /^Due soon:\s*(.+)$/.exec(message);
  return soon?.[1] ?? null;
}

export function RowActionPanel({
  row,
  health,
  tasks,
  busy = false,
  canWrite = true,
  suspendEscape = false,
  error,
  onClose,
  onCompleteTask,
  onLogWork,
  onLogHarvest,
  onRecordMilestone,
}: {
  row: Row;
  health: RowHealth | null;
  tasks: ScheduledTask[];
  busy?: boolean;
  canWrite?: boolean;
  suspendEscape?: boolean;
  error?: string | null;
  onClose: () => void;
  onCompleteTask: (taskId: string) => void;
  onLogWork: (type?: ActivityType) => void;
  onLogHarvest: () => void;
  onRecordMilestone: () => void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [pickedTaskId, setPickedTaskId] = useState("");
  const [showDueTasks, setShowDueTasks] = useState(false);

  const openRowTasks = useMemo(
    () => tasks.filter((task) => task.rowId === row.id && isOpenTask(task)),
    [tasks, row.id],
  );
  const dueTasks = useMemo(() => dueTasksForRow(tasks, row), [tasks, row]);

  const reasons = health?.reasons ?? [];
  const dormant = isDormantHealth(health);
  const hasWateringReason = reasons.some(
    (reason) =>
      reason.code === "no_watering" ||
      reason.message.toLowerCase().includes("watering"),
  );
  const hasPestReason = reasons.some(
    (reason) =>
      reason.code === "no_pest_weed" ||
      reason.message.toLowerCase().includes("pest"),
  );
  const hasWeedReason = reasons.some(
    (reason) =>
      reason.code === "no_pest_weed" ||
      reason.message.toLowerCase().includes("weed"),
  );

  const matchedTasks = reasons.flatMap((reason) => {
    const title = titleFromTaskReason(reason.message);
    if (!title) return [];
    const task = openRowTasks.find((item) => item.title === title);
    return task ? [{ reason, task }] : [];
  });
  const unmatchedTaskReasons = reasons.filter((reason) => {
    const title = titleFromTaskReason(reason.message);
    if (!title) return false;
    return !openRowTasks.some((item) => item.title === title);
  });

  const noHealthActions =
    !hasWateringReason &&
    !hasPestReason &&
    !hasWeedReason &&
    matchedTasks.length === 0 &&
    unmatchedTaskReasons.length === 0;

  useModalFocus(panelRef, true, {
    onEscape: onClose,
    busy: busy || suspendEscape,
  });

  useEffect(() => {
    if (
      unmatchedTaskReasons.length > 0 &&
      openRowTasks[0] &&
      !pickedTaskId
    ) {
      setPickedTaskId(openRowTasks[0].id);
    }
  }, [unmatchedTaskReasons.length, openRowTasks, pickedTaskId]);

  useEffect(() => {
    if (dueTasks[0] && !pickedTaskId) setPickedTaskId(dueTasks[0].id);
  }, [dueTasks, pickedTaskId]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-foreground/40 sm:items-start sm:overflow-y-auto sm:px-4 sm:py-8"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[min(92dvh,44rem)] w-full overflow-y-auto rounded-t-2xl border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-lg sm:max-w-lg sm:rounded-xl sm:p-6 sm:pb-6"
      >
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-border sm:hidden" aria-hidden />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="text-2xl font-semibold tracking-tight">
              {rowLabel(row)}
            </h2>
            <p className="text-sm text-muted">
              {[row.name && row.name !== row.code ? row.name : null, row.variety]
                .filter(Boolean)
                .join(" · ") || rowSecondaryLabel(row)}
            </p>
          </div>
          {health ? (
            dormant ? (
              <Badge variant="muted">Dormant</Badge>
            ) : (
              <Badge variant={health.color}>
                {health.color} {health.score}
              </Badge>
            )
          ) : null}
        </div>

        {health ? (
          <div className="mt-3 flex items-center gap-2 text-muted">
            <span
              className={`size-3 rounded-full ${dormant ? DORMANT_SWATCH : healthSwatch[health.color]}`}
              aria-hidden
            />
            <span className="capitalize">
              {dormant ? "Dormant" : `${health.color} · ${health.score}`}
            </span>
          </div>
        ) : null}

        {canWrite ? (
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button type="button" disabled={busy} onClick={() => onLogWork()}>
              Log Work
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onLogHarvest}
            >
              Log Harvest
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setShowDueTasks((value) => !value)}
            >
              Complete Due Task
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onRecordMilestone}
            >
              Record Milestone
            </Button>
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted">
            Your role can view this row. Managers and power users can log work.
          </p>
        )}

        {canWrite && showDueTasks ? (
          <div className="mt-3 rounded-md border border-border p-3">
            {dueTasks.length === 0 ? (
              <p className="text-sm text-muted">
                No open tasks for this row or its variety.
              </p>
            ) : (
              <>
                <label className="text-sm font-medium" htmlFor="row-due-task">
                  Open tasks for this row
                </label>
                <select
                  id="row-due-task"
                  className="mt-2 h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                  value={pickedTaskId}
                  onChange={(event) => setPickedTaskId(event.target.value)}
                  disabled={busy}
                >
                  {dueTasks.map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.title}
                      {task.rowId ? "" : " · vineyard-wide"}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  className="mt-2 w-full"
                  disabled={busy || !pickedTaskId}
                  onClick={() => onCompleteTask(pickedTaskId)}
                >
                  Complete selected task
                </Button>
              </>
            )}
          </div>
        ) : null}

        {dormant ? (
          <p className="mt-4 text-muted">
            Health scoring is paused until the next season starts.
          </p>
        ) : reasons.length > 0 ? (
          <ul className="mt-4 space-y-1 text-muted">
            {reasons.map((reason) => (
              <li key={`${reason.code}-${reason.message}`}>{reason.message}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-muted">
            No action needed from health rules.
          </p>
        )}

        {noHealthActions && reasons.length > 0 ? (
          <p className="mt-2 text-sm text-muted">
            No action needed from health rules beyond logging other work.
          </p>
        ) : null}

        {error ? (
          <p className="mt-3 text-sm font-medium text-health-red" role="alert">
            {error}
          </p>
        ) : null}

        <div className="mt-6 flex flex-col gap-2">
          {canWrite ? (
            <>
          {matchedTasks.map(({ task }) => (
            <Button
              key={task.id}
              type="button"
              disabled={busy}
              className="h-auto min-h-11 whitespace-normal py-2 text-left"
              onClick={() => onCompleteTask(task.id)}
            >
              Complete task: {task.title}
            </Button>
          ))}

          {unmatchedTaskReasons.length > 0 && openRowTasks.length > 0 ? (
            <div className="rounded-md border border-border p-3">
              <p className="text-sm text-muted">
                Could not match that overdue title. Pick an open task for this
                row.
              </p>
              <select
                className="mt-2 h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                value={pickedTaskId}
                onChange={(event) => setPickedTaskId(event.target.value)}
                disabled={busy}
              >
                {openRowTasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                className="mt-2 w-full"
                disabled={busy || !pickedTaskId}
                onClick={() => onCompleteTask(pickedTaskId)}
              >
                Complete selected task
              </Button>
            </div>
          ) : null}

          {hasWateringReason ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => onLogWork("watering")}
            >
              Log watering
            </Button>
          ) : null}
          {hasPestReason ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => onLogWork("pest_prevention")}
            >
              Log pest prevention
            </Button>
          ) : null}
          {hasWeedReason ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => onLogWork("weed_prevention")}
            >
              Log weed prevention
            </Button>
          ) : null}

          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onLogWork()}
          >
            Log other work
          </Button>
            </>
          ) : null}
          <Button asChild variant="link" className="justify-start px-0">
            <Link to={`/rows?row=${encodeURIComponent(row.code)}`}>Open row</Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={onClose}
          >
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
