import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMilestoneId,
  computeMilestoneShiftPreview,
  observedMilestoneSchema,
  previewMilestoneSchema,
  recordMilestoneSchema,
  type ObservedMilestone,
  type PaceEvaluatableTask,
} from "@vineyard/shared";
import {
  buildSeasonSnapshot,
  unavailableSeasonWeather,
} from "../src/modules/seasons/season-snapshot.js";
import { buildSeasonSummaryFromSnapshot } from "../src/modules/seasons/season-summary.js";

const TZ = "America/Chicago";

function makeTask(
  overrides: Partial<PaceEvaluatableTask> & { id: string; title: string; dueAt: string },
): PaceEvaluatableTask {
  return {
    templateKey: null,
    status: "pending",
    relatedActivityType: null,
    stage: null,
    variety: null,
    scheduleMeta: null,
    ...overrides,
  };
}

test("Slice 4: buildMilestoneId builds stable vineyard and variety-scoped IDs", () => {
  assert.equal(buildMilestoneId("bud_break", null), "bud_break:vineyard");
  assert.equal(buildMilestoneId("bud_break", "Chardonel"), "bud_break:chardonel");
  assert.equal(
    buildMilestoneId("first_harvest", "Cabernet Franc"),
    "first_harvest:cabernet_franc",
  );
  assert.equal(buildMilestoneId("veraison", "  Norton  "), "veraison:norton");
});

test("Slice 4: variety-specific bud_break observation shifts ONLY that variety's unlocked downstream tasks", () => {
  const openTasks: PaceEvaluatableTask[] = [
    makeTask({
      id: "11111111-1111-4111-8111-111111111111",
      templateKey: "dormant_prune",
      title: "Dormant pruning",
      stage: "dormant",
      dueAt: "2026-03-01T18:00:00.000Z",
    }),
    makeTask({
      id: "22222222-2222-4222-8222-222222222222",
      templateKey: "shoot_thinning_chardonel",
      title: "Shoot thinning — Chardonel",
      stage: "bud_break",
      variety: "Chardonel",
      dueAt: "2026-05-05T17:00:00.000Z",
    }),
    makeTask({
      id: "33333333-3333-4333-8333-333333333333",
      templateKey: "brix_check_chardonel",
      title: "Brix check — Chardonel",
      stage: "veraison",
      variety: "Chardonel",
      dueAt: "2026-08-20T17:00:00.000Z",
    }),
    makeTask({
      id: "44444444-4444-4444-8444-444444444444",
      templateKey: "brix_check_norton",
      title: "Brix check — Norton",
      stage: "veraison",
      variety: "Norton",
      dueAt: "2026-09-05T17:00:00.000Z",
    }),
    makeTask({
      id: "55555555-5555-4555-8555-555555555555",
      templateKey: "strip_weed_pass_1",
      title: "Strip weed pass #1",
      stage: "bloom",
      variety: null,
      dueAt: "2026-06-05T17:00:00.000Z",
    }),
  ];

  // Chardonel observed 6 days early (Apr 9 vs baseline Apr 15)
  const preview = computeMilestoneShiftPreview({
    milestone: "bud_break",
    variety: "Chardonel",
    observedDateIso: "2026-04-09",
    baselineDateIso: "2026-04-15",
    openTasks,
    seasonYear: 2026,
    timeZone: TZ,
  });

  assert.equal(preview.deltaDays, -6);
  const shiftedIds = preview.suggestedShifts.map((s) => s.taskId);
  assert.deepEqual(shiftedIds, [
    "22222222-2222-4222-8222-222222222222",
    "33333333-3333-4333-8333-333333333333",
  ]);
  assert.ok(preview.suggestedShifts.every((s) => s.deltaDays === -6));
  assert.ok(
    preview.suggestedShifts.every((s) => s.variety === "Chardonel"),
    "must not touch Norton or vineyard-wide tasks",
  );
  assert.match(preview.suggestedShifts[0]!.reason, /Chardonel bud break observed Apr 9/i);
});

test("Slice 4: whole-vineyard observation skips varieties with their own observation and skips dateLocked tasks", () => {
  const existingMilestones: ObservedMilestone[] = [
    {
      id: "bud_break:chardonel",
      milestone: "bud_break",
      variety: "Chardonel",
      observedDate: "2026-04-08",
      notes: null,
      source: "manual",
      recordedBy: "user-1",
      recordedAt: "2026-04-08T15:00:00.000Z",
    },
  ];

  const openTasks: PaceEvaluatableTask[] = [
    makeTask({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      templateKey: "frost_watch_early_bud",
      title: "Frost watch — early bud",
      stage: "bud_break",
      variety: null,
      dueAt: "2026-04-20T17:00:00.000Z",
    }),
    makeTask({
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      templateKey: "spring_feed",
      title: "Spring feed",
      stage: "bud_break",
      variety: null,
      dueAt: "2026-05-01T17:00:00.000Z",
    }),
    makeTask({
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      templateKey: "brix_check_chardonel",
      title: "Brix check — Chardonel",
      stage: "veraison",
      variety: "Chardonel",
      dueAt: "2026-08-20T17:00:00.000Z",
    }),
    makeTask({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      templateKey: "brix_check_norton",
      title: "Brix check — Norton",
      stage: "veraison",
      variety: "Norton",
      dueAt: "2026-09-05T17:00:00.000Z",
    }),
    makeTask({
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      templateKey: "strip_weed_pass_1",
      title: "Strip weed pass #1 (pinned)",
      stage: "bloom",
      variety: null,
      dueAt: "2026-06-01T17:00:00.000Z",
      scheduleMeta: { anchorType: "milestone_gdd", dateLocked: true },
    }),
    makeTask({
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      templateKey: "winterize_hill_up",
      title: "Winterize / hill up",
      stage: "post_harvest",
      variety: null,
      dueAt: "2026-11-10T18:00:00.000Z",
    }),
  ];

  // Whole-vineyard bud break 5 days late (Apr 20 vs baseline Apr 15)
  const preview = computeMilestoneShiftPreview({
    milestone: "bud_break",
    variety: null,
    observedDateIso: "2026-04-20",
    baselineDateIso: "2026-04-15",
    openTasks,
    existingMilestones,
    seasonYear: 2026,
    timeZone: TZ,
  });

  assert.equal(preview.deltaDays, 5);
  const shiftedIds = preview.suggestedShifts.map((s) => s.taskId);
  // Expects spring_feed (vineyard-wide) + brix_check_norton (no own observation).
  // Excludes frost_watch_early_bud, Chardonel (has own bud_break), pinned strip_weed_pass_1, and post_harvest winterize.
  assert.deepEqual(shiftedIds, [
    "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  ]);
});

test("Slice 4: veraison only shifts brix_check and harvest tasks, not bloom/weed/post_harvest", () => {
  const openTasks: PaceEvaluatableTask[] = [
    makeTask({
      id: "10000000-0000-4000-8000-000000000001",
      templateKey: "strip_weed_pass_2",
      title: "Strip weed pass #2",
      stage: "bloom_to_veraison",
      dueAt: "2026-07-10T17:00:00.000Z",
    }),
    makeTask({
      id: "10000000-0000-4000-8000-000000000002",
      templateKey: "brix_check_norton",
      title: "Brix check — Norton",
      stage: "veraison",
      variety: "Norton",
      dueAt: "2026-08-25T17:00:00.000Z",
    }),
    makeTask({
      id: "10000000-0000-4000-8000-000000000003",
      templateKey: "harvest_norton",
      title: "Harvest — Norton",
      stage: "harvest",
      variety: "Norton",
      dueAt: "2026-09-20T17:00:00.000Z",
    }),
    makeTask({
      id: "10000000-0000-4000-8000-000000000004",
      templateKey: "winterize_hill_up",
      title: "Winterize / hill up",
      stage: "post_harvest",
      dueAt: "2026-11-10T18:00:00.000Z",
    }),
  ];

  const preview = computeMilestoneShiftPreview({
    milestone: "veraison",
    variety: null,
    observedDateIso: "2026-07-20",
    baselineDateIso: "2026-07-28",
    openTasks,
    seasonYear: 2026,
    timeZone: TZ,
  });

  assert.equal(preview.deltaDays, -8);
  assert.deepEqual(
    preview.suggestedShifts.map((s) => s.taskId),
    [
      "10000000-0000-4000-8000-000000000002",
      "10000000-0000-4000-8000-000000000003",
    ],
  );
});

test("Slice 4: dormancy anchors winterize_hill_up to observedDate + 7d even without a baselineDate", () => {
  const openTasks: PaceEvaluatableTask[] = [
    makeTask({
      id: "20000000-0000-4000-8000-000000000001",
      templateKey: "winterize_hill_up",
      title: "Winterize / hill up",
      stage: "post_harvest",
      dueAt: "2026-11-20T18:00:00.000Z",
    }),
    makeTask({
      id: "20000000-0000-4000-8000-000000000002",
      templateKey: "harvest_norton",
      title: "Harvest — Norton",
      stage: "harvest",
      variety: "Norton",
      dueAt: "2026-09-20T17:00:00.000Z",
    }),
  ];

  const preview = computeMilestoneShiftPreview({
    milestone: "dormancy",
    variety: null,
    observedDateIso: "2026-10-28",
    baselineDateIso: null,
    openTasks,
    seasonYear: 2026,
    timeZone: TZ,
  });

  assert.equal(preview.suggestedShifts.length, 1);
  const shift = preview.suggestedShifts[0]!;
  assert.equal(shift.taskId, "20000000-0000-4000-8000-000000000001");
  // Oct 28 + 7d = Nov 4; Nov 20 -> Nov 4 is -16 days
  assert.equal(shift.suggestedDueAt.slice(0, 10), "2026-11-04");
  assert.equal(shift.deltaDays, -16);
});

test("Slice 4: first_harvest produces zero downstream shifts while preserving deltaDays", () => {
  const openTasks: PaceEvaluatableTask[] = [
    makeTask({
      id: "30000000-0000-4000-8000-000000000001",
      templateKey: "winterize_hill_up",
      title: "Winterize / hill up",
      stage: "post_harvest",
      dueAt: "2026-11-10T18:00:00.000Z",
    }),
  ];

  const preview = computeMilestoneShiftPreview({
    milestone: "first_harvest",
    variety: "Chardonel",
    observedDateIso: "2026-08-29",
    baselineDateIso: "2026-09-02",
    openTasks,
    seasonYear: 2026,
    timeZone: TZ,
  });

  assert.equal(preview.deltaDays, -4);
  assert.deepEqual(preview.suggestedShifts, []);
});

test("Slice 4: buildSeasonSnapshot and buildSeasonSummaryFromSnapshot preserve observed milestones", () => {
  const milestones: ObservedMilestone[] = [
    {
      id: "bud_break:vineyard",
      milestone: "bud_break",
      variety: null,
      observedDate: "2026-04-12",
      notes: "Warm April pushed bud swell early",
      source: "manual",
      recordedBy: "owner-1",
      recordedAt: "2026-04-12T16:00:00.000Z",
    },
    {
      id: "first_harvest:chardonel",
      milestone: "first_harvest",
      variety: "Chardonel",
      observedDate: "2026-08-28",
      notes: "Auto-recorded from first harvest entry",
      source: "harvest_auto",
      recordedBy: "owner-1",
      recordedAt: "2026-08-28T14:00:00.000Z",
    },
  ];

  const snapshot = buildSeasonSnapshot({
    vineyardId: "v-1",
    vineyardName: "Hillside Vineyard",
    timeZone: TZ,
    varietyCatalog: ["Chardonel", "Norton"],
    healthThresholds: null,
    seasonId: "s-1",
    year: 2026,
    startedAt: new Date("2026-01-15T12:00:00.000Z"),
    closedAt: new Date("2026-11-30T18:00:00.000Z"),
    rows: [],
    tasks: [],
    harvests: [],
    previousSeasonYear: null,
    previousHarvests: [],
    activities: [],
    currentHealth: { score: 95, color: "green", reasons: [] },
    weather: unavailableSeasonWeather(),
    milestones,
  });

  assert.equal(snapshot.milestones?.length, 2);
  assert.equal(snapshot.milestones?.[0]?.id, "bud_break:vineyard");

  const summary = buildSeasonSummaryFromSnapshot(snapshot);
  assert.equal(summary.milestones?.length, 2);
  assert.equal(summary.milestones?.[1]?.source, "harvest_auto");
  assert.equal(summary.milestones?.[1]?.variety, "Chardonel");
});

test("Slice 4: milestone Zod schemas validate payloads and normalize blank variety/notes", () => {
  const previewOk = previewMilestoneSchema.parse({
    milestone: "bloom",
    variety: "",
    observedDate: "2026-06-02",
  });
  assert.equal(previewOk.variety, null);

  const recordOk = recordMilestoneSchema.parse({
    milestone: "veraison",
    variety: "  Norton ",
    observedDate: "2026-07-24",
    notes: "   ",
    applyShifts: [
      {
        taskId: "11111111-1111-4111-8111-111111111111",
        newDueAt: "2026-08-20T12:00:00.000Z",
        reason: "Move Aug 25 -> Aug 20 (-5d): Norton veraison observed Jul 24",
      },
    ],
  });
  assert.equal(recordOk.variety, "Norton");
  assert.equal(recordOk.notes, null);
  assert.equal(recordOk.applyShifts?.length, 1);

  const badDate = previewMilestoneSchema.safeParse({
    milestone: "bud_break",
    observedDate: "04/12/2026",
  });
  assert.equal(badDate.success, false);

  const storedOk = observedMilestoneSchema.safeParse({
    id: "bud_break:vineyard",
    milestone: "bud_break",
    variety: null,
    observedDate: "2026-04-12",
    source: "manual",
    recordedAt: "2026-04-12T15:00:00.000Z",
  });
  assert.equal(storedOk.success, true);
});
