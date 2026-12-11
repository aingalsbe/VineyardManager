import assert from "node:assert/strict";
import test from "node:test";
import {
  applyShiftsSchema,
  computeSeasonClimatePace,
  computeWeatherAndPaceSuggestions,
  seasonClimatePaceSchema,
  type DailyTempPrecipWind,
  type PaceEvaluatableTask,
} from "@vineyard/shared";

function buildMultiYearNormal(
  startYear: number,
  years: number,
  tempOffsetF = 0,
): DailyTempPrecipWind[] {
  const days: DailyTempPrecipWind[] = [];
  for (let y = startYear; y < startYear + years; y += 1) {
    for (let doy = 1; doy <= 365; doy += 1) {
      const ms = Date.UTC(y, 0, 1) + (doy - 1) * 86_400_000;
      const d = new Date(ms);
      const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
      const angle = (2 * Math.PI * (doy - 200)) / 365;
      const avgF = 56 + 24 * Math.cos(angle) + tempOffsetF;
      days.push({
        date,
        tempMaxF: Math.round((avgF + 10) * 10) / 10,
        tempMinF: Math.round((avgF - 10) * 10) / 10,
        precipInches: 0.08,
        windMphMax: 7,
      });
    }
  }
  return days;
}

const TEN_YEAR_NORMAL = buildMultiYearNormal(2016, 10, 0);

test("Slice 3: computeSeasonClimatePace detects warm (ahead), cool (behind), normal (on_pace), and mid-winter stability", () => {
  const warmYtd = buildMultiYearNormal(2026, 1, 5).filter(
    (d) => d.date <= "2026-06-15",
  );
  const warmPace = computeSeasonClimatePace({
    seasonYear: 2026,
    asOfDateIso: "2026-06-15",
    normalHistoryDays: TEN_YEAR_NORMAL,
    ytdActualDays: warmYtd,
  });
  assert.ok(warmPace);
  assert.equal(warmPace.status, "ahead");
  assert.ok(warmPace.paceDays >= 5, `expected >= 5d ahead, got ${warmPace.paceDays}`);
  assert.ok(warmPace.gddDelta > 0);
  assert.match(warmPace.summary, /ahead of 10-year normal/i);
  assert.equal(seasonClimatePaceSchema.safeParse(warmPace).success, true);

  const coolYtd = buildMultiYearNormal(2026, 1, -5).filter(
    (d) => d.date <= "2026-06-15",
  );
  const coolPace = computeSeasonClimatePace({
    seasonYear: 2026,
    asOfDateIso: "2026-06-15",
    normalHistoryDays: TEN_YEAR_NORMAL,
    ytdActualDays: coolYtd,
  });
  assert.ok(coolPace);
  assert.equal(coolPace.status, "behind");
  assert.ok(coolPace.paceDays <= -5, `expected <= -5d behind, got ${coolPace.paceDays}`);
  assert.ok(coolPace.gddDelta < 0);
  assert.ok(
    warmPace.projectedMilestones.harvestMid <
      coolPace.projectedMilestones.harvestMid,
    "warm spring must project earlier mid-harvest than cool spring",
  );

  const normalYtd = buildMultiYearNormal(2026, 1, 0).filter(
    (d) => d.date <= "2026-06-15",
  );
  const normalPace = computeSeasonClimatePace({
    seasonYear: 2026,
    asOfDateIso: "2026-06-15",
    normalHistoryDays: TEN_YEAR_NORMAL,
    ytdActualDays: normalYtd,
  });
  assert.ok(normalPace);
  assert.equal(normalPace.status, "on_pace");
  assert.equal(normalPace.paceDays, 0);

  // Mid-winter (Jan 15) has <20 GDD so paceDays stays 0
  const winterPace = computeSeasonClimatePace({
    seasonYear: 2026,
    asOfDateIso: "2026-01-15",
    normalHistoryDays: TEN_YEAR_NORMAL,
    ytdActualDays: warmYtd.filter((d) => d.date <= "2026-01-15"),
  });
  assert.ok(winterPace);
  assert.equal(winterPace.paceDays, 0);
});

test("Slice 3 Rule 1: GDD pace shifts unlocked future GDD tasks and never moves dateLocked tasks", () => {
  const warmYtd = buildMultiYearNormal(2026, 1, 5).filter(
    (d) => d.date <= "2026-06-15",
  );
  const pace = computeSeasonClimatePace({
    seasonYear: 2026,
    asOfDateIso: "2026-06-15",
    normalHistoryDays: TEN_YEAR_NORMAL,
    ytdActualDays: warmYtd,
  })!;

  const openTasks: PaceEvaluatableTask[] = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      templateKey: "brix_check_norton",
      title: "Brix & maturity check — Norton",
      dueAt: "2026-09-10T12:00:00.000Z",
      status: "pending",
      relatedActivityType: "health_observation",
      variety: "Norton",
      scheduleMeta: {
        anchorType: "milestone_gdd",
        originalDueAt: "2026-09-10T12:00:00.000Z",
      },
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      templateKey: "brix_check_chardonel",
      title: "Brix & maturity check — Chardonel",
      dueAt: "2026-08-25T12:00:00.000Z",
      status: "pending",
      relatedActivityType: "health_observation",
      variety: "Chardonel",
      scheduleMeta: {
        anchorType: "milestone_gdd",
        dateLocked: true,
        originalDueAt: "2026-08-25T12:00:00.000Z",
      },
    },
  ];

  const { suggestedShifts } = computeWeatherAndPaceSuggestions({
    climatePace: pace,
    openTasks,
    forecastDays: [],
    recentHistoryDays: [],
    asOfDateIso: "2026-06-15",
    seasonYear: 2026,
    timeZone: "America/Chicago",
    deadbandDays: 3,
  });

  assert.equal(suggestedShifts.length, 1);
  assert.equal(suggestedShifts[0]?.taskId, "11111111-1111-4111-8111-111111111111");
  assert.equal(suggestedShifts[0]?.category, "gdd_pace");
  assert.ok((suggestedShifts[0]?.deltaDays ?? 0) < 0, "warm pace should pull future task earlier");
  assert.match(suggestedShifts[0]?.reason ?? "", /ahead of 10-year normal/i);
});

test("Slice 3 Rules 2, 3, 4 & 5: spray wind/rain window, wet-spell disease watch, post-bud frost watch, and dry-spell watering", () => {
  const normalYtd = buildMultiYearNormal(2026, 1, 0).filter(
    (d) => d.date <= "2026-05-15",
  );
  const pace = computeSeasonClimatePace({
    seasonYear: 2026,
    asOfDateIso: "2026-05-15",
    normalHistoryDays: TEN_YEAR_NORMAL,
    ytdActualDays: normalYtd,
  })!;

  // Rule 2 (Spray window) + Rule 4 (Frost watch <=34F after bud break) + Rule 3 (Wet spell >=1.5")
  const forecastDays: DailyTempPrecipWind[] = [
    { date: "2026-05-15", tempMaxF: 68, tempMinF: 48, precipInches: 0.1, windMphMax: 8 },
    { date: "2026-05-16", tempMaxF: 64, tempMinF: 45, precipInches: 0.65, windMphMax: 18 }, // rain + high wind on weed pass!
    { date: "2026-05-17", tempMaxF: 62, tempMinF: 33, precipInches: 0.0, windMphMax: 7 }, // clear spray day + 33F frost!
    { date: "2026-05-18", tempMaxF: 70, tempMinF: 44, precipInches: 0.0, windMphMax: 6 },
  ];
  const wetHistory: DailyTempPrecipWind[] = [
    { date: "2026-05-11", tempMaxF: 70, tempMinF: 52, precipInches: 0.4, windMphMax: 8 },
    { date: "2026-05-12", tempMaxF: 69, tempMinF: 51, precipInches: 0.5, windMphMax: 9 },
    { date: "2026-05-13", tempMaxF: 68, tempMinF: 50, precipInches: 0.4, windMphMax: 7 },
    { date: "2026-05-14", tempMaxF: 71, tempMinF: 52, precipInches: 0.3, windMphMax: 6 },
  ];

  const tasks: PaceEvaluatableTask[] = [
    {
      id: "33333333-3333-4333-8333-333333333333",
      templateKey: "strip_weed_pass_1",
      title: "Strip / weed pass (pre-bloom)",
      dueAt: "2026-05-16T12:00:00.000Z",
      status: "pending",
      relatedActivityType: "weed_prevention",
      scheduleMeta: { anchorType: "milestone_gdd" },
    },
    {
      id: "44444444-4444-4444-8444-444444444444",
      templateKey: "pest_scouting_1",
      title: "Pest scouting #1",
      dueAt: "2026-05-24T12:00:00.000Z",
      status: "pending",
      relatedActivityType: "pest_prevention",
      scheduleMeta: { anchorType: "milestone_gdd" },
    },
  ];

  const res = computeWeatherAndPaceSuggestions({
    climatePace: pace,
    openTasks: tasks,
    forecastDays,
    recentHistoryDays: wetHistory,
    asOfDateIso: "2026-05-15",
    seasonYear: 2026,
    timeZone: "America/Chicago",
    varietyProfiles: {
      Chardonel: { budBreak: "early", harvest: "mid", traits: ["cold_tender"] },
      Vignoles: { budBreak: "late", harvest: "late", traits: ["tight_clusters"] },
    },
  });

  const sprayShift = res.suggestedShifts.find((s) => s.category === "spray_window");
  assert.ok(sprayShift, "expected spray_window shift");
  assert.equal(sprayShift.suggestedDueAt.slice(0, 10), "2026-05-17");

  const wetShift = res.suggestedShifts.find((s) => s.category === "wet_disease");
  assert.ok(wetShift, "expected wet_disease pull-forward on Pest scouting #1");
  assert.equal(wetShift.taskId, "44444444-4444-4444-8444-444444444444");
  assert.ok(wetShift.deltaDays < 0);

  const frostAdvisory = res.advisories.find((a) => a.category === "frost_watch");
  assert.ok(frostAdvisory, "expected urgent frost_watch advisory");
  assert.equal(frostAdvisory.severity, "urgent");
  assert.match(frostAdvisory.title, /Chardonel/);

  // Rule 5 (Dry-spell watering pull-forward)
  const dryHistory: DailyTempPrecipWind[] = Array.from({ length: 7 }, (_, i) => ({
    date: `2026-07-0${i + 1}`,
    tempMaxF: 89,
    tempMinF: 68,
    precipInches: 0.0,
    windMphMax: 8,
  }));
  const waterTask: PaceEvaluatableTask = {
    id: "55555555-5555-4555-8555-555555555555",
    templateKey: "midsummer_watering",
    title: "Midsummer water check",
    dueAt: "2026-07-18T12:00:00.000Z",
    status: "pending",
    relatedActivityType: "watering",
    scheduleMeta: { anchorType: "milestone_gdd" },
  };
  const dryRes = computeWeatherAndPaceSuggestions({
    climatePace: pace,
    openTasks: [waterTask],
    forecastDays: [
      { date: "2026-07-08", tempMaxF: 91, tempMinF: 70, precipInches: 0, windMphMax: 6 },
    ],
    recentHistoryDays: dryHistory,
    asOfDateIso: "2026-07-08",
    seasonYear: 2026,
    timeZone: "America/Chicago",
  });
  const dryShift = dryRes.suggestedShifts.find((s) => s.category === "dry_spell");
  assert.ok(dryShift, "expected dry_spell irrigation pull-forward");
  assert.equal(dryShift.suggestedDueAt.slice(0, 10), "2026-07-09");
});

test("Slice 3: applyShiftsSchema validates shift payloads cleanly", () => {
  const ok = applyShiftsSchema.safeParse({
    shifts: [
      {
        taskId: "11111111-1111-4111-8111-111111111111",
        newDueAt: "2026-08-23T12:00:00.000Z",
        reason: "Move Aug 29 → Aug 23 (-6d): Season running 6d ahead of normal",
      },
    ],
  });
  assert.equal(ok.success, true);

  const badEmpty = applyShiftsSchema.safeParse({ shifts: [] });
  assert.equal(badEmpty.success, false);
});
