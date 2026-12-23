export const USER_ROLES = ["power_user", "manager", "viewer"] as const;

export const USER_ROLE_LABELS: Record<(typeof USER_ROLES)[number], string> = {
  power_user: "Power user",
  manager: "Manager",
  viewer: "Viewer",
};

export const VINE_STATUSES = ["active", "replaced", "removed"] as const;

export const ROW_STATUSES = [
  "active",
  "fallow",
  "replanting",
  "retired",
] as const;

export const ACTIVITY_TYPES = [
  "pruning",
  "watering",
  "fertilization",
  "pest_prevention",
  "weed_prevention",
  "harvest",
  "health_observation",
  "vine_replacement",
  "winterization",
  "other",
] as const;

export const ACTIVITY_SCOPES = [
  "vineyard",
  "block",
  "row",
  "variety",
  "vine",
] as const;

export const ACTIVITY_SOURCES = ["manual", "ai_suggested", "imported", "weather"] as const;

export const ACTIVITY_TYPE_LABELS: Record<
  (typeof ACTIVITY_TYPES)[number],
  string
> = {
  pruning: "Pruning",
  watering: "Watering",
  fertilization: "Fertilization",
  pest_prevention: "Pest prevention",
  weed_prevention: "Weed prevention",
  harvest: "Harvest",
  health_observation: "Health observation",
  vine_replacement: "Vine replacement",
  winterization: "Winterization",
  other: "Other",
};

export const HEALTH_COLORS = ["green", "yellow", "orange", "red"] as const;

export const HEALTH_SCORE_DEFAULTS = {
  greenMin: 80,
  yellowMin: 70,
  orangeMin: 60,
} as const;

/** Historical daily rain-check default (inches) used when a vineyard has no stored threshold. */
export const RAIN_THRESHOLD_DEFAULT_INCHES = 0.5;
export const RAIN_THRESHOLD_MIN_INCHES = 0.1;
export const RAIN_THRESHOLD_MAX_INCHES = 3.0;

/** Weather-alert email categories that are ON unless the user opts out. */
export const WEATHER_ALERT_CATEGORIES = [
  "frost",
  "sprayWindow",
  "wetSpell",
  "drySpell",
] as const;

export const WEATHER_ALERT_CATEGORY_LABELS: Record<
  (typeof WEATHER_ALERT_CATEGORIES)[number],
  string
> = {
  frost: "Frost watch",
  sprayWindow: "Spray window",
  wetSpell: "Wet-spell disease watch",
  drySpell: "Dry-spell watering",
};

export const TASK_TYPES = ["maintenance", "weather", "health_summary"] as const;

export const TASK_STATUSES = [
  "pending",
  "sent",
  "acknowledged",
  "dismissed",
] as const;

export const TASK_STATUS_LABELS: Record<(typeof TASK_STATUSES)[number], string> =
  {
    pending: "Not started",
    sent: "In progress",
    acknowledged: "Complete",
    dismissed: "Dismissed",
  };

/** Task statuses that still count as open work (health + Dashboard). */
export const OPEN_TASK_STATUSES = ["pending", "sent"] as const;

/** Closed status applied when a row delete dismisses its open tasks. */
export const ROW_DELETE_DISMISSED_TASK_STATUS = "dismissed" as const;

/** What DELETE /rows/:id does with the row's open tasks. Default "keep". */
export const ROW_DELETE_OPEN_TASK_ACTIONS = ["keep", "dismiss"] as const;

export const TASK_TYPE_LABELS: Record<(typeof TASK_TYPES)[number], string> = {
  maintenance: "Maintenance",
  weather: "Weather",
  health_summary: "Health summary",
};

export const WATERING_METHODS = [
  "drip",
  "flooding",
  "hose",
  "sprinkler",
  "rainfall",
] as const;

export const HARVEST_CONDITIONS = [
  "best",
  "better",
  "good",
  "pest_damage",
  "unusable",
] as const;

export const YIELD_UNITS = [
  "lb",
  "kg",
  "lug",
  "bin",
  "flat",
  "bushel",
  "other",
] as const;

export const YIELD_UNIT_LABELS: Record<(typeof YIELD_UNITS)[number], string> = {
  lb: "Pounds (lb)",
  kg: "Kilograms (kg)",
  lug: "Lug",
  bin: "Bin",
  flat: "Flat",
  bushel: "Bushel",
  other: "Other",
};

export const METRICS_PERIODS = ["month", "quarter", "year"] as const;

export const METRICS_PERIOD_LABELS: Record<
  (typeof METRICS_PERIODS)[number],
  string
> = {
  month: "Month",
  quarter: "Quarter",
  year: "Year",
};

export const METRICS_SCOPES = ["vineyard", "row", "variety"] as const;

export const METRICS_SCOPE_LABELS: Record<
  (typeof METRICS_SCOPES)[number],
  string
> = {
  vineyard: "Vineyard",
  row: "Row",
  variety: "Variety",
};


export const WEATHER_HAZARDS = [
  "hail",
  "wind",
  "tornado",
  "rain",
  "snow",
  "frost",
  "drought",
] as const;

export const WEATHER_HAZARD_LABELS: Record<
  (typeof WEATHER_HAZARDS)[number],
  string
> = {
  hail: "Hail",
  wind: "Wind",
  tornado: "Tornado",
  rain: "Rain",
  snow: "Snow",
  frost: "Frost",
  drought: "Drought",
};

export const WEATHER_ALERT_SEVERITIES = [
  "minor",
  "moderate",
  "severe",
  "extreme",
] as const;

export const WEATHER_ALERT_SOURCES = ["nws", "open-meteo", "derived"] as const;

export const SEASON_STATUSES = ["legacy", "active", "planned", "closed"] as const;

export const VARIETY_HARVEST_TIMINGS = ["early", "mid", "late"] as const;

export const VARIETY_BUD_BREAK_TIMINGS = ["early", "mid", "late"] as const;

export const VARIETY_TRAITS = [
  "tight_clusters",
  "high_vigor",
  "cold_tender",
] as const;

export const VARIETY_BUD_BREAK_TIMING_LABELS: Record<
  (typeof VARIETY_BUD_BREAK_TIMINGS)[number],
  string
> = {
  early: "Early",
  mid: "Mid",
  late: "Late",
};

export const VARIETY_TRAIT_LABELS: Record<
  (typeof VARIETY_TRAITS)[number],
  string
> = {
  tight_clusters: "Tight clusters (bunch-rot watch)",
  high_vigor: "High vigor (shoot thinning)",
  cold_tender: "Cold-tender (priority winterize)",
};

export const VARIETY_TRAIT_SHORT_LABELS: Record<
  (typeof VARIETY_TRAITS)[number],
  string
> = {
  tight_clusters: "Tight clusters",
  high_vigor: "High vigor",
  cold_tender: "Cold-tender",
};

export const CALENDAR_STAGES = [
  "dormant",
  "bud_break",
  "bloom",
  "bloom_to_veraison",
  "veraison",
  "harvest",
  "post_harvest",
] as const;

export const TASK_SCHEDULE_ANCHOR_TYPES = [
  "milestone_gdd",
  "after_task",
  "cadence",
  "weather_rule",
  "manual_fixed",
] as const;

export const API_PREFIX = "/api/v1";

export function formatYield(amount: number, unit: (typeof YIELD_UNITS)[number]): string {
  const formatted = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
  }).format(amount);
  return `${formatted} ${unit}`;
}

export function formatRowLength(feet: number, inches: number): string {
  return `${feet} ft ${inches} in`;
}

export function healthColorFromScore(
  score: number,
  thresholds: {
    greenMin: number;
    yellowMin: number;
    orangeMin: number;
  } = HEALTH_SCORE_DEFAULTS,
): (typeof HEALTH_COLORS)[number] {
  if (score >= thresholds.greenMin) return "green";
  if (score >= thresholds.yellowMin) return "yellow";
  if (score >= thresholds.orangeMin) return "orange";
  return "red";
}
