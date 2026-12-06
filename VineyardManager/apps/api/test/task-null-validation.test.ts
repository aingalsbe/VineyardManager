import assert from "node:assert/strict";
import test from "node:test";
import { createTaskSchema, updateTaskSchema } from "@vineyard/shared";

const SAMPLE_ROW_ID = "11111111-1111-4111-8111-111111111111";

const DEFAULT_FORM_VALUES = {
  rowId: "",
  type: "maintenance" as const,
  title: "AVERY SMOKE TEST Dec 2 2026",
  body: "",
  dueAt: "2026-12-02",
  status: "pending" as const,
  relatedActivityType: "",
};

test("A1: createTaskSchema accepts form defaults and outputs null rowId and relatedActivityType", () => {
  const parsed = createTaskSchema.parse(DEFAULT_FORM_VALUES);
  assert.equal(parsed.rowId, null);
  assert.equal(parsed.relatedActivityType, null);
  assert.equal(parsed.title, "AVERY SMOKE TEST Dec 2 2026");
  assert.equal(parsed.dueAt, "2026-12-02");
  assert.equal(parsed.type, "maintenance");
  assert.equal(parsed.status, "pending");
});

test("A2: createTaskSchema re-parses its own default output without failing", () => {
  const clientOutput = createTaskSchema.parse(DEFAULT_FORM_VALUES);
  const serverOutput = createTaskSchema.parse(clientOutput);
  assert.deepEqual(serverOutput, clientOutput);
  assert.equal(serverOutput.rowId, null);
  assert.equal(serverOutput.relatedActivityType, null);
});

test("A3: createTaskSchema accepts explicit null rowId and relatedActivityType", () => {
  const parsed = createTaskSchema.parse({
    ...DEFAULT_FORM_VALUES,
    rowId: null,
    relatedActivityType: null,
  });
  assert.equal(parsed.rowId, null);
  assert.equal(parsed.relatedActivityType, null);
});

test("A4: createTaskSchema preserves real row uuid and relatedActivityType across parse and re-parse", () => {
  const first = createTaskSchema.parse({
    ...DEFAULT_FORM_VALUES,
    rowId: SAMPLE_ROW_ID,
    relatedActivityType: "pruning",
  });
  assert.equal(first.rowId, SAMPLE_ROW_ID);
  assert.equal(first.relatedActivityType, "pruning");

  const second = createTaskSchema.parse(first);
  assert.deepEqual(second, first);
  assert.equal(second.rowId, SAMPLE_ROW_ID);
  assert.equal(second.relatedActivityType, "pruning");
});

test("B1: updateTaskSchema accepts client-parsed default payload with null rowId and relatedActivityType", () => {
  const clientOutput = createTaskSchema.parse(DEFAULT_FORM_VALUES);
  const parsed = updateTaskSchema.parse(clientOutput);
  assert.equal(parsed.rowId, null);
  assert.equal(parsed.relatedActivityType, null);

  const explicitNulls = updateTaskSchema.parse({
    rowId: null,
    relatedActivityType: null,
  });
  assert.equal(explicitNulls.rowId, null);
  assert.equal(explicitNulls.relatedActivityType, null);
});

test("B2: updateTaskSchema omits rowId and relatedActivityType when not sent in partial payload", () => {
  const parsed = updateTaskSchema.parse({ title: "t" });
  assert.deepEqual(parsed, { title: "t" });
  assert.deepEqual(Object.keys(parsed), ["title"]);
  assert.equal("rowId" in parsed, false);
  assert.equal("relatedActivityType" in parsed, false);
});

test("B3: updateTaskSchema preserves real row uuid and relatedActivityType across parse and re-parse", () => {
  const first = updateTaskSchema.parse({
    rowId: SAMPLE_ROW_ID,
    relatedActivityType: "pruning",
  });
  assert.equal(first.rowId, SAMPLE_ROW_ID);
  assert.equal(first.relatedActivityType, "pruning");

  const second = updateTaskSchema.parse(first);
  assert.deepEqual(second, first);
  assert.equal(second.rowId, SAMPLE_ROW_ID);
  assert.equal(second.relatedActivityType, "pruning");
});

test("C1: non-uuid rowId is rejected by createTaskSchema and updateTaskSchema", () => {
  const createResult = createTaskSchema.safeParse({
    ...DEFAULT_FORM_VALUES,
    rowId: "nope",
  });
  assert.equal(createResult.success, false);

  const updateResult = updateTaskSchema.safeParse({ rowId: "nope" });
  assert.equal(updateResult.success, false);
});

test("C2: invalid relatedActivityType is rejected by createTaskSchema and updateTaskSchema", () => {
  const createResult = createTaskSchema.safeParse({
    ...DEFAULT_FORM_VALUES,
    relatedActivityType: "not_an_activity",
  });
  assert.equal(createResult.success, false);

  const updateResult = updateTaskSchema.safeParse({
    relatedActivityType: "not_an_activity",
  });
  assert.equal(updateResult.success, false);
});
