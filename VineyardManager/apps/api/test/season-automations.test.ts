import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { runScheduledDigestForAllVineyards } from "../src/modules/digest/digest.send.js";
import { runDailyRainCheckForAllVineyards } from "../src/modules/weather/weather.service.js";

test("daily rain check and weekly digest run ONLY for vineyards with an active season (including winter months)", async () => {
  const vineyards = [
    { id: "v-active", name: "Active Season Vineyard" },
    { id: "v-dormant", name: "Dormant Vineyard" },
    { id: "v-no-season", name: "Not Started Vineyard" },
    { id: "v-planned-only", name: "Planned Only Vineyard" },
  ];
  const hasActiveSeason = async (id: string) => id === "v-active";

  // December date verifies there is no hardcoded 3-10 month cutoff when a season is active.
  const winterMonday = new Date("2026-12-07T12:30:00.000Z");

  const rainRan: string[] = [];
  const rainResults = await runDailyRainCheckForAllVineyards({
    asOf: winterMonday,
    deps: {
      listVineyards: async () => vineyards,
      hasActiveSeason,
      runCheck: async (id) => {
        rainRan.push(id);
        return {
          vineyardId: id,
          vineyardName: "Active Season Vineyard",
          checkDate: "2026-12-07",
          timeZone: "America/Chicago",
          lat: 38.74,
          lng: -94.82,
          geocoded: false,
          rainInches: 0,
          thresholdInches: 0.5,
          windowStart: "",
          windowEnd: "",
          provider: "open-meteo",
          triggered: false,
          activityCreated: false,
          skippedReason: "below_threshold",
          activity: null,
        };
      },
    },
  });
  assert.deepEqual(rainRan, ["v-active"]);
  assert.equal(rainResults.length, 1);

  const digestRan: string[] = [];
  const digestResults = await runScheduledDigestForAllVineyards(winterMonday, {
    listVineyards: async () => vineyards,
    hasActiveSeason,
    runDigest: async (id) => {
      digestRan.push(id);
      return {
        vineyardId: id,
        vineyardName: "Active Season Vineyard",
        weekStart: "2026-12-07",
        eligible: 1,
        optedOut: 0,
        sent: 1,
        failed: 0,
        skipped: 0,
        alreadyLogged: 0,
        recipients: [],
      };
    },
  });
  assert.deepEqual(digestRan, ["v-active"]);
  assert.equal(digestResults.length, 1);
});

test("api-entrypoint.sh accepts both true and false for DIGEST_CRON_ENABLED and rejects invalid values", (t) => {
  if (process.platform === "win32") {
    t.skip("POSIX shell entrypoint test runs on Linux/macOS");
    return;
  }

  const here = path.dirname(fileURLToPath(import.meta.url));
  const entrypoint = path.resolve(here, "../../../deploy/scripts/api-entrypoint.sh");

  const baseEnv: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    DEPLOY_PROFILE: "production",
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://u:p@db:5432/v",
    JWT_SECRET: "a".repeat(64),
    APP_URL: "https://abidevine.hipfog.com",
    WEB_ORIGIN: "https://abidevine.hipfog.com",
    MAIL_FROM: "Vineyard <noreply@abidevine.hipfog.com>",
    UPLOAD_DIR: "/data/uploads",
    WEATHER_CRON_ENABLED: "true",
    DIGEST_CRON_ENABLED: "true",
    MAIL_TRANSPORT: "resend",
    RESEND_API_KEY: "re_test_key",
  };

  const enabled = spawnSync("sh", [entrypoint, "true"], {
    env: baseEnv,
    encoding: "utf8",
  });
  assert.ifError(enabled.error);
  assert.equal(enabled.status, 0, enabled.stderr);

  const disabled = spawnSync("sh", [entrypoint, "true"], {
    env: { ...baseEnv, DIGEST_CRON_ENABLED: "false", WEATHER_CRON_ENABLED: "false" },
    encoding: "utf8",
  });
  assert.ifError(disabled.error);
  assert.equal(disabled.status, 0, disabled.stderr);

  const invalid = spawnSync("sh", [entrypoint, "true"], {
    env: { ...baseEnv, DIGEST_CRON_ENABLED: "maybe" },
    encoding: "utf8",
  });
  assert.ifError(invalid.error);
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr ?? "", /DIGEST_CRON_ENABLED/);
});
