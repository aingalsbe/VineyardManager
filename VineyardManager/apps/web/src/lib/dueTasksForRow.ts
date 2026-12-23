import type { Row, ScheduledTask } from "@vineyard/shared";

function isOpenTask(task: ScheduledTask): boolean {
  return task.status !== "acknowledged" && task.status !== "dismissed";
}

function varietyKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/** Open tasks for a row, plus vineyard-wide tasks that match the row variety. */
export function dueTasksForRow(tasks: ScheduledTask[], row: Row): ScheduledTask[] {
  const rowVariety = varietyKey(row.variety);
  return tasks.filter((task) => {
    if (!isOpenTask(task)) return false;
    if (task.rowId === row.id) return true;
    if (task.rowId) return false;
    const taskVariety = varietyKey(task.variety);
    return !taskVariety || taskVariety === rowVariety;
  });
}
