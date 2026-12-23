import { WEATHER_ALERT_CATEGORY_LABELS } from "@vineyard/shared";
import {
  COLOR,
  FONT,
  RESPONSIVE_CSS,
  WRAP,
} from "../digest/digest.styles.js";
import type { RenderedAlertEmail, WeatherEmailAlert } from "./alerts.types.js";

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function categoryLabel(category: WeatherEmailAlert["category"]): string {
  return WEATHER_ALERT_CATEGORY_LABELS[category] ?? category;
}

export function renderWeatherAlertEmail(input: {
  vineyardName: string;
  alerts: WeatherEmailAlert[];
  appUrl: string;
  generatedAt?: Date;
  test?: boolean;
}): RenderedAlertEmail {
  const name = oneLine(input.vineyardName) || "Vineyard";
  const alerts = input.alerts;
  const base = input.appUrl.replace(/\/+$/, "");
  const tasksUrl = `${base}/tasks?pace=shifts`;
  const prefsUrl = `${base}/settings#notifications`;
  const generated = (input.generatedAt ?? new Date()).toISOString();
  const countLabel =
    alerts.length === 1 ? "1 weather alert" : `${alerts.length} weather alerts`;
  const subject = input.test
    ? `[Test] ${name}: ${countLabel}`
    : `${name}: ${countLabel}`;
  const preheader = alerts
    .slice(0, 3)
    .map((alert) => alert.title)
    .join(" · ");

  const alertRows = alerts
    .map((alert) => {
      const label = categoryLabel(alert.category);
      return `<tr><td style="padding:10px 0 10px 12px;border-left:3px solid ${COLOR.primary};font-family:${FONT};color:${COLOR.ink};${WRAP}">
<div style="font-size:12px;line-height:16px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${COLOR.primary};">${esc(label)} · ${esc(alert.severity)}</div>
<div style="padding-top:4px;font-size:16px;line-height:22px;font-weight:700;${WRAP}">${esc(oneLine(alert.title))}</div>
<div style="padding-top:4px;font-size:14px;line-height:20px;color:${COLOR.muted};${WRAP}">${esc(oneLine(alert.body))}</div>
</td></tr>
<tr><td height="10" style="height:10px;line-height:10px;font-size:1px;">&nbsp;</td></tr>`;
    })
    .join("");

  const html = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(subject)}</title>
<style>${RESPONSIVE_CSS}</style>
</head>
<body bgcolor="${COLOR.page}" style="margin:0;padding:0;width:100%;background-color:${COLOR.page};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${COLOR.page};opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.page}" style="width:100%;background-color:${COLOR.page};">
<tr><td align="center" class="vm-outer" style="padding:24px 8px;">
<table role="presentation" class="vm-card" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.card}" style="width:100%;max-width:600px;background-color:${COLOR.card};border:1px solid ${COLOR.border};border-radius:8px;border-collapse:separate;table-layout:fixed;">
<tr><td class="vm-px" bgcolor="${COLOR.primary}" style="background-color:${COLOR.primary};border-radius:7px 7px 0 0;padding:22px 24px 20px 24px;font-family:${FONT};${WRAP}">
<div style="font-size:13px;line-height:18px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${COLOR.onPrimarySoft};">${input.test ? "Test weather alert" : "Weather alert"}</div>
<div class="vm-h1" style="padding-top:4px;font-size:24px;line-height:30px;font-weight:700;color:${COLOR.onPrimary};${WRAP}">${esc(name)}</div>
<div style="padding-top:4px;font-size:15px;line-height:21px;color:${COLOR.onPrimary};">${esc(countLabel)}</div>
</td></tr>
<tr><td class="vm-px" style="padding:20px 24px 8px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;border-collapse:separate;">
${alertRows || `<tr><td style="font-family:${FONT};font-size:14px;line-height:20px;color:${COLOR.muted};">No weather alerts are active right now.</td></tr>`}
</table>
</td></tr>
<tr><td class="vm-px" align="center" style="padding:24px 24px 28px 24px;border-top:1px solid ${COLOR.border};">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:separate;"><tr>
<td align="center" bgcolor="${COLOR.primary}" style="background-color:${COLOR.primary};border-radius:6px;">
<a href="${esc(tasksUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;border:1px solid ${COLOR.primary};border-radius:6px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:700;color:${COLOR.onPrimary};text-decoration:none;">Review suggested shifts</a>
</td></tr></table>
</td></tr>
</table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;table-layout:fixed;">
<tr><td class="vm-px" style="padding:16px 24px 8px 24px;font-family:${FONT};font-size:12px;line-height:18px;color:${COLOR.muted};${WRAP}">
You're getting this because you manage ${esc(name)} in Vineyard Manager and weather alerts are on for your account.
<a href="${esc(prefsUrl)}" target="_blank" rel="noopener noreferrer" style="color:${COLOR.primary};text-decoration:underline;">Change email preferences</a>.<br>
Generated ${esc(generated)}.<br>
Weather from Open-Meteo. Alerts are derived from the forecast and schedule pace rules and are not official NWS warnings.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const textLines = [
    subject,
    "",
    ...alerts.flatMap((alert) => [
      `[${categoryLabel(alert.category)} · ${alert.severity}] ${alert.title}`,
      `  ${alert.body}`,
      "",
    ]),
    `Review suggested shifts: ${tasksUrl}`,
    `Change email preferences: ${prefsUrl}`,
    "",
  ];

  return { subject, html, text: textLines.join("\n") };
}
