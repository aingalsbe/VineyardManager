import assert from "node:assert/strict";
import test from "node:test";
import { formSnapshotsDiffer } from "../src/hooks/useUnsavedDialogClose.ts";

test("formSnapshotsDiffer is false for identical form values", () => {
  const values = { code: "NS1", notes: "" };
  assert.equal(formSnapshotsDiffer(values, { ...values }), false);
});

test("formSnapshotsDiffer is true when any field changes", () => {
  assert.equal(
    formSnapshotsDiffer({ code: "NS1", notes: "" }, { code: "NS1", notes: "x" }),
    true,
  );
});
