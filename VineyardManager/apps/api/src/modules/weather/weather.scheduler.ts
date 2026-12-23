import { schedule, validate, type ScheduledTask } from "node-cron";
import { config } from "../../config.js";
import { pruneExpiredPasswordResets } from "../auth/account.service.js";
import { runWeatherAlertsForAllVineyards } from "../alerts/alerts.send.js";
import { refreshClimatePaceForActiveVineyards } from "../schedule/climate-pace.service.js";
import { runDailyRainCheckForAllVineyards } from "./weather.service.js";

/** 6:15 AM America/Chicago — odd minute avoids :00/:30 pile-ups. */
export const DAILY_RAIN_CRON = "15 6 * * *";
export const DAILY_RAIN_CRON_TZ = "America/Chicago";

let scheduledTask: ScheduledTask | null = null;

export function startWeatherScheduler(): ScheduledTask | null {
  if (!config.weatherCronEnabled) {
    console.log("[weather] daily rain cron disabled (WEATHER_CRON_ENABLED=false)");
    return null;
  }

  if (!validate(DAILY_RAIN_CRON)) {
    console.error(`[weather] invalid cron expression: ${DAILY_RAIN_CRON}`);
    return null;
  }

  scheduledTask = schedule(
    DAILY_RAIN_CRON,
    async () => {
      console.log("[weather] daily rain check starting for vineyards with an active season");
      try {
        const results = await runDailyRainCheckForAllVineyards();
        if (results.length === 0) {
          console.log("[weather] no vineyards in an active season; daily rain check skipped");
        }
        for (const result of results) {
          console.log(
            `[weather] ${result.vineyardName}: ${result.rainInches} in / ${result.thresholdInches} in -> ` +
              (result.activityCreated
                ? "created watering activity"
                : result.skippedReason ?? "no action"),
          );
        }
      } catch (error) {
        console.error("[weather] daily rain check run failed", error);
      }

      try {
        const paceResults = await refreshClimatePaceForActiveVineyards();
        for (const r of paceResults) {
          if (r.summary) {
            console.log(`[schedule] ${r.vineyardName}: ${r.summary}`);
          }
        }
      } catch (error) {
        console.error("[schedule] daily climate pace refresh failed", error);
      }

      if (!config.alertCronEnabled) {
        console.log("[alerts] weather alert cron disabled (ALERT_CRON_ENABLED=false)");
      } else {
        try {
          const alertResults = await runWeatherAlertsForAllVineyards();
          if (alertResults.length === 0) {
            console.log("[alerts] no vineyards in an active season; weather alerts skipped");
          }
          for (const result of alertResults) {
            console.log(
              `[alerts] ${result.vineyardName}: ${result.alerts.length} alert(s), ` +
                `${result.sent} sent, ${result.failed} failed, ${result.skipped} skipped`,
            );
          }
        } catch (error) {
          console.error("[alerts] daily weather alert run failed", error);
        }
      }

      try {
        const pruned = await pruneExpiredPasswordResets();
        if (pruned > 0) {
          console.log(`[auth] pruned ${pruned} expired password reset token(s)`);
        }
      } catch (error) {
        console.error("[auth] password reset cleanup failed", error);
      }
    },
    {
      timezone: DAILY_RAIN_CRON_TZ,
      name: "daily-rain-check",
      noOverlap: true,
    },
  );

  console.log(
    `[weather] daily rain cron scheduled: "${DAILY_RAIN_CRON}" (${DAILY_RAIN_CRON_TZ}), active-season gated`,
  );
  return scheduledTask;
}

export async function stopWeatherScheduler(): Promise<void> {
  if (scheduledTask) {
    await scheduledTask.destroy();
    scheduledTask = null;
  }
}
