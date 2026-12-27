import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  shouldAutoCloseSeason,
  shouldAutoOpenSeason,
  shouldSeedDefaultCalendarOnAutoOpen,
} from "../src/modules/seasons/seasons.rollover.js";
import {
  runSeasonAutoRolloverForAllVineyards,
  runSeasonAutoRolloverForVineyard,
  type SeasonRolloverVineyard,
} from "../src/modules/seasons/seasons.scheduler.js";

const TZ = "America/Chicago";

function vineyard(
  over: Partial<SeasonRolloverVineyard> = {},
): SeasonRolloverVineyard {
  return {
    id: "v1",
    name: "Abide",
    timezone: TZ,
    autoRolloverEnabled: true,
    ...over,
  };
}

test("Dec 31 23:55 local time auto-closes an active season whose year has ended", () => {
  const now = new Date("2027-01-01T05:55:00.000Z"); // 23:55 CT on Dec 31 2026
  assert.equal(
    shouldAutoCloseSeason({
      now,
      timeZone: TZ,
      seasonYear: 2026,
      seasonStatus: "active",
      reopenedAt: null,
    }),
    true,
  );
});

test("Dec 31 23:54 local time does not auto-close yet", () => {
  const now = new Date("2027-01-01T05:54:00.000Z");
  assert.equal(
    shouldAutoCloseSeason({
      now,
      timeZone: TZ,
      seasonYear: 2026,
      seasonStatus: "active",
      reopenedAt: null,
    }),
    false,
  );
});

test("Jan 1 auto-opens a dormant vineyard when the target year has arrived", () => {
  const now = new Date("2027-01-01T06:05:00.000Z"); // 00:05 CT on Jan 1 2027
  assert.equal(
    shouldAutoOpenSeason({
      now,
      timeZone: TZ,
      dormant: true,
      targetYear: 2027,
    }),
    true,
  );
});

test("Dec 31 after auto-close does not auto-open next year yet", () => {
  const now = new Date("2027-01-01T05:55:00.000Z");
  assert.equal(
    shouldAutoOpenSeason({
      now,
      timeZone: TZ,
      dormant: true,
      targetYear: 2027,
    }),
    false,
  );
});

test("manual reopen after year end blocks immediate auto-close", () => {
  const now = new Date("2027-01-02T18:00:00.000Z");
  assert.equal(
    shouldAutoCloseSeason({
      now,
      timeZone: TZ,
      seasonYear: 2026,
      seasonStatus: "active",
      reopenedAt: new Date("2027-01-02T16:00:00.000Z"),
    }),
    false,
  );
});

test("reopen before year-end cutoff still auto-closes at Dec 31 23:55", () => {
  const now = new Date("2027-01-01T05:55:00.000Z");
  assert.equal(
    shouldAutoCloseSeason({
      now,
      timeZone: TZ,
      seasonYear: 2026,
      seasonStatus: "active",
      reopenedAt: new Date("2026-12-20T18:00:00.000Z"),
    }),
    true,
  );
});

test("planned season with existing tasks skips default calendar seeding", () => {
  assert.equal(shouldSeedDefaultCalendarOnAutoOpen(3), false);
  assert.equal(shouldSeedDefaultCalendarOnAutoOpen(0), true);
});

test("env toggle off skips every vineyard", async () => {
  const results = await runSeasonAutoRolloverForAllVineyards({
    enabled: false,
    now: new Date("2027-01-01T06:05:00.000Z"),
    deps: {
      listVineyards: async () => [vineyard()],
    },
  });
  assert.deepEqual(results, []);
});

test("per-vineyard toggle off skips that vineyard", async () => {
  const result = await runSeasonAutoRolloverForVineyard(
    vineyard({ autoRolloverEnabled: false }),
    new Date("2027-01-01T05:55:00.000Z"),
  );
  assert.equal(result.skippedReason, "vineyard_rollover_disabled");
  assert.equal(result.closedYear, null);
});

test("startup catch-up closes last year and opens the new year", async () => {
  const seasons = [
    {
      id: "s-2026",
      year: 2026,
      status: "active",
      reopenedAt: null as Date | null,
      closedAt: null as Date | null,
    },
  ];
  const closed: string[] = [];
  const opened: number[] = [];
  const now = new Date("2027-01-02T15:00:00.000Z");

  const result = await runSeasonAutoRolloverForVineyard(vineyard(), now, {
    loadSeasons: async () => seasons,
    closeSeason: async (_vid, seasonId) => {
      closed.push(seasonId);
      seasons[0]!.status = "closed";
      seasons[0]!.closedAt = now;
    },
    startSeason: async () => {
      opened.push(2027);
      seasons.push({
        id: "s-2027",
        year: 2027,
        status: "active",
        reopenedAt: null,
        closedAt: null,
      });
      return { season: { year: 2027 } };
    },
  });

  assert.deepEqual(closed, ["s-2026"]);
  assert.deepEqual(opened, [2027]);
  assert.equal(result.closedYear, 2026);
  assert.equal(result.openedYear, 2027);
});

test("repeat rollover run is idempotent once the new season is active", async () => {
  const seasons = [
    {
      id: "s-2026",
      year: 2026,
      status: "closed",
      reopenedAt: null as Date | null,
      closedAt: new Date("2027-01-01T05:55:00.000Z"),
    },
    {
      id: "s-2027",
      year: 2027,
      status: "active",
      reopenedAt: null as Date | null,
      closedAt: null as Date | null,
    },
  ];
  let closeCalls = 0;
  let startCalls = 0;
  const now = new Date("2027-01-02T15:00:00.000Z");

  const first = await runSeasonAutoRolloverForVineyard(vineyard(), now, {
    loadSeasons: async () => seasons,
    closeSeason: async () => {
      closeCalls += 1;
    },
    startSeason: async () => {
      startCalls += 1;
      return { season: { year: 2027 } };
    },
  });
  const second = await runSeasonAutoRolloverForVineyard(vineyard(), now, {
    loadSeasons: async () => seasons,
    closeSeason: async () => {
      closeCalls += 1;
    },
    startSeason: async () => {
      startCalls += 1;
      return { season: { year: 2027 } };
    },
  });

  assert.equal(closeCalls, 0);
  assert.equal(startCalls, 0);
  assert.equal(first.skippedReason, "nothing_due");
  assert.equal(second.skippedReason, "nothing_due");
});

test("planned-season promotion path is chosen by the start helper contract", async () => {
  let started = false;
  const seasons = [
    {
      id: "s-2026",
      year: 2026,
      status: "closed",
      reopenedAt: null as Date | null,
      closedAt: new Date("2026-12-31T05:55:00.000Z"),
    },
    {
      id: "s-2027",
      year: 2027,
      status: "planned",
      reopenedAt: null as Date | null,
      closedAt: null as Date | null,
    },
  ];
  const result = await runSeasonAutoRolloverForVineyard(
    vineyard(),
    new Date("2027-01-01T06:05:00.000Z"),
    {
      loadSeasons: async () => seasons,
      startSeason: async () => {
        started = true;
        return { season: { year: 2027 } };
      },
    },
  );
  assert.equal(started, true);
  assert.equal(result.openedYear, 2027);
});

test("SEASON_AUTO_ROLLOVER_ENABLED defaults false and does not fail config load when absent", () => {
  const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const script = `
    import { config } from "./src/config.ts";
    console.log(JSON.stringify({ enabled: config.seasonAutoRolloverEnabled }));
  `;
  const env = { ...process.env };
  delete env.SEASON_AUTO_ROLLOVER_ENABLED;
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "-e", script],
    {
      cwd: apiRoot,
      env,
      encoding: "utf8",
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /"enabled":false/);
});
