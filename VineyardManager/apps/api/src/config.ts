import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Load apps/api/.env before reading process.env. Previously only Prisma loaded
 * it (after this module was evaluated), so SMTP_* / DIGEST_* were never seen.
 * Existing process env vars win (loadEnvFile does not override them).
 */
const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) {
  try {
    process.loadEnvFile(envFile);
  } catch (error) {
    console.warn("[config] could not load .env", error instanceof Error ? error.message : error);
  }
}

/** Local-dev default only. Set JWT_SECRET in the environment for any real deployment. */
const DEV_JWT_SECRET = "vineyard-dev-jwt-secret-not-for-production";

const isProduction = process.env.NODE_ENV === "production";
const isTest = process.env.NODE_ENV === "test";

if (isProduction) {
  const rawSecret = process.env.JWT_SECRET?.trim() ?? "";
  if (rawSecret.length < 32 || rawSecret === DEV_JWT_SECRET) {
    throw new Error(
      "JWT_SECRET must be set to a strong random string (at least 32 characters) in production.",
    );
  }
}

/** Positive integer milliseconds. Invalid, zero, and negative values fall back to 10 seconds. */
function parseMailTimeoutMs(value: string | undefined): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) return 10_000;
  return parsed;
}

export const config = {
  port: Number(process.env.PORT ?? 3001),
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:5173",
  jwtSecret: process.env.JWT_SECRET ?? DEV_JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d",
  sessionCookieName: "vm_session",
  /** Local-dev default: apps/api/uploads (gitignored). Set UPLOAD_DIR to override. */
  uploadDir: path.resolve(process.env.UPLOAD_DIR ?? "uploads"),
  isProduction,
  isTest,
  /** Rate limiting is on everywhere except NODE_ENV=test unless RATE_LIMIT_ENABLED=true. */
  rateLimitEnabled:
    (process.env.RATE_LIMIT_ENABLED ?? (isTest ? "false" : "true")).toLowerCase() !== "false",
  appUrl: (process.env.APP_URL ?? "http://localhost:5173").replace(/\/$/, ""),
  mailFrom: process.env.MAIL_FROM ?? "Vineyard Manager <noreply@localhost>",
  smtpUrl: process.env.SMTP_URL?.trim() || "",
  smtpHost: process.env.SMTP_HOST?.trim() || "",
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  /** Port 465 = implicit TLS. */
  smtpSecure: Number(process.env.SMTP_PORT ?? 587) === 465,
  smtpUser: process.env.SMTP_USER ?? "",
  smtpPass: process.env.SMTP_PASS ?? "",
  /** "resend" or "smtp". Anything else behaves as smtp. */
  mailTransport: (process.env.MAIL_TRANSPORT ?? "smtp").trim().toLowerCase(),
  resendApiKey: process.env.RESEND_API_KEY?.trim() || "",
  mailTimeoutMs: parseMailTimeoutMs(process.env.MAIL_TIMEOUT_MS),
  /** Daily Open-Meteo rain check at 6:15 AM America/Chicago (runs only during an active season). Set WEATHER_CRON_ENABLED=false to disable. */
  weatherCronEnabled: (process.env.WEATHER_CRON_ENABLED ?? "true").toLowerCase() !== "false",
  /**
   * Automatic calendar-year season rollover. Defaults OFF so production stays
   * safe until explicitly enabled. Missing env must not fail startup.
   */
  seasonAutoRolloverEnabled:
    (process.env.SEASON_AUTO_ROLLOVER_ENABLED ?? "false").toLowerCase() === "true",
  /** Weekly digest cron (Mon 6:30 AM America/Chicago; runs only during an active season). Set DIGEST_CRON_ENABLED=false to disable. */
  digestCronEnabled: (process.env.DIGEST_CRON_ENABLED ?? "true").toLowerCase() !== "false",
  /**
   * Weather / frost alert emails after the daily rain check + climate pace refresh.
   * Defaults OFF so production stays safe until explicitly enabled.
   * Also requires WEATHER_CRON_ENABLED and an active season.
   */
  alertCronEnabled: (process.env.ALERT_CRON_ENABLED ?? "false").toLowerCase() === "true",
  /**
   * Alert email mode: "test" (default) sends only to DIGEST_TEST_RECIPIENTS;
   * "live" sends to opted-in Managers & Power Users.
   */
  alertMailMode:
    (process.env.ALERT_MAIL_MODE ?? "test").trim().toLowerCase() === "live"
      ? ("live" as const)
      : ("test" as const),
  /** Allowlist for POST /digest/send-test (lowercased). Empty = nobody. */
  digestTestRecipients: (process.env.DIGEST_TEST_RECIPIENTS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
  /** Season Summary email mode: "test" (default, filters to DIGEST_TEST_RECIPIENTS) or "live" (D-09). */
  seasonSummaryMailMode:
    (process.env.SEASON_SUMMARY_MAIL_MODE ?? "test").trim().toLowerCase() === "live"
      ? ("live" as const)
      : ("test" as const),
  /** In-process drain for season_summary_mails (off in tests so tests call dispatcher directly). */
  seasonSummaryMailWorkerEnabled:
    (
      process.env.SEASON_SUMMARY_MAIL_WORKER_ENABLED ??
      (isTest ? "false" : "true")
    ).toLowerCase() !== "false",
  /** Optional xAI API key for live grape variety web research (modules/assistant). When unset, falls back to built-in university catalog. */
  xaiApiKey: process.env.XAI_API_KEY?.trim() || "",
  xaiModel: process.env.XAI_MODEL?.trim() || "grok-4-1-fast",
  xaiBaseUrl: (process.env.XAI_BASE_URL?.trim() || "https://api.x.ai/v1").replace(
    /\/+$/,
    "",
  ),
  xaiTimeoutMs: (() => {
    const parsed = Number(process.env.XAI_TIMEOUT_MS);
    return Number.isInteger(parsed) && parsed >= 1000 && parsed <= 60_000
      ? parsed
      : 25_000;
  })(),
};
