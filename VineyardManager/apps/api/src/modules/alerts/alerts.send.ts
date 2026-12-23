import { Prisma } from "@prisma/client";
import {
  calendarDateInZone,
  wantsWeatherAlertEmail,
  type PublicUser,
  type WeatherAlertCategory,
} from "@vineyard/shared";
import { config } from "../../config.js";
import { prisma } from "../../db/prisma.js";
import {
  isLocalAddress,
  mailErrorMessage,
  sendMail,
} from "../../lib/mailer.js";
import { HttpError } from "../../middleware/error-handler.js";
import { evaluateVineyardSchedulePace } from "../schedule/climate-pace.service.js";
import { getVineyardWeather } from "../weather/weather.service.js";
import { collectWeatherEmailAlerts, shouldSendAfterCooldown } from "./alerts.evaluate.js";
import { renderWeatherAlertEmail } from "./alerts.template.js";
import {
  ALERT_COOLDOWN_MS,
  alertSeverityRank,
  type WeatherEmailAlert,
} from "./alerts.types.js";

const IN_PROGRESS = "in progress";
const LOCAL_SKIP_REASON = "Recipient is a *.local demo address; not sent.";
const NOT_CONFIGURED_REASON = "Mail is not configured (RESEND_API_KEY or SMTP_HOST / SMTP_URL).";
const TEST_MODE_SKIP_REASON =
  "ALERT_MAIL_MODE=test; recipient is not on DIGEST_TEST_RECIPIENTS.";

export type AlertMailMode = "test" | "live";

export type AlertRecipient = {
  id: string;
  email: string;
  role: string;
  notificationPrefs: unknown;
  disabledAt?: Date | null;
  deletedAt?: Date | null;
};

export type ScheduledAlertResult = {
  vineyardId: string;
  vineyardName: string;
  asOfDate: string;
  inactiveSeason?: boolean;
  alerts: WeatherEmailAlert[];
  eligible: number;
  optedOut: number;
  sent: number;
  failed: number;
  skipped: number;
  alreadyLogged: number;
  recipients: Array<{
    userId: string;
    email: string;
    outcome: string;
    categories: WeatherAlertCategory[];
  }>;
};

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
  );
}

export function isAlertRecipientRole(role: string): boolean {
  return role === "power_user" || role === "manager";
}

export function filterAlertRecipients(
  users: AlertRecipient[],
  options: {
    mailMode?: AlertMailMode;
    allowlist?: string[];
    category?: WeatherAlertCategory;
  } = {},
): { eligible: AlertRecipient[]; optedOut: AlertRecipient[] } {
  const mailMode = options.mailMode ?? config.alertMailMode;
  const allowlist = (options.allowlist ?? config.digestTestRecipients).map((v) =>
    v.toLowerCase(),
  );
  const eligible: AlertRecipient[] = [];
  const optedOut: AlertRecipient[] = [];

  for (const user of users) {
    if (user.deletedAt || user.disabledAt) continue;
    if (!isAlertRecipientRole(user.role)) continue;
    if (!wantsWeatherAlertEmail(user.notificationPrefs, options.category)) {
      optedOut.push(user);
      continue;
    }
    if (isLocalAddress(user.email)) {
      optedOut.push(user);
      continue;
    }
    if (mailMode === "test" && !allowlist.includes(user.email.trim().toLowerCase())) {
      optedOut.push(user);
      continue;
    }
    eligible.push(user);
  }

  return { eligible, optedOut };
}

export async function buildWeatherAlertPayload(
  vineyardId: string,
  asOf: Date = new Date(),
  deps?: {
    evaluatePace?: typeof evaluateVineyardSchedulePace;
    getWeather?: typeof getVineyardWeather;
  },
): Promise<{
  vineyardId: string;
  vineyardName: string;
  timeZone: string;
  asOfDate: string;
  alerts: WeatherEmailAlert[];
}> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
    select: { id: true, name: true, timezone: true },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }
  const timeZone = vineyard.timezone || "America/Chicago";
  const asOfDate = calendarDateInZone(asOf, timeZone);
  const evaluatePace = deps?.evaluatePace ?? evaluateVineyardSchedulePace;
  const getWeather = deps?.getWeather ?? getVineyardWeather;

  const [pace, weather] = await Promise.all([
    evaluatePace(vineyardId, { asOf }).catch(() => null),
    getWeather(vineyardId).catch(() => null),
  ]);

  return {
    vineyardId: vineyard.id,
    vineyardName: vineyard.name,
    timeZone,
    asOfDate,
    alerts: collectWeatherEmailAlerts({
      pace,
      forecastAlerts: weather?.alerts ?? [],
      asOfDate,
    }),
  };
}

async function lastCategorySend(
  vineyardId: string,
  userId: string,
  category: string,
): Promise<{ sentAt: Date; severityRank: number } | null> {
  const row = await prisma.alertLog.findFirst({
    where: {
      vineyardId,
      userId,
      category,
      kind: "scheduled",
      status: "sent",
    },
    orderBy: { sentAt: "desc" },
    select: { sentAt: true, severity: true },
  });
  if (!row?.sentAt) return null;
  return { sentAt: row.sentAt, severityRank: alertSeverityRank(row.severity) };
}

export async function runScheduledWeatherAlerts(
  vineyardId: string,
  asOf: Date = new Date(),
  deps?: {
    hasActiveSeason?: (vineyardId: string) => Promise<boolean>;
    listUsers?: () => Promise<AlertRecipient[]>;
    buildPayload?: typeof buildWeatherAlertPayload;
    send?: typeof sendMail;
    mailMode?: AlertMailMode;
    allowlist?: string[];
  },
): Promise<ScheduledAlertResult> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
    select: { id: true, name: true, timezone: true },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }

  const hasActiveSeason =
    deps?.hasActiveSeason ??
    (async (id: string) => {
      const { hasActiveSeason: check } = await import("../seasons/seasons.service.js");
      return check(prisma, id);
    });

  const timeZone = vineyard.timezone || "America/Chicago";
  const asOfDate = calendarDateInZone(asOf, timeZone);

  if (!(await hasActiveSeason(vineyard.id))) {
    return {
      vineyardId: vineyard.id,
      vineyardName: vineyard.name,
      asOfDate,
      inactiveSeason: true,
      alerts: [],
      eligible: 0,
      optedOut: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      alreadyLogged: 0,
      recipients: [],
    };
  }

  const payload = await (deps?.buildPayload ?? buildWeatherAlertPayload)(
    vineyardId,
    asOf,
  );
  const users =
    (await deps?.listUsers?.()) ??
    (await prisma.user.findMany({
      where: { deletedAt: null, disabledAt: null },
      select: {
        id: true,
        email: true,
        role: true,
        notificationPrefs: true,
        disabledAt: true,
        deletedAt: true,
      },
      orderBy: { email: "asc" },
    }));

  const { eligible, optedOut } = filterAlertRecipients(users, {
    mailMode: deps?.mailMode,
    allowlist: deps?.allowlist,
  });

  const result: ScheduledAlertResult = {
    vineyardId: vineyard.id,
    vineyardName: vineyard.name,
    asOfDate,
    alerts: payload.alerts,
    eligible: eligible.length,
    optedOut: optedOut.length,
    sent: 0,
    failed: 0,
    skipped: 0,
    alreadyLogged: 0,
    recipients: [],
  };

  if (payload.alerts.length === 0) {
    return result;
  }

  const send = deps?.send ?? sendMail;

  for (const user of eligible) {
    const dueAlerts: WeatherEmailAlert[] = [];
    for (const alert of payload.alerts) {
      if (!wantsWeatherAlertEmail(user.notificationPrefs, alert.category)) {
        continue;
      }
      const existing = await prisma.alertLog.findFirst({
        where: {
          vineyardId,
          userId: user.id,
          category: alert.category,
          eventKey: alert.eventKey,
          kind: "scheduled",
        },
        select: { id: true, status: true },
      });
      if (existing && existing.status !== "failed") {
        result.alreadyLogged += 1;
        continue;
      }
      const last = await lastCategorySend(vineyardId, user.id, alert.category);
      if (
        !shouldSendAfterCooldown({
          lastSentAt: last?.sentAt ?? null,
          lastSeverityRank: last?.severityRank ?? null,
          nextSeverityRank: alert.severityRank,
          asOf,
          cooldownMs: ALERT_COOLDOWN_MS,
        })
      ) {
        continue;
      }
      dueAlerts.push(alert);
    }

    if (dueAlerts.length === 0) {
      result.recipients.push({
        userId: user.id,
        email: user.email,
        outcome: "nothing_due",
        categories: [],
      });
      continue;
    }

    const rendered = renderWeatherAlertEmail({
      vineyardName: vineyard.name,
      alerts: dueAlerts,
      appUrl: config.appUrl,
      generatedAt: asOf,
    });

    const claimedIds: string[] = [];
    let claimFailed = false;
    for (const alert of dueAlerts) {
      const existing = await prisma.alertLog.findFirst({
        where: {
          vineyardId,
          userId: user.id,
          category: alert.category,
          eventKey: alert.eventKey,
          kind: "scheduled",
        },
        select: { id: true, status: true },
      });
      if (existing && existing.status !== "failed") {
        claimFailed = true;
        break;
      }
      if (existing) {
        await prisma.alertLog.update({
          where: { id: existing.id },
          data: {
            recipientEmail: user.email,
            severity: alert.severity,
            status: "failed",
            error: IN_PROGRESS,
            providerMessageId: null,
            sentAt: null,
          },
        });
        claimedIds.push(existing.id);
      } else {
        try {
          const created = await prisma.alertLog.create({
            data: {
              vineyardId,
              userId: user.id,
              recipientEmail: user.email,
              category: alert.category,
              eventKey: alert.eventKey,
              severity: alert.severity,
              kind: "scheduled",
              status: "failed",
              error: IN_PROGRESS,
            },
            select: { id: true },
          });
          claimedIds.push(created.id);
        } catch (error) {
          if (isUniqueViolation(error)) {
            claimFailed = true;
            break;
          }
          throw error;
        }
      }
    }

    if (claimFailed) {
      result.alreadyLogged += 1;
      result.recipients.push({
        userId: user.id,
        email: user.email,
        outcome: "already_logged",
        categories: dueAlerts.map((alert) => alert.category),
      });
      continue;
    }

    if (isLocalAddress(user.email)) {
      await prisma.alertLog.updateMany({
        where: { id: { in: claimedIds } },
        data: { status: "skipped", error: LOCAL_SKIP_REASON },
      });
      result.skipped += 1;
      result.recipients.push({
        userId: user.id,
        email: user.email,
        outcome: "skipped_local",
        categories: dueAlerts.map((alert) => alert.category),
      });
      continue;
    }

    try {
      const mail = await send({
        to: user.email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      if (!mail.sent) {
        const reason =
          mail.reason === "local_address" ? LOCAL_SKIP_REASON : NOT_CONFIGURED_REASON;
        await prisma.alertLog.updateMany({
          where: { id: { in: claimedIds } },
          data: { status: "failed", error: reason },
        });
        result.failed += 1;
        result.recipients.push({
          userId: user.id,
          email: user.email,
          outcome: "failed",
          categories: dueAlerts.map((alert) => alert.category),
        });
        continue;
      }
      await prisma.alertLog.updateMany({
        where: { id: { in: claimedIds } },
        data: {
          status: "sent",
          error: null,
          providerMessageId: mail.messageId || null,
          sentAt: new Date(),
        },
      });
      result.sent += 1;
      result.recipients.push({
        userId: user.id,
        email: user.email,
        outcome: "sent",
        categories: dueAlerts.map((alert) => alert.category),
      });
    } catch (error) {
      const message = mailErrorMessage(error);
      await prisma.alertLog.updateMany({
        where: { id: { in: claimedIds } },
        data: { status: "failed", error: message },
      });
      result.failed += 1;
      result.recipients.push({
        userId: user.id,
        email: user.email,
        outcome: "failed",
        categories: dueAlerts.map((alert) => alert.category),
      });
      console.error(`[alerts] send failed (user=${user.id}): ${message}`);
    }
  }

  return result;
}

export async function runWeatherAlertsForAllVineyards(
  asOf: Date = new Date(),
  deps?: {
    listVineyards?: () => Promise<Array<{ id: string; name: string }>>;
    hasActiveSeason?: (vineyardId: string) => Promise<boolean>;
    runAlerts?: (
      vineyardId: string,
      date: Date,
    ) => Promise<ScheduledAlertResult>;
  },
): Promise<ScheduledAlertResult[]> {
  const listVineyards =
    deps?.listVineyards ??
    (() =>
      prisma.vineyard.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true },
        orderBy: { createdAt: "asc" },
      }));
  const hasActiveSeason =
    deps?.hasActiveSeason ??
    (async (vineyardId: string) => {
      const { hasActiveSeason: check } = await import("../seasons/seasons.service.js");
      return check(prisma, vineyardId);
    });
  const runAlerts = deps?.runAlerts ?? runScheduledWeatherAlerts;

  const vineyards = await listVineyards();
  const results: ScheduledAlertResult[] = [];
  for (const vineyard of vineyards) {
    try {
      if (!(await hasActiveSeason(vineyard.id))) continue;
      results.push(await runAlerts(vineyard.id, asOf));
    } catch (error) {
      console.error(
        `[alerts] ${vineyard.name}: run failed`,
        mailErrorMessage(error),
      );
    }
  }
  return results;
}

export async function previewWeatherAlertEmail(
  vineyardId: string,
  asOf: Date = new Date(),
): Promise<{
  subject: string;
  html: string;
  text: string;
  alerts: WeatherEmailAlert[];
}> {
  const payload = await buildWeatherAlertPayload(vineyardId, asOf);
  const rendered = renderWeatherAlertEmail({
    vineyardName: payload.vineyardName,
    alerts: payload.alerts,
    appUrl: config.appUrl,
    generatedAt: asOf,
    test: true,
  });
  return { ...rendered, alerts: payload.alerts };
}

export async function sendTestWeatherAlert(input: {
  vineyardId: string;
  caller: PublicUser;
  to?: string;
  asOf?: Date;
  mailMode?: AlertMailMode;
  allowlist?: string[];
}): Promise<{
  to: string;
  subject: string;
  messageId: string;
  logId: string;
  alertCount: number;
}> {
  const to = (input.to ?? input.caller.email).trim();
  const normalized = to.toLowerCase();
  const mailMode = input.mailMode ?? config.alertMailMode;
  const allowlist = (input.allowlist ?? config.digestTestRecipients).map((v) =>
    v.toLowerCase(),
  );

  if (isLocalAddress(normalized)) {
    throw new HttpError(
      400,
      "RECIPIENT_LOCAL",
      `${to} is a *.local demo address and can't receive email. Pass "to" in the body with an address on DIGEST_TEST_RECIPIENTS.`,
    );
  }
  if (mailMode === "test" && !allowlist.includes(normalized)) {
    throw new HttpError(
      400,
      "RECIPIENT_NOT_ALLOWED",
      `${to} is not on DIGEST_TEST_RECIPIENTS. Test alert emails only go to allow-listed addresses.`,
    );
  }

  const asOf = input.asOf ?? new Date();
  const payload = await buildWeatherAlertPayload(input.vineyardId, asOf);
  const alerts =
    payload.alerts.length > 0
      ? payload.alerts
      : [
          {
            category: "frost" as const,
            eventKey: `frost:preview:${payload.asOfDate}`,
            severity: "advisory",
            severityRank: 2,
            title: "No live weather alerts right now",
            body: "This test email confirms weather-alert delivery. Live alerts appear here when frost, spray, wet-spell, or dry-spell rules fire.",
            date: payload.asOfDate,
          },
        ];
  const rendered = renderWeatherAlertEmail({
    vineyardName: payload.vineyardName,
    alerts,
    appUrl: config.appUrl,
    generatedAt: asOf,
    test: true,
  });

  const base = {
    vineyardId: input.vineyardId,
    userId: input.caller.id,
    recipientEmail: to,
    category: alerts[0]?.category ?? "frost",
    eventKey: `test:${payload.asOfDate}:${Date.now()}`,
    severity: alerts[0]?.severity ?? "advisory",
    kind: "test" as const,
  };

  let failure: string;
  try {
    const mail = await sendMail({
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
    if (mail.sent) {
      const log = await prisma.alertLog.create({
        data: {
          ...base,
          status: "sent",
          providerMessageId: mail.messageId || null,
          sentAt: new Date(),
        },
        select: { id: true },
      });
      return {
        to,
        subject: rendered.subject,
        messageId: mail.messageId,
        logId: log.id,
        alertCount: alerts.length,
      };
    }
    failure = mail.reason === "local_address" ? LOCAL_SKIP_REASON : NOT_CONFIGURED_REASON;
  } catch (error) {
    failure = mailErrorMessage(error);
    console.error(`[alerts] test send failed (caller=${input.caller.id}): ${failure}`);
  }

  const log = await prisma.alertLog.create({
    data: { ...base, status: "failed", error: failure },
    select: { id: true },
  });
  throw new HttpError(
    502,
    "MAIL_SEND_FAILED",
    `The test weather alert could not be sent (${failure}). Logged as AlertLog ${log.id}.`,
  );
}

export { TEST_MODE_SKIP_REASON };
