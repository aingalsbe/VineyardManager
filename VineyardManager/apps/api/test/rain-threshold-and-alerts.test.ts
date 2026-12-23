import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mergeNotificationPrefs,
  updateVineyardSchema,
  wantsWeatherAlertEmail,
  type SchedulePaceReport,
  type WeatherAlert,
} from "@vineyard/shared";
import { requireSetup } from "../src/modules/auth/auth.middleware.js";
import {
  collectWeatherEmailAlerts,
  shouldSendAfterCooldown,
} from "../src/modules/alerts/alerts.evaluate.js";
import { renderWeatherAlertEmail } from "../src/modules/alerts/alerts.template.js";
import {
  filterAlertRecipients,
  runWeatherAlertsForAllVineyards,
  sendTestWeatherAlert,
} from "../src/modules/alerts/alerts.send.js";
import { resolveRainThresholdInches } from "../src/modules/weather/weather.service.js";
import { HttpError } from "../src/middleware/error-handler.js";

const emptyPace = (
  overrides: Partial<SchedulePaceReport> = {},
): SchedulePaceReport => ({
  seasonId: "season",
  year: 2026,
  available: true,
  unavailableReason: null,
  climatePace: null,
  suggestedShifts: [],
  advisories: [],
  deadbandDays: 3,
  ...overrides,
});

test("rain threshold schema accepts 0.1–3.0 and rejects out-of-range values", () => {
  assert.equal(
    updateVineyardSchema.safeParse({ rainThresholdInches: 0.1 }).success,
    true,
  );
  assert.equal(
    updateVineyardSchema.safeParse({ rainThresholdInches: 0.5 }).success,
    true,
  );
  assert.equal(
    updateVineyardSchema.safeParse({ rainThresholdInches: 3 }).success,
    true,
  );
  assert.equal(
    updateVineyardSchema.safeParse({ rainThresholdInches: 0.09 }).success,
    false,
  );
  assert.equal(
    updateVineyardSchema.safeParse({ rainThresholdInches: 3.1 }).success,
    false,
  );
  assert.equal(
    updateVineyardSchema.safeParse({ rainThresholdInches: true }).success,
    false,
  );
  assert.equal(
    updateVineyardSchema.safeParse({ rainThresholdInches: [0.5] }).success,
    false,
  );
  assert.equal(
    updateVineyardSchema.safeParse({ rainThresholdInches: "0.5" }).success,
    false,
  );
});

test("rain threshold override falls back to 0.5 when unset or invalid", () => {
  assert.equal(resolveRainThresholdInches(null), 0.5);
  assert.equal(resolveRainThresholdInches(undefined), 0.5);
  assert.equal(resolveRainThresholdInches(0), 0.5);
  assert.equal(resolveRainThresholdInches(1.25), 1.25);
  assert.equal(resolveRainThresholdInches({ toString: () => "0.75" }), 0.75);
});

test("PATCH rain threshold is Power User / requireSetup only", async () => {
  const forbidden = await new Promise<HttpError | null>((resolve) => {
    requireSetup(
      { user: { id: "m", email: "mgr@example.test", displayName: "M", role: "manager", disabledAt: null } } as never,
      {} as never,
      (err?: unknown) => resolve((err as HttpError) ?? null),
    );
  });
  assert.ok(forbidden);
  assert.equal(forbidden.status, 403);

  const allowed = await new Promise<unknown>((resolve) => {
    requireSetup(
      { user: { id: "p", email: "owner@example.test", displayName: "P", role: "power_user", disabledAt: null } } as never,
      {} as never,
      (err?: unknown) => resolve(err ?? "ok"),
    );
  });
  assert.equal(allowed, "ok");
});

test("alert rule: frost from schedule pace and forecast ≤32°F", () => {
  const pace = emptyPace({
    advisories: [
      {
        id: "frost_watch:2026-04-12",
        category: "frost_watch",
        severity: "urgent",
        title: "Post-bud-break frost watch",
        body: "Overnight low of 30°F forecast after bud break.",
        suggestedDate: "2026-04-11",
        relatedActivityType: "health_observation",
      },
    ],
  });
  const forecast: WeatherAlert[] = [
    {
      id: "derived-frost-2026-04-12-min",
      hazard: "frost",
      severity: "moderate",
      title: "Frost risk",
      description: "Forecast low 31°F on 2026-04-12.",
      startsAt: "2026-04-12T00:00:00.000Z",
      endsAt: "2026-04-12T23:59:59.000Z",
      source: "derived",
    },
    {
      id: "derived-wind",
      hazard: "wind",
      severity: "minor",
      title: "High wind",
      description: "Minor wind",
      startsAt: "2026-04-12T00:00:00.000Z",
      endsAt: "2026-04-12T23:59:59.000Z",
      source: "derived",
    },
  ];
  const alerts = collectWeatherEmailAlerts({
    pace,
    forecastAlerts: forecast,
    asOfDate: "2026-04-11",
  });
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]?.category, "frost");
  assert.equal(alerts[0]?.eventKey, "frost:2026-04-12");
  assert.equal(alerts[0]?.severity, "urgent");
});

test("alert rule: spray window, wet spell, and dry spell", () => {
  const pace = emptyPace({
    suggestedShifts: [
      {
        id: "spray_window:task-1",
        category: "spray_window",
        severity: "advisory",
        taskId: "11111111-1111-4111-8111-111111111111",
        templateKey: "pest_pass",
        title: "Pest spray",
        currentDueAt: "2026-06-10T17:00:00.000Z",
        suggestedDueAt: "2026-06-12T17:00:00.000Z",
        deltaDays: 2,
        reason: "Rain forecast on spray day",
      },
      {
        id: "wet_disease:task-2",
        category: "wet_disease",
        severity: "advisory",
        taskId: "22222222-2222-4222-8222-222222222222",
        templateKey: "pest_pass",
        title: "Canopy spray",
        currentDueAt: "2026-06-18T17:00:00.000Z",
        suggestedDueAt: "2026-06-12T17:00:00.000Z",
        deltaDays: -6,
        reason: "Wet spell raises mildew pressure",
      },
    ],
    advisories: [
      {
        id: "dry_spell:2026-06-10",
        category: "dry_spell",
        severity: "advisory",
        title: "Dry-spell soil moisture check",
        body: "Less than 0.1 in of rain over the past 7 days.",
        suggestedDate: "2026-06-11",
        relatedActivityType: "watering",
      },
    ],
  });
  const alerts = collectWeatherEmailAlerts({
    pace,
    forecastAlerts: [],
    asOfDate: "2026-06-10",
  });
  assert.deepEqual(
    alerts.map((alert) => alert.category).sort(),
    ["drySpell", "sprayWindow", "wetSpell"],
  );
});

test("combined email formatting includes every due alert and pace=shifts CTA", () => {
  const rendered = renderWeatherAlertEmail({
    vineyardName: "Abide in the Vine Vineyard",
    appUrl: "https://abidevine.hipfog.com",
    alerts: [
      {
        category: "frost",
        eventKey: "frost:2026-04-12",
        severity: "urgent",
        severityRank: 3,
        title: "Frost watch",
        body: "Low 30°F after bud break.",
        date: "2026-04-12",
      },
      {
        category: "drySpell",
        eventKey: "drySpell:2026-04-12",
        severity: "advisory",
        severityRank: 2,
        title: "Dry-spell watering",
        body: "Check soil moisture.",
        date: "2026-04-12",
      },
    ],
  });
  assert.match(rendered.subject, /2 weather alerts/);
  assert.match(rendered.html, /Frost watch/);
  assert.match(rendered.html, /Dry-spell watering/);
  assert.match(rendered.html, /\/tasks\?pace=shifts/);
  assert.match(rendered.text, /Review suggested shifts/);
  assert.match(rendered.html, /role="presentation"/);
});

test("3-day cooldown suppresses repeats unless severity escalates", () => {
  const asOf = new Date("2026-06-10T12:00:00.000Z");
  const twoDaysAgo = new Date("2026-06-08T12:00:00.000Z");
  const fourDaysAgo = new Date("2026-06-06T12:00:00.000Z");
  assert.equal(
    shouldSendAfterCooldown({
      lastSentAt: twoDaysAgo,
      lastSeverityRank: 2,
      nextSeverityRank: 2,
      asOf,
    }),
    false,
  );
  assert.equal(
    shouldSendAfterCooldown({
      lastSentAt: twoDaysAgo,
      lastSeverityRank: 2,
      nextSeverityRank: 3,
      asOf,
    }),
    true,
  );
  assert.equal(
    shouldSendAfterCooldown({
      lastSentAt: fourDaysAgo,
      lastSeverityRank: 3,
      nextSeverityRank: 2,
      asOf,
    }),
    true,
  );
});

test("dedupe event keys stay stable for the same frost day", () => {
  const first = collectWeatherEmailAlerts({
    pace: emptyPace(),
    forecastAlerts: [
      {
        id: "a",
        hazard: "frost",
        severity: "moderate",
        title: "Frost risk",
        description: "Low 32°F",
        startsAt: "2026-04-12T00:00:00.000Z",
        endsAt: "2026-04-12T23:59:59.000Z",
        source: "derived",
      },
    ],
    asOfDate: "2026-04-11",
  });
  const second = collectWeatherEmailAlerts({
    pace: emptyPace(),
    forecastAlerts: [
      {
        id: "b",
        hazard: "frost",
        severity: "severe",
        title: "Frost risk",
        description: "Low 27°F",
        startsAt: "2026-04-12T00:00:00.000Z",
        endsAt: "2026-04-12T23:59:59.000Z",
        source: "derived",
      },
    ],
    asOfDate: "2026-04-12",
  });
  assert.equal(first[0]?.eventKey, "frost:2026-04-12");
  assert.equal(second[0]?.eventKey, first[0]?.eventKey);
});

test("role, opt-out, and .local filtering for weather alerts", () => {
  const users = [
    {
      id: "1",
      email: "owner@example.test",
      role: "power_user",
      notificationPrefs: {},
    },
    {
      id: "2",
      email: "mgr@example.test",
      role: "manager",
      notificationPrefs: { weatherAlerts: false },
    },
    {
      id: "3",
      email: "viewer@example.test",
      role: "viewer",
      notificationPrefs: {},
    },
    {
      id: "4",
      email: "demo@vineyard.local",
      role: "manager",
      notificationPrefs: {},
    },
    {
      id: "5",
      email: "frost-off@example.test",
      role: "manager",
      notificationPrefs: { weatherAlertCategories: { frost: false } },
    },
  ];
  const live = filterAlertRecipients(users, { mailMode: "live" });
  assert.deepEqual(
    live.eligible.map((user) => user.email).sort(),
    ["frost-off@example.test", "owner@example.test"],
  );
  assert.equal(wantsWeatherAlertEmail(users[4]?.notificationPrefs, "frost"), false);
  assert.equal(wantsWeatherAlertEmail(users[4]?.notificationPrefs, "drySpell"), true);
});

test("test alert send rejects non-allowlisted recipients even when ALERT_MAIL_MODE=live", async () => {
  await assert.rejects(
    () =>
      sendTestWeatherAlert({
        vineyardId: "11111111-1111-4111-8111-111111111111",
        caller: {
          id: "p",
          email: "owner@example.test",
          displayName: "P",
          role: "power_user",
          disabledAt: null,
        },
        to: "outsider@example.test",
        mailMode: "live",
        allowlist: ["allow@example.test"],
      }),
    (error: unknown) => {
      assert.ok(error instanceof HttpError);
      assert.equal(error.status, 400);
      assert.equal(error.code, "RECIPIENT_NOT_ALLOWED");
      return true;
    },
  );
});

test("ALERT_MAIL_MODE=test allowlist gating", () => {
  const users = [
    {
      id: "1",
      email: "allow@example.test",
      role: "power_user",
      notificationPrefs: {},
    },
    {
      id: "2",
      email: "other@example.test",
      role: "manager",
      notificationPrefs: {},
    },
  ];
  const gated = filterAlertRecipients(users, {
    mailMode: "test",
    allowlist: ["allow@example.test"],
  });
  assert.deepEqual(
    gated.eligible.map((user) => user.email),
    ["allow@example.test"],
  );
});

test("dormant-season vineyards are skipped by the alert runner", async () => {
  const ran: string[] = [];
  const results = await runWeatherAlertsForAllVineyards(new Date("2026-12-07T12:00:00.000Z"), {
    listVineyards: async () => [
      { id: "v-active", name: "Active" },
      { id: "v-dormant", name: "Dormant" },
    ],
    hasActiveSeason: async (id) => id === "v-active",
    runAlerts: async (id) => {
      ran.push(id);
      return {
        vineyardId: id,
        vineyardName: "Active",
        asOfDate: "2026-12-07",
        alerts: [],
        eligible: 0,
        optedOut: 0,
        sent: 0,
        failed: 0,
        skipped: 0,
        alreadyLogged: 0,
        recipients: [],
      };
    },
  });
  assert.deepEqual(ran, ["v-active"]);
  assert.equal(results.length, 1);
});

test("notification prefs merge keeps weather alert defaults and unknown keys", () => {
  const merged = mergeNotificationPrefs(
    { customKeep: true, weatherAlertCategories: { frost: false } },
    { weatherAlerts: true, weatherAlertCategories: { drySpell: false } },
  );
  assert.equal(merged.weatherAlerts, true);
  assert.equal(merged.weatherAlertCategories.frost, false);
  assert.equal(merged.weatherAlertCategories.drySpell, false);
  assert.equal(merged.weatherAlertCategories.sprayWindow, true);
  assert.equal(merged.customKeep, true);
});
