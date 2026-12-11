import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  type ScheduledTask,
  type TaskAdjustment,
  type TaskStatus,
} from "@vineyard/shared";
import { EmptyState } from "@/components/EmptyState";
import {
  ActionNotice,
  ClosedSeasonNotice,
  DeleteItemDescription,
  RecentlyRemovedSubtitle,
  RecentlyRemovedToggle,
  type ListNotice,
} from "@/components/ListChrome";
import { PageHeader } from "@/components/PageHeader";
import { SeasonPaceBanner } from "@/components/tasks/SeasonPaceBanner";
import { TaskCard } from "@/components/tasks/TaskCard";
import { TaskFormDialog } from "@/components/tasks/TaskFormDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useRoleAccess } from "@/hooks/useRoleAccess";
import { useVineyardSeasons } from "@/hooks/useVineyardSeasons";
import { useVineyardTasks } from "@/hooks/useVineyardTasks";
import {
  ApiError,
  deleteTask,
  restoreTask,
  undoScheduleAdjustments,
  updateTaskWithAdjustments,
} from "@/lib/api";
import { formatShortDate } from "@/lib/format";
import { buildVarietyLookup, rowLabel } from "@/lib/rowLabel";
import {
  closedSeasonNotice,
  deleteDialogTitle,
  deletedNotice,
  resolveSeasonFilter,
  seasonEmptyState,
} from "@/lib/seasonCopy";

export function TasksPage() {
  const { canOperate, canSetup } = useRoleAccess();
  const seasons = useVineyardSeasons();
  const [seasonFilter, setSeasonFilter] = useState("current");
  const [showRemoved, setShowRemoved] = useState(false);
  const { state, reload } = useVineyardTasks({
    deleted: showRemoved ? "only" : undefined,
    seasonId: showRemoved ? undefined : seasonFilter,
  });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduledTask | null>(null);
  const [rowFilter, setRowFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ListNotice | null>(null);
  const [paceRefreshKey, setPaceRefreshKey] = useState(0);
  const selectedSeason = resolveSeasonFilter(seasons, seasonFilter);

  const openCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  const openEdit = (task: ScheduledTask) => {
    setEditing(task);
    setDialogOpen(true);
  };

  const vineyardReady = state.status === "ready";

  const visibleTasks = useMemo(() => {
    if (state.status !== "ready") return [];
    return state.tasks.filter((task) => {
      if (rowFilter === "__none__" && task.rowId) return false;
      if (rowFilter && rowFilter !== "__none__" && task.rowId !== rowFilter) {
        return false;
      }
      if (statusFilter && task.status !== statusFilter) return false;
      return true;
    });
  }, [state, rowFilter, statusFilter]);

  const showAdjustmentsNotice = (
    vineyardId: string,
    prefix: string,
    adjustedTasks: TaskAdjustment[],
  ) => {
    if (adjustedTasks.length === 0) return;
    const summary = adjustedTasks
      .slice(0, 3)
      .map((a) => `${a.title} (${a.deltaDays > 0 ? `+${a.deltaDays}d` : `${a.deltaDays}d`})`)
      .join(", ");
    const extra =
      adjustedTasks.length > 3 ? ` +${adjustedTasks.length - 3} more` : "";
    setNotice({
      tone: "ok",
      text: `${prefix} Adjusted ${adjustedTasks.length} follow-up ${adjustedTasks.length === 1 ? "task" : "tasks"}: ${summary}${extra}.`,
      undo: async () => {
        try {
          await undoScheduleAdjustments(
            vineyardId,
            adjustedTasks.map((a) => ({
              taskId: a.taskId,
              previousDueAt: a.previousDueAt,
            })),
          );
          setNotice({ tone: "ok", text: "Schedule shifts undone." });
          setPaceRefreshKey((k) => k + 1);
          await reload({ silent: true });
        } catch (error) {
          setNotice({
            tone: "error",
            text:
              error instanceof ApiError
                ? error.message
                : "Could not undo schedule shifts.",
          });
        }
      },
    });
  };

  const handleStatusChange = async (
    task: ScheduledTask,
    status: TaskStatus,
  ) => {
    if (state.status !== "ready") return;
    const vineyardId = state.vineyard.id;
    setActionError(null);
    setNotice(null);
    try {
      const result = await updateTaskWithAdjustments(vineyardId, task.id, {
        status,
      });
      if (result.adjustedTasks.length > 0) {
        showAdjustmentsNotice(
          vineyardId,
          `Completed “${task.title}”.`,
          result.adjustedTasks,
        );
      }
      setPaceRefreshKey((k) => k + 1);
      await reload({ silent: true });
    } catch (error) {
      setActionError(
        error instanceof ApiError
          ? error.message
          : "Could not update the task status.",
      );
    }
  };

  const handleRestore = async (task: ScheduledTask) => {
    if (state.status !== "ready") return;
    setActionError(null);
    setNotice(null);
    try {
      await restoreTask(state.vineyard.id, task.id);
      setNotice({ tone: "ok", text: "Task restored." });
      await reload({ silent: true });
    } catch (error) {
      setActionError(
        error instanceof ApiError
          ? error.message
          : "Could not restore the task.",
      );
    }
  };

  const [deleting, setDeleting] = useState<ScheduledTask | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Set on a successful delete so focus lands on the h1, not the removed card.
  const deleteFocusRef = useRef<HTMLElement | null>(null);

  const openDelete = (task: ScheduledTask) => {
    setActionError(null);
    setNotice(null);
    setDeleteError(null);
    deleteFocusRef.current = null;
    setDeleting(task);
  };

  const confirmDelete = async () => {
    if (state.status !== "ready" || !deleting) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const vineyardId = state.vineyard.id;
      const removedId = deleting.id;
      await deleteTask(vineyardId, removedId);
      setDeleteBusy(false);
      deleteFocusRef.current = headingRef.current;
      setDeleting(null);
      setNotice({
        tone: "ok",
        text: deletedNotice("task"),
        undo: async () => {
          try {
            await restoreTask(vineyardId, removedId);
            setNotice({ tone: "ok", text: "Task restored." });
            await reload({ silent: true });
          } catch (error) {
            setNotice({
              tone: "error",
              text: error instanceof ApiError ? error.message : "Could not restore the task.",
            });
          }
        },
      });
      await reload({ silent: true });
    } catch (error) {
      setDeleteBusy(false);
      setDeleteError(
        error instanceof ApiError ? error.message : "Could not delete the task.",
      );
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        headingRef={headingRef}
        title="Tasks"
        description={
          vineyardReady
            ? `${state.vineyard.name} — scheduled work, linked to a row or the whole vineyard.`
            : "Upcoming work and notifications. Link each task to a row when it applies to one place."
        }
        actions={
          vineyardReady && canOperate ? (
            <div className="flex flex-wrap gap-2">
              <RecentlyRemovedToggle
                showingRemoved={showRemoved}
                listName="tasks"
                onToggle={() => {
                  setActionError(null);
                  setNotice(null);
                  setShowRemoved((v) => !v);
                }}
              />
              {!showRemoved ? (
                <Button type="button" onClick={openCreate}>
                  New task
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />

      {state.status === "loading" ? (
        <div className="space-y-3" aria-busy="true">
          <Card className="min-h-28 animate-pulse bg-card/70" />
          <Card className="min-h-28 animate-pulse bg-card/70" />
          <p className="sr-only">Loading tasks</p>
        </div>
      ) : null}

      {state.status === "error" ? (
        <EmptyState
          title="Could not load tasks"
          action={
            <Button type="button" onClick={() => void reload()}>
              Try again
            </Button>
          }
        >
          {state.message} Confirm the API is running on http://localhost:3001.
        </EmptyState>
      ) : null}

      {state.status === "empty-vineyard" ? (
        <EmptyState
          title="No vineyard yet"
          action={
            canSetup ? (
              <Button asChild variant="outline">
                <Link to="/setup">Go to setup</Link>
              </Button>
            ) : undefined
          }
        >
          {canSetup
            ? "Create a vineyard and rows first, then add tasks."
            : "Ask a power user to set up the vineyard."}
        </EmptyState>
      ) : null}

      {vineyardReady ? (
        <>
          {!showRemoved && seasonFilter === "current" ? (
            <SeasonPaceBanner
              vineyardId={state.vineyard.id}
              timeZone={state.vineyard.timezone}
              varieties={[
                ...new Set([
                  ...state.vineyard.varietyCatalog,
                  ...state.rows.map((r) => r.variety).filter(Boolean),
                ]),
              ].sort((a, b) => a.localeCompare(b))}
              canOperate={canOperate}
              refreshKey={paceRefreshKey}
              onShiftsApplied={async (adjustments) => {
                if (adjustments.length > 0) {
                  showAdjustmentsNotice(
                    state.vineyard.id,
                    "Applied weather & pace shifts.",
                    adjustments,
                  );
                }
                await reload({ silent: true });
              }}
              onAdvisoryTaskCreated={async (title) => {
                setNotice({
                  tone: "ok",
                  text: `Added weather task “${title}”.`,
                });
                await reload({ silent: true });
              }}
              onMilestoneRecorded={async (result) => {
                const label = `${result.milestone.variety ? `${result.milestone.variety} ` : ""}${result.milestone.milestone.replace("_", " ")}`;
                if (result.adjustments.length > 0) {
                  showAdjustmentsNotice(
                    state.vineyard.id,
                    `Recorded observed ${label}.`,
                    result.adjustments,
                  );
                } else {
                  setNotice({
                    tone: "ok",
                    text: `Recorded observed ${label} (${formatShortDate(result.milestone.observedDate)}).`,
                  });
                }
                await reload({ silent: true });
              }}
            />
          ) : null}

          <div className="mb-5 grid gap-3 sm:grid-cols-3">
            {!showRemoved ? (
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Season</span>
                <select
                  className="h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                  value={seasonFilter}
                  onChange={(event) => setSeasonFilter(event.target.value)}
                >
                  <option value="current">Current season</option>
                  <option value="all">All seasons</option>
                  {seasons.map((season) => (
                    <option key={season.id} value={season.id}>
                      {season.year} ({season.status})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Row</span>
              <select
                className="h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                value={rowFilter}
                onChange={(event) => setRowFilter(event.target.value)}
              >
                <option value="">All rows</option>
                <option value="__none__">Whole vineyard only</option>
                {state.rows.map((row) => (
                  <option key={row.id} value={row.id}>
                    {rowLabel(row)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Status</span>
              <select
                className="h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="">All statuses</option>
                {TASK_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {TASK_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {actionError ? (
            <p className="mb-4 text-sm text-health-red" role="alert">
              {actionError}
            </p>
          ) : null}

          {showRemoved ? <RecentlyRemovedSubtitle /> : null}

          <ActionNotice notice={notice} onDismiss={() => setNotice(null)} />

          {!showRemoved && selectedSeason ? (
            <ClosedSeasonNotice text={closedSeasonNotice(selectedSeason)} />
          ) : null}

          {state.tasks.length === 0 ? (
            showRemoved ? (
              <EmptyState title="No recently removed tasks">
                Deleted tasks appear here and can be restored.
              </EmptyState>
            ) : (
              (() => {
                const empty = seasonEmptyState("tasks", seasonFilter, selectedSeason);
                return (
                  <EmptyState
                    title={empty.title}
                    action={
                      empty.showAllSeasons || canOperate ? (
                        <div className="flex flex-wrap gap-2">
                          {empty.showAllSeasons ? (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setSeasonFilter("all")}
                            >
                              Show all seasons
                            </Button>
                          ) : null}
                          {canOperate && selectedSeason?.status !== "closed" ? (
                            <Button type="button" onClick={openCreate}>
                              New task
                            </Button>
                          ) : null}
                        </div>
                      ) : undefined
                    }
                  >
                    {empty.showAllSeasons
                      ? "Tasks from other seasons are under All seasons."
                      : "Add pruning, watering, harvest, or weather work for a row."}
                  </EmptyState>
                );
              })()
            )
          ) : visibleTasks.length === 0 ? (
            <EmptyState title="No tasks match these filters">
              Clear the row or status filter to see the full list.
            </EmptyState>
          ) : (
            <ul className="space-y-3">
              {visibleTasks.map((task) => (
                <li key={task.id}>
                  <TaskCard
                    varietyLookup={buildVarietyLookup(state.rows)}
                    task={task}
                    onEdit={canOperate && !showRemoved ? openEdit : undefined}
                    onStatusChange={
                      canOperate && !showRemoved
                        ? (item, status) => void handleStatusChange(item, status)
                        : undefined
                    }
                    onDelete={
                      canOperate && !showRemoved ? openDelete : undefined
                    }
                    onRestore={
                      canOperate && showRemoved
                        ? (item) => void handleRestore(item)
                        : undefined
                    }
                  />
                </li>
              ))}
            </ul>
          )}

          <TaskFormDialog
            vineyardId={state.vineyard.id}
            rows={state.rows}
            task={editing}
            open={dialogOpen}
            onClose={() => setDialogOpen(false)}
            onSaved={async (meta) => {
              if (meta?.adjustedTasks && meta.adjustedTasks.length > 0) {
                showAdjustmentsNotice(
                  state.vineyard.id,
                  meta.taskTitle
                    ? `Updated “${meta.taskTitle}”.`
                    : "Task updated.",
                  meta.adjustedTasks,
                );
              }
              await reload({ silent: true });
            }}
          />

          <ConfirmDialog
            open={deleting !== null}
            onClose={() => {
              if (!deleteBusy) setDeleting(null);
            }}
            title={deleteDialogTitle("task")}
            returnFocusRef={deleteFocusRef}
            busy={deleteBusy}
            error={deleteError}
            description={
              deleting ? (
                <DeleteItemDescription
                  name={deleting.title}
                  detail={`Due ${formatShortDate(deleting.dueAt)}${
                    deleting.row
                      ? ` · ${rowLabel(deleting.row, buildVarietyLookup(state.rows))}`
                      : ""
                  }`}
                />
              ) : null
            }
            actions={
              <Button
                type="button"
                variant="destructive"
                className="w-full sm:w-auto"
                disabled={deleteBusy}
                onClick={() => void confirmDelete()}
              >
                {deleteBusy ? "Deleting…" : "Delete task"}
              </Button>
            }
          />
        </>
      ) : null}
    </div>
  );
}
