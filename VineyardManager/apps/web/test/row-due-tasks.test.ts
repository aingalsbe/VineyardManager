import assert from "node:assert/strict";
import { test } from "node:test";
import { dueTasksForRow } from "../src/lib/dueTasksForRow.ts";
import type { Row, ScheduledTask } from "@vineyard/shared";

const row = {
  id: "row-1",
  variety: "Norton",
} as Row;

function task(partial: Partial<ScheduledTask> & Pick<ScheduledTask, "id" | "title">): ScheduledTask {
  return {
    vineyardId: "v",
    rowId: null,
    type: "maintenance",
    body: "",
    dueAt: "2026-06-01T12:00:00.000Z",
    status: "pending",
    relatedActivityType: null,
    createdAt: "",
    updatedAt: "",
    ...partial,
  } as ScheduledTask;
}

test("dueTasksForRow includes the row's open tasks and matching vineyard-wide variety tasks", () => {
  const tasks = [
    task({ id: "a", title: "Row prune", rowId: "row-1" }),
    task({ id: "b", title: "Other row", rowId: "row-2" }),
    task({ id: "c", title: "Norton brix", variety: "Norton" }),
    task({ id: "d", title: "Vineyard spray" }),
    task({ id: "e", title: "Chardonel brix", variety: "Chardonel" }),
    task({ id: "f", title: "Done", rowId: "row-1", status: "acknowledged" }),
  ];
  assert.deepEqual(
    dueTasksForRow(tasks, row).map((item) => item.id),
    ["a", "c", "d"],
  );
});
