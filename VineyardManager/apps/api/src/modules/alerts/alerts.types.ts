import type { WeatherAlertCategory } from "@vineyard/shared";

export type WeatherEmailAlert = {
  category: WeatherAlertCategory;
  eventKey: string;
  severity: string;
  severityRank: number;
  title: string;
  body: string;
  date: string | null;
};

export type RenderedAlertEmail = {
  subject: string;
  html: string;
  text: string;
};

export const ALERT_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;

export const ALERT_SEVERITY_RANK: Record<string, number> = {
  info: 1,
  minor: 1,
  advisory: 2,
  moderate: 2,
  urgent: 3,
  severe: 3,
  extreme: 4,
};

export function alertSeverityRank(severity: string): number {
  return ALERT_SEVERITY_RANK[severity] ?? 1;
}
