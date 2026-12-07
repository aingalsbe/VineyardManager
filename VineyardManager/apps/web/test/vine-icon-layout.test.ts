import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_INDIVIDUAL_VINE_ICONS,
  UNITS_PER_VINE,
  barLengthPx,
  layoutViewBox,
  vineIconPositions,
} from "../../../packages/shared/src/layout.ts";

test("barLengthPx is strictly proportional to vineCount across small and large rows", () => {
  for (const count of [1, 3, 5, 10, 23, 40]) {
    assert.equal(barLengthPx(count), count * UNITS_PER_VINE);
  }
  assert.equal(barLengthPx(23) / barLengthPx(10), 2.3);
  assert.equal(barLengthPx(5) / barLengthPx(10), 0.5);
  assert.equal(barLengthPx(2) / barLengthPx(10), 0.2);
});

test("vineIconPositions handles zero and negative counts", () => {
  assert.deepEqual(vineIconPositions(0, 90), {
    positions: [],
    renderedCount: 0,
    capped: false,
  });
  assert.deepEqual(vineIconPositions(-3, 90), {
    positions: [],
    renderedCount: 0,
    capped: false,
  });
});

test("vineIconPositions centers a single vine", () => {
  const single = vineIconPositions(1, barLengthPx(1));
  assert.deepEqual(single, {
    positions: [0],
    renderedCount: 1,
    capped: false,
  });
});

test("vineIconPositions preserves uniform vine-to-vine spacing across 3, 10, and 23 vine rows", () => {
  for (const count of [3, 10, 23]) {
    const length = barLengthPx(count);
    const half = length / 2;
    const layout = vineIconPositions(count, length);
    assert.equal(layout.renderedCount, count);
    assert.equal(layout.positions.length, count);
    assert.equal(layout.capped, false);

    // Strictly ascending, symmetrical around 0, inset inside [-half, half].
    assert.ok(layout.positions[0]! > -half);
    assert.ok(layout.positions[count - 1]! < half);
    assert.equal(
      Math.round((layout.positions[0]! + layout.positions[count - 1]!) * 100) / 100,
      0,
    );
    for (let i = 1; i < layout.positions.length; i += 1) {
      const step = Math.round((layout.positions[i]! - layout.positions[i - 1]!) * 100) / 100;
      assert.equal(step, UNITS_PER_VINE);
    }
  }
});

test("vineIconPositions caps icon count cleanly above MAX_INDIVIDUAL_VINE_ICONS while preserving proportional length", () => {
  const length = barLengthPx(65);
  assert.equal(length, 65 * UNITS_PER_VINE);
  const layout = vineIconPositions(65, length);
  assert.equal(layout.capped, true);
  assert.equal(layout.renderedCount, MAX_INDIVIDUAL_VINE_ICONS);
  assert.equal(layout.positions.length, MAX_INDIVIDUAL_VINE_ICONS);
});

test("layoutViewBox reserves enough span for short-row pill tags without clipping", () => {
  const vb = layoutViewBox([{ x: 100, y: 100, rotationDeg: 0 }], [barLengthPx(1)]);
  assert.ok(vb.width >= 160, `expected label-safe width, got ${vb.width}`);
});
