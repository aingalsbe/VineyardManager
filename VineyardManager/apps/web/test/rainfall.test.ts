import assert from "node:assert/strict";
import test from "node:test";
import { dayMetRainThreshold, RECENT_RAINFALL_DAYS } from "../src/lib/rainfall.ts";

test("recent rainfall window stays within 14–30 days", () => {
  assert.ok(RECENT_RAINFALL_DAYS >= 14 && RECENT_RAINFALL_DAYS <= 30);
});

test("dayMetRainThreshold marks days at or above the vineyard threshold", () => {
  assert.equal(dayMetRainThreshold(0.5, 0.5), true);
  assert.equal(dayMetRainThreshold(0.51, 0.5), true);
  assert.equal(dayMetRainThreshold(0.49, 0.5), false);
});
