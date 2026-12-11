import assert from "node:assert/strict";
import test from "node:test";
import {
  computeCurrentTimelineStepId,
  computeNextMilestoneInfo,
  inferTaskTimelineStage,
  type ObservedMilestone,
} from "@vineyard/shared";
import { render as renderDigest } from "../src/modules/digest/digest.template.js";
import type { DigestData } from "../src/modules/digest/digest.types.js";

const PROJECTED = {
  budBreak: "2026-04-15",
  bloom: "2026-06-01",
  veraison: "2026-07-25",
  harvestEarly: "2026-08-25",
  harvestMid: "2026-09-10",
  harvestLate: "2026-09-28",
};

test("Slice 5: inferTaskTimelineStage respects explicit stage, templateKey, and due-month fallback", () => {
  assert.equal(
    inferTaskTimelineStage({
      stage: "veraison",
      templateKey: "dormant_prune",
      dueAt: "2026-02-15T18:00:00.000Z",
    }),
    "veraison",
  );
  assert.equal(
    inferTaskTimelineStage({
      templateKey: "shoot_thinning_chardonel",
      dueAt: "2026-06-15T18:00:00.000Z",
    }),
    "bud_break",
  );
  assert.equal(
    inferTaskTimelineStage({
      templateKey: "canopy_airflow_vignoles",
      dueAt: "2026-07-05T18:00:00.000Z",
    }),
    "bloom_to_veraison",
  );
  assert.equal(
    inferTaskTimelineStage({
      templateKey: "brix_check_norton",
      dueAt: "2026-08-20T18:00:00.000Z",
    }),
    "veraison",
  );
  assert.equal(
    inferTaskTimelineStage({
      templateKey: "harvest_norton",
      dueAt: "2026-09-22T18:00:00.000Z",
    }),
    "harvest",
  );
  assert.equal(
    inferTaskTimelineStage({
      templateKey: "winterize_hill_up",
      dueAt: "2026-11-10T18:00:00.000Z",
    }),
    "post_harvest",
  );
  // Custom task falls back cleanly to due month
  assert.equal(
    inferTaskTimelineStage({
      dueAt: "2026-06-18T17:00:00.000Z",
      timeZone: "America/Chicago",
    }),
    "bloom",
  );
  assert.equal(
    inferTaskTimelineStage({
      dueAt: "2026-11-15T18:00:00.000Z",
      timeZone: "America/Chicago",
    }),
    "post_harvest",
  );
});

test("Slice 5: computeNextMilestoneInfo reports upcoming countdown and favors observed dates", () => {
  const beforeBloom = computeNextMilestoneInfo({
    asOfDateIso: "2026-05-23",
    projectedMilestones: PROJECTED,
  });
  assert.ok(beforeBloom);
  assert.equal(beforeBloom.milestone, "bloom");
  assert.equal(beforeBloom.daysUntil, 9);
  assert.equal(beforeBloom.observed, false);
  assert.match(beforeBloom.summaryText, /Bloom estimated in ~9 days \(Jun 1\)/);

  const observed: ObservedMilestone[] = [
    {
      id: "bloom:vineyard",
      milestone: "bloom",
      variety: null,
      observedDate: "2026-05-25",
      source: "manual",
      recordedAt: "2026-05-25T15:00:00.000Z",
    },
  ];
  const withObs = computeNextMilestoneInfo({
    asOfDateIso: "2026-05-25",
    projectedMilestones: PROJECTED,
    observedMilestones: observed,
  });
  assert.ok(withObs);
  assert.equal(withObs.milestone, "bloom");
  assert.equal(withObs.observed, true);
  assert.equal(withObs.daysUntil, 0);
  assert.equal(withObs.summaryText, "Bloom observed today");

  // After all milestones have passed, surfaces the latest reached milestone
  const lateYear = computeNextMilestoneInfo({
    asOfDateIso: "2026-11-20",
    projectedMilestones: PROJECTED,
  });
  assert.ok(lateYear);
  assert.equal(lateYear.milestone, "first_harvest");
  assert.ok(lateYear.daysUntil < 0);
});

test("Slice 5: computeCurrentTimelineStepId tracks active stage from dormant to post_harvest", () => {
  const step = (asOfDateIso: string, observedMilestones: ObservedMilestone[] = []) =>
    computeCurrentTimelineStepId({
      asOfDateIso,
      seasonYear: 2026,
      projectedMilestones: PROJECTED,
      observedMilestones,
    });

  assert.equal(step("2026-03-01"), "dormant");
  assert.equal(step("2026-04-20"), "bud_break");
  assert.equal(step("2026-06-15"), "bloom");
  assert.equal(step("2026-08-10"), "veraison");
  assert.equal(step("2026-09-25"), "harvest");
  assert.equal(step("2026-11-15"), "post_harvest");

  // Observed early bud break moves Today into bud_break sooner than climate estimate
  assert.equal(
    step("2026-04-08", [
      {
        id: "bud_break:vineyard",
        milestone: "bud_break",
        variety: null,
        observedDate: "2026-04-05",
        source: "manual",
        recordedAt: "2026-04-05T15:00:00.000Z",
      },
    ]),
    "bud_break",
  );
});

function baseDigestData(): DigestData {
  return {
    vineyard: {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Abide in the Vine",
      timeZone: "America/Chicago",
    },
    weekStart: "2026-05-18",
    asOfDate: "2026-05-18",
    generatedAt: "2026-05-18T11:30:00.000Z",
    appUrl: "http://localhost:5173",
    tasks: {
      overdueCount: 0,
      upcomingCount: 1,
      overdue: [],
      upcoming: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          title: "Pest & disease scouting #2",
          dueDate: "2026-05-21",
          status: "pending",
          rowLabel: null,
          removedRow: false,
        },
      ],
      listLimit: 10,
    },
    weather: {
      available: true,
      unavailableReason: null,
      alerts: [],
      outlook: [],
    },
    health: {
      score: 94,
      color: "green",
      reasons: [],
    },
  };
}

test("Slice 5: Weekly Digest template omits schedule block when absent and renders HTML + text when present", () => {
  const withoutSchedule = renderDigest(baseDigestData());
  assert.ok(!withoutSchedule.html.includes("Schedule updates this week"));
  assert.ok(!withoutSchedule.text.includes("SCHEDULE UPDATES THIS WEEK"));

  const withSchedule = renderDigest({
    ...baseDigestData(),
    schedule: {
      seasonYear: 2026,
      paceSummary: "Running 6 days ahead of 10-year normal (+110 GDD)",
      nextMilestoneText: "Bloom estimated in ~9 days (Jun 1)",
      adjustmentsThisWeek: [
        {
          taskId: "33333333-3333-4333-8333-333333333333",
          title: "Brix & maturity check — Chardonel",
          dueDate: "2026-08-14",
          originalDueDate: "2026-08-20",
          reason: "Move Aug 20 -> Aug 14 (-6d): Chardonel bud break observed Apr 9",
          adjustedAt: "2026-05-16T14:00:00.000Z",
          variety: "Chardonel",
        },
      ],
    },
  });

  assert.ok(withSchedule.html.includes("Schedule updates this week"));
  assert.ok(withSchedule.html.includes("Running 6 days ahead of 10-year normal"));
  assert.ok(withSchedule.html.includes("Bloom estimated in ~9 days"));
  assert.ok(withSchedule.html.includes("Brix &amp; maturity check"));
  assert.ok(withSchedule.html.includes("Date shifts this week (1)"));

  const flatText = withSchedule.text.replace(/\s+/g, " ");
  assert.ok(withSchedule.text.includes("SCHEDULE UPDATES THIS WEEK"));
  assert.ok(flatText.includes("Running 6 days ahead of 10-year normal"));
  assert.ok(flatText.includes("Brix & maturity check — Chardonel (Chardonel)"));
  assert.ok(flatText.includes("Chardonel bud break observed Apr 9"));
});
