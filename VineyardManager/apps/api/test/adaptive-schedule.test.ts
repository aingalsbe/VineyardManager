import assert from "node:assert/strict";
import test from "node:test";
import {
  applyScheduleSchema,
  computeCompletionAdjustments,
  createActivitySchema,
  findMatchingOpenTasksForActivity,
  suggestVarietyProfile,
  undoAdjustmentsSchema,
  updateTaskSchema,
  updateVineyardSchema,
  type AdjustableScheduleTask,
  type MatchableTask,
} from "@vineyard/shared";
import {
  buildLocationBasedSeasonCalendar,
  buildVarietySuggestions,
  resolveLocationTaskDefaults,
} from "../src/modules/seasons/season-calendar.js";
import type { OpenMeteoHistoryDay } from "../src/modules/weather/open-meteo.client.js";

function buildClimateFixture(): OpenMeteoHistoryDay[] {
  const days: OpenMeteoHistoryDay[] = [];
  for (let y = 2016; y < 2026; y += 1) {
    for (let doy = 1; doy <= 365; doy += 1) {
      const ms = Date.UTC(y, 0, 1) + (doy - 1) * 24 * 60 * 60 * 1000;
      const d = new Date(ms);
      const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
      const angle = (2 * Math.PI * (doy - 200)) / 365;
      const avgF = 56 + 24 * Math.cos(angle);
      days.push({
        date,
        precipInches: 0.1,
        tempMaxF: Math.round((avgF + 10) * 10) / 10,
        tempMinF: Math.round((avgF - 10) * 10) / 10,
        windMphMax: 8,
      });
    }
  }
  return days;
}

const CLIMATE_FIXTURE = buildClimateFixture();

test("Slice 1: suggestVarietyProfile returns cultivar phenology and never auto-applies in buildVarietySuggestions", () => {
  const chardonel = suggestVarietyProfile("Chardonel");
  assert.ok(chardonel);
  assert.equal(chardonel.budBreak, "early");
  assert.equal(chardonel.harvest, "mid");
  assert.deepEqual(chardonel.traits, ["cold_tender"]);

  const vignoles = suggestVarietyProfile("Vignoles");
  assert.ok(vignoles);
  assert.equal(vignoles.budBreak, "late");
  assert.equal(vignoles.harvest, "late");
  assert.deepEqual(vignoles.traits, ["tight_clusters"]);

  const norton = suggestVarietyProfile("Norton");
  assert.ok(norton);
  assert.equal(norton.budBreak, "late");
  assert.equal(norton.harvest, "late");
  assert.deepEqual(norton.traits, ["high_vigor"]);

  assert.equal(suggestVarietyProfile("Unknown Seedling"), null);

  const suggestions = buildVarietySuggestions(
    ["Chardonel", "Norton", "Unknown Seedling"],
    {},
    {},
  );
  assert.equal(suggestions[0]?.currentProfile, null);
  assert.equal(suggestions[0]?.suggestedProfile?.budBreak, "early");
  assert.equal(suggestions[1]?.currentProfile, null);
  assert.equal(suggestions[1]?.suggestedProfile?.harvest, "late");
  assert.equal(suggestions[2]?.suggestedProfile, null);
});

test("Slice 1 Option A: location calendar emits variety-divergent tasks only for confirmed profiles and chains scheduleMeta", () => {
  const cal = buildLocationBasedSeasonCalendar({
    targetYear: 2027,
    historyDays: CLIMATE_FIXTURE,
    varieties: ["Chardonel", "Vignoles", "Norton"],
    confirmedTags: {
      Chardonel: "mid",
      Vignoles: "late",
      Norton: "late",
    },
    varietyProfiles: {
      Chardonel: { budBreak: "early", harvest: "mid", traits: ["cold_tender"] },
      Vignoles: { budBreak: "late", harvest: "late", traits: ["tight_clusters"] },
      Norton: { budBreak: "late", harvest: "late", traits: ["high_vigor"] },
    },
  });
  assert.ok(cal);

  const byKey = new Map(cal.tasks.map((t) => [t.templateKey, t]));

  // Early-bud frost watch emitted for Chardonel only
  const frostWatch = byKey.get("frost_watch_early_bud");
  assert.ok(frostWatch, "expected frost_watch_early_bud");
  assert.equal(frostWatch.variety, "Chardonel");
  assert.equal(frostWatch.stage, "bud_break");

  // Shoot thinning emitted ONLY for high-vigor Norton
  assert.ok(byKey.has("shoot_thinning_norton"));
  assert.equal(byKey.has("shoot_thinning_chardonel"), false);
  assert.equal(byKey.has("shoot_thinning_vignoles"), false);

  // Canopy airflow / bunch-rot check emitted ONLY for tight-cluster Vignoles
  assert.ok(byKey.has("canopy_airflow_vignoles"));
  assert.equal(byKey.has("canopy_airflow_norton"), false);
  assert.equal(byKey.has("canopy_airflow_chardonel"), false);

  // Brix check chained 14 days before each variety's harvest window
  const brixNorton = byKey.get("brix_check_norton");
  const harvestNorton = byKey.get("harvest_norton");
  assert.ok(brixNorton && harvestNorton);
  assert.ok(brixNorton.dueDate < harvestNorton.dueDate);
  assert.equal(harvestNorton.scheduleMeta?.dependsOnTemplateKey, "brix_check_norton");
  assert.equal(harvestNorton.scheduleMeta?.offsetDays, 14);

  // Cold-tender priority note on winterization
  const winterize = byKey.get("winterize_hill_up");
  assert.ok(winterize);
  assert.match(winterize.body, /Chardonel/);

  // Cadence chain on pest scouting
  const scout1 = byKey.get("pest_scouting_1");
  const scout2 = byKey.get("pest_scouting_2");
  assert.ok(scout1 && scout2);
  assert.equal(scout2.scheduleMeta?.dependsOnTemplateKey, "pest_scouting_1");
  assert.equal(scout2.scheduleMeta?.cadenceDays, 14);

  // resolveLocationTaskDefaults covers all new Option A keys
  for (const key of [
    "frost_watch_early_bud",
    "shoot_thinning_norton",
    "canopy_airflow_vignoles",
    "brix_check_norton",
  ]) {
    const def = resolveLocationTaskDefaults(key, ["Chardonel", "Vignoles", "Norton"]);
    assert.ok(def, `resolveLocationTaskDefaults must resolve ${key}`);
    assert.equal(def.title, byKey.get(key)?.title);
  }
});

test("Slice 2: computeCompletionAdjustments cascades cadence shifts and respects manual dateLocked pins", () => {
  const seasonTasks: AdjustableScheduleTask[] = [
    {
      id: "t1",
      templateKey: "pest_scouting_1",
      title: "Pest scouting #1",
      dueAt: "2026-06-01T12:00:00.000Z",
      status: "acknowledged",
      scheduleMeta: { anchorType: "milestone_gdd", cadenceDays: 14 },
    },
    {
      id: "t2",
      templateKey: "pest_scouting_2",
      title: "Pest scouting #2",
      dueAt: "2026-06-15T12:00:00.000Z",
      status: "pending",
      scheduleMeta: {
        anchorType: "cadence",
        dependsOnTemplateKey: "pest_scouting_1",
        cadenceDays: 14,
      },
    },
    {
      id: "t3",
      templateKey: "pest_scouting_3",
      title: "Pest scouting #3",
      dueAt: "2026-06-29T12:00:00.000Z",
      status: "pending",
      scheduleMeta: {
        anchorType: "cadence",
        dependsOnTemplateKey: "pest_scouting_2",
        cadenceDays: 14,
      },
    },
    {
      id: "t4",
      templateKey: "pest_scouting_4",
      title: "Pest scouting #4",
      dueAt: "2026-07-13T12:00:00.000Z",
      status: "pending",
      scheduleMeta: {
        anchorType: "cadence",
        dependsOnTemplateKey: "pest_scouting_3",
        cadenceDays: 14,
        dateLocked: true,
      },
    },
  ];

  // Completing Pest scouting #1 on Jun 5 (+4 days late) shifts #2 and #3 by +4d, stops at locked #4
  const lateShifts = computeCompletionAdjustments({
    completedTask: {
      id: "t1",
      templateKey: "pest_scouting_1",
      title: "Pest scouting #1",
    },
    completedDateIso: "2026-06-05",
    seasonTasks,
    seasonYear: 2026,
    timeZone: "America/Chicago",
  });

  assert.equal(lateShifts.length, 2);
  assert.equal(lateShifts[0]?.taskId, "t2");
  assert.equal(lateShifts[0]?.deltaDays, 4);
  assert.equal(lateShifts[0]?.newDueAt.slice(0, 10), "2026-06-19");
  assert.match(lateShifts[0]?.reason ?? "", /Jun 15 → Jun 19 \(\+4d\)/);

  assert.equal(lateShifts[1]?.taskId, "t3");
  assert.equal(lateShifts[1]?.deltaDays, 4);
  assert.equal(lateShifts[1]?.newDueAt.slice(0, 10), "2026-07-03");

  // Completing early (-3 days) slides downstream tasks earlier
  const earlyShifts = computeCompletionAdjustments({
    completedTask: {
      id: "t1",
      templateKey: "pest_scouting_1",
      title: "Pest scouting #1",
    },
    completedDateIso: "2026-05-29",
    seasonTasks,
    seasonYear: 2026,
    timeZone: "America/Chicago",
  });
  assert.equal(earlyShifts.length, 2);
  assert.equal(earlyShifts[0]?.deltaDays, -3);
  assert.equal(earlyShifts[0]?.newDueAt.slice(0, 10), "2026-06-12");
  assert.equal(earlyShifts[1]?.newDueAt.slice(0, 10), "2026-06-26");
});

test("Slice 2 Option A: findMatchingOpenTasksForActivity matches within ±7 days and prioritizes exact row match", () => {
  const rowA = "11111111-1111-4111-8111-111111111111";
  const rowB = "22222222-2222-4222-8222-222222222222";
  const tasks: MatchableTask[] = [
    {
      id: "vineyard-pest",
      title: "Pest scouting #1",
      dueAt: "2026-06-10T12:00:00.000Z",
      status: "pending",
      rowId: null,
      relatedActivityType: "pest_prevention",
      seasonStatus: "active",
    },
    {
      id: "row-a-pest",
      title: "Row L1 pest check",
      dueAt: "2026-06-12T12:00:00.000Z",
      status: "sent",
      rowId: rowA,
      relatedActivityType: "pest_prevention",
      seasonStatus: "active",
    },
    {
      id: "row-b-pest",
      title: "Row L2 pest check",
      dueAt: "2026-06-10T12:00:00.000Z",
      status: "pending",
      rowId: rowB,
      relatedActivityType: "pest_prevention",
      seasonStatus: "active",
    },
    {
      id: "too-far",
      title: "Pest scouting #2",
      dueAt: "2026-06-24T12:00:00.000Z",
      status: "pending",
      rowId: null,
      relatedActivityType: "pest_prevention",
      seasonStatus: "active",
    },
    {
      id: "already-done",
      title: "Done pest check",
      dueAt: "2026-06-10T12:00:00.000Z",
      status: "acknowledged",
      rowId: null,
      relatedActivityType: "pest_prevention",
      seasonStatus: "active",
    },
    {
      id: "closed-season",
      title: "Old season pest",
      dueAt: "2026-06-10T12:00:00.000Z",
      status: "pending",
      rowId: null,
      relatedActivityType: "pest_prevention",
      seasonStatus: "closed",
    },
  ];

  // Logging work for row A matches row A first, then vineyard-wide, excluding row B, >7d, done, and closed
  const rowAMatches = findMatchingOpenTasksForActivity({
    tasks,
    activityType: "pest_prevention",
    rowId: rowA,
    performedDateIso: "2026-06-10",
    timeZone: "America/Chicago",
    windowDays: 7,
  });
  assert.deepEqual(
    rowAMatches.map((m) => m.task.id),
    ["row-a-pest", "vineyard-pest"],
  );
  assert.equal(rowAMatches[0]?.exactRowMatch, true);
  assert.equal(rowAMatches[0]?.dayDiff, -2);

  // Logging vineyard-wide work only matches vineyard-wide tasks
  const vineyardMatches = findMatchingOpenTasksForActivity({
    tasks,
    activityType: "pest_prevention",
    rowId: null,
    performedDateIso: "2026-06-10",
    timeZone: "America/Chicago",
    windowDays: 7,
  });
  assert.deepEqual(
    vineyardMatches.map((m) => m.task.id),
    ["vineyard-pest"],
  );
});

test("Slice 1 & 2 shared Zod schemas validate varietyProfiles, dateLocked, completeTaskId, schedule apply, and undo", () => {
  const vParsed = updateVineyardSchema.safeParse({
    varietyProfiles: {
      Chardonel: { budBreak: "early", harvest: "mid", traits: ["cold_tender"] },
    },
  });
  assert.equal(vParsed.success, true);

  const tParsed = updateTaskSchema.safeParse({
    dueAt: "2026-06-18",
    dateLocked: false,
  });
  assert.equal(tParsed.success, true);

  const aParsed = createActivitySchema.safeParse({
    scopeType: "vineyard",
    scopeId: "11111111-1111-4111-8111-111111111111",
    activityType: "pest_prevention",
    completeTaskId: "22222222-2222-4222-8222-222222222222",
  });
  assert.equal(aParsed.success, true);

  const applyParsed = applyScheduleSchema.safeParse({
    tasks: [
      {
        templateKey: "pest_scouting_1",
        dueDate: "2026-06-01",
        checked: true,
        stage: "bloom_to_veraison",
        scheduleMeta: { anchorType: "milestone_gdd", cadenceDays: 14 },
      },
    ],
  });
  assert.equal(applyParsed.success, true);

  const undoParsed = undoAdjustmentsSchema.safeParse({
    adjustments: [
      {
        taskId: "22222222-2222-4222-8222-222222222222",
        previousDueAt: "2026-06-15T12:00:00.000Z",
      },
    ],
  });
  assert.equal(undoParsed.success, true);
});
