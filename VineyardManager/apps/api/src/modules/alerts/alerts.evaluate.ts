import type {
  SchedulePaceReport,
  SuggestedScheduleShift,
  WeatherAlert,
  WeatherPaceAdvisory,
} from "@vineyard/shared";
import {
  alertSeverityRank,
  type WeatherEmailAlert,
} from "./alerts.types.js";

function dateFromIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return match?.[1] ?? null;
}

function mergeAlert(
  current: WeatherEmailAlert | undefined,
  next: WeatherEmailAlert,
): WeatherEmailAlert {
  if (!current) return next;
  if (next.severityRank > current.severityRank) {
    return {
      ...next,
      body: current.body === next.body ? next.body : `${next.body} ${current.body}`,
    };
  }
  if (next.body && next.body !== current.body && !current.body.includes(next.body)) {
    return { ...current, body: `${current.body} ${next.body}` };
  }
  return current;
}

function fromShift(
  category: WeatherEmailAlert["category"],
  shift: SuggestedScheduleShift,
  eventKey: string,
): WeatherEmailAlert {
  return {
    category,
    eventKey,
    severity: shift.severity,
    severityRank: alertSeverityRank(shift.severity),
    title: shift.title,
    body: shift.reason,
    date: dateFromIso(shift.suggestedDueAt) ?? dateFromIso(shift.currentDueAt),
  };
}

function fromAdvisory(
  category: WeatherEmailAlert["category"],
  advisory: WeatherPaceAdvisory,
  eventKey: string,
): WeatherEmailAlert {
  return {
    category,
    eventKey,
    severity: advisory.severity,
    severityRank: alertSeverityRank(advisory.severity),
    title: advisory.title,
    body: advisory.body,
    date: advisory.suggestedDate,
  };
}

/**
 * Map schedule-pace rules + derived forecast frost into the four email
 * categories that are ON by default. Minor wind, snow, and hail stay off.
 */
export function collectWeatherEmailAlerts(input: {
  pace: Pick<SchedulePaceReport, "suggestedShifts" | "advisories"> | null;
  forecastAlerts: WeatherAlert[];
  asOfDate: string;
}): WeatherEmailAlert[] {
  const byKey = new Map<string, WeatherEmailAlert>();
  const push = (alert: WeatherEmailAlert) => {
    byKey.set(alert.eventKey, mergeAlert(byKey.get(alert.eventKey), alert));
  };

  const shifts = input.pace?.suggestedShifts ?? [];
  const advisories = input.pace?.advisories ?? [];

  for (const shift of shifts) {
    if (shift.category === "frost_watch") {
      const date =
        dateFromIso(shift.suggestedDueAt) ??
        dateFromIso(shift.currentDueAt) ??
        input.asOfDate;
      push(fromShift("frost", shift, `frost:${date}`));
    } else if (shift.category === "spray_window") {
      const date = dateFromIso(shift.currentDueAt) ?? input.asOfDate;
      push(fromShift("sprayWindow", shift, `sprayWindow:${shift.taskId}:${date}`));
    } else if (shift.category === "wet_disease") {
      push(fromShift("wetSpell", shift, `wetSpell:${input.asOfDate}`));
    } else if (shift.category === "dry_spell") {
      push(fromShift("drySpell", shift, `drySpell:${input.asOfDate}`));
    }
  }

  for (const advisory of advisories) {
    if (advisory.category === "frost_watch") {
      const date =
        dateFromIso(advisory.id.replace(/^frost_watch:/, "")) ??
        advisory.suggestedDate ??
        input.asOfDate;
      push(fromAdvisory("frost", advisory, `frost:${date}`));
    } else if (advisory.category === "wet_disease") {
      push(fromAdvisory("wetSpell", advisory, `wetSpell:${input.asOfDate}`));
    } else if (advisory.category === "dry_spell") {
      push(fromAdvisory("drySpell", advisory, `drySpell:${input.asOfDate}`));
    }
  }

  for (const alert of input.forecastAlerts) {
    if (alert.hazard !== "frost") continue;
    const date = dateFromIso(alert.startsAt) ?? input.asOfDate;
    push({
      category: "frost",
      eventKey: `frost:${date}`,
      severity: alert.severity,
      severityRank: alertSeverityRank(alert.severity),
      title: alert.title,
      body: alert.description,
      date,
    });
  }

  const order: WeatherEmailAlert["category"][] = [
    "frost",
    "sprayWindow",
    "wetSpell",
    "drySpell",
  ];
  return [...byKey.values()].sort((a, b) => {
    const cat = order.indexOf(a.category) - order.indexOf(b.category);
    if (cat !== 0) return cat;
    return (a.date ?? "").localeCompare(b.date ?? "");
  });
}

export function shouldSendAfterCooldown(input: {
  lastSentAt: Date | null;
  lastSeverityRank: number | null;
  nextSeverityRank: number;
  asOf: Date;
  cooldownMs?: number;
}): boolean {
  if (!input.lastSentAt) return true;
  const cooldownMs = input.cooldownMs ?? 3 * 24 * 60 * 60 * 1000;
  if (input.asOf.getTime() - input.lastSentAt.getTime() >= cooldownMs) return true;
  return input.nextSeverityRank > (input.lastSeverityRank ?? 0);
}
