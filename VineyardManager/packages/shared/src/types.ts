import type {
  ACTIVITY_SCOPES,
  ACTIVITY_SOURCES,
  ACTIVITY_TYPES,
  HARVEST_CONDITIONS,
  HEALTH_COLORS,
  TASK_STATUSES,
  TASK_TYPES,
  USER_ROLES,
  ROW_STATUSES,
  VINE_STATUSES,
  WATERING_METHODS,
  YIELD_UNITS,
  METRICS_PERIODS,
  METRICS_SCOPES,
  ROW_DELETE_OPEN_TASK_ACTIONS,
  WEATHER_ALERT_CATEGORIES,
  WEATHER_ALERT_SEVERITIES,
  WEATHER_ALERT_SOURCES,
  WEATHER_HAZARDS,
} from "./constants.js";
import type { CalendarStage, TaskScheduleMeta } from "./seasons.js";
import type { VarietyProfiles } from "./variety-rules.js";

export type UserRole = (typeof USER_ROLES)[number];
export type WeatherAlertCategory = (typeof WEATHER_ALERT_CATEGORIES)[number];
export type VineStatus = (typeof VINE_STATUSES)[number];
export type RowStatus = (typeof ROW_STATUSES)[number];
export type ActivityType = (typeof ACTIVITY_TYPES)[number];
export type ActivityScope = (typeof ACTIVITY_SCOPES)[number];
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];
export type HealthColor = (typeof HEALTH_COLORS)[number];
export type TaskType = (typeof TASK_TYPES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type WateringMethod = (typeof WATERING_METHODS)[number];
export type HarvestCondition = (typeof HARVEST_CONDITIONS)[number];
export type YieldUnit = (typeof YIELD_UNITS)[number];
export type MetricsPeriod = (typeof METRICS_PERIODS)[number];
export type MetricsScope = (typeof METRICS_SCOPES)[number];

export interface Audited {
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface User extends Audited {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  notificationPrefs: NotificationPrefs;
  disabledAt?: string | null;
}

/** Auth serializer shape. Never includes passwordHash. */
export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  disabledAt: string | null;
}

export interface AuthSession {
  token: string;
  user: PublicUser;
}

export interface WeatherAlertCategoryPrefs {
  frost?: boolean;
  sprayWindow?: boolean;
  wetSpell?: boolean;
  drySpell?: boolean;
}

export interface NotificationPrefs {
  /** Master switch for all email (including the weekly digest). */
  emailEnabled: boolean;
  /** Weekly digest opt-out. Missing = true (opted in). */
  weeklyDigest?: boolean;
  /** Weather / frost alert emails. Missing = true (opted in). */
  weatherAlerts?: boolean;
  /** Per-category weather alert toggles. Missing keys default to on. */
  weatherAlertCategories?: WeatherAlertCategoryPrefs;
  pushEnabled: boolean;
  frequency: "weekly" | "as_needed" | "daily";
}

export interface HealthThresholds {
  greenMin: number;
  yellowMin: number;
  orangeMin: number;
}

export interface Vineyard extends Audited {
  id: string;
  ownerId: string;
  name: string;
  address: string;
  lat?: number | null;
  lng?: number | null;
  timezone: string;
  healthThresholds: HealthThresholds;
  /** Daily rain-check auto-watering threshold in inches. */
  rainThresholdInches: number;
  /** When true, automatic calendar-year season rollover may run for this vineyard. */
  autoRolloverEnabled: boolean;
  varietyCatalog: string[];
  varietyHarvestTags?: Record<string, "early" | "mid" | "late">;
  varietyProfiles?: VarietyProfiles;
  hasLogo: boolean;
  rowLayout: RowLayout | null;
}

export interface RowLayout {
  version: 1;
  rows: RowLayoutPlacement[];
}

export interface RowLayoutPlacement {
  rowId: string;
  x: number;
  y: number;
  rotationDeg: number;
}

export interface Block extends Audited {
  id: string;
  vineyardId: string;
  code: string;
  name: string;
  notes?: string | null;
}

export interface VarietyCharacteristics {
  waterNeeds?: string;
  pruningWindow?: string;
  pestSusceptibility?: string[];
  typicalHarvestMonth?: number;
}

export interface Variety extends Audited {
  id: string;
  vineyardId: string;
  name: string;
  source: "manual" | "auto_lookup";
  characteristics: VarietyCharacteristics;
}

export interface Row extends Audited {
  id: string;
  vineyardId: string;
  code: string;
  name: string;
  variety: string;
  lengthFeet: number;
  lengthInches: number;
  vineCount: number;
  plantedYear: number;
  status: RowStatus;
  notes?: string | null;
  preDeleteCode?: string | null;
  preDeleteStatus?: RowStatus | null;
}

export interface Harvest extends Audited {
  id: string;
  rowId: string;
  vineyardId: string;
  seasonId?: string | null;
  seasonStatus?: "legacy" | "active" | "planned" | "closed" | null;
  harvestedAt: string;
  yieldAmount: number;
  yieldUnit: YieldUnit;
  notes?: string | null;
  crew?: string | null;
  row?: RowRef | null;
}

export interface Vine extends Audited {
  id: string;
  rowId: string;
  position: number;
  varietyId: string;
  plantedAt?: string | null;
  status: VineStatus;
  notes?: string | null;
}

export interface Activity extends Audited {
  id: string;
  vineyardId: string;
  seasonId?: string | null;
  seasonStatus?: "legacy" | "active" | "planned" | "closed" | null;
  rowId?: string | null;
  scopeType: ActivityScope;
  scopeId: string;
  activityType: ActivityType;
  performedAt: string;
  performedBy?: string | null;
  performedByDisplayName?: string | null;
  details: ActivityDetails;
  source: ActivitySource;
  hasPhoto: boolean;
  photoContentType?: string | null;
  row?: RowRef | null;
}

export type ActivityDetails =
  | WateringDetails
  | FertilizationDetails
  | PestPreventionDetails
  | WeedPreventionDetails
  | HarvestDetails
  | ObservationDetails
  | Record<string, unknown>;

export interface WateringDetails {
  durationMin?: number;
  method: WateringMethod;
  volumeGal?: number;
  rainInches?: number;
  windowStart?: string;
  windowEnd?: string;
  provider?: string;
  checkDate?: string;
  notes?: string;
}

export interface FertilizationDetails {
  product: string;
  amountPerVine: number;
  unit: string;
}

export interface PestPreventionDetails {
  method: "spray" | "dust" | "proximity";
  targetPests: string[];
  product?: string;
  amountPerVine?: number;
}

export interface WeedPreventionDetails {
  method: "spray" | "dust" | "manual";
  product?: string;
}

export interface HarvestDetails {
  weightLb: number;
  condition: HarvestCondition;
}

export interface ObservationDetails {
  pests: string[];
  damage: string[];
  notes: string;
}

export interface HealthSnapshot {
  id: string;
  vineyardId?: string | null;
  blockId?: string | null;
  rowId?: string | null;
  vineId?: string | null;
  score: number;
  color: HealthColor;
  reasons: HealthReason[];
  calculatedAt: string;
  calculatedBy: "rule_engine" | "ai_assistant";
}

export interface HealthReason {
  code: string;
  message: string;
  severity: HealthColor;
}

export interface HealthScoreRowInput {
  id: string;
  code: string;
  name: string;
  status: RowStatus;
}

export interface HealthScoreTaskInput {
  id: string;
  rowId?: string | null;
  title: string;
  dueAt: string;
  status: TaskStatus;
}

export interface HealthScoreActivityInput {
  id: string;
  rowId?: string | null;
  scopeType: ActivityScope;
  activityType: ActivityType;
  performedAt: string;
  details?: Record<string, unknown> | null;
  source?: ActivitySource | string | null;
}

export interface RowHealth {
  rowId: string;
  code: string;
  name: string;
  score: number;
  color: HealthColor;
  reasons: HealthReason[];
}

export interface VineyardHealth {
  vineyardId: string;
  asOf: string;
  dormant?: boolean;
  dormantSince?: string | null;
  overall: {
    score: number;
    color: HealthColor;
    reasons: HealthReason[];
  };
  rows: RowHealth[];
}

export interface MetricsPoint {
  date: string;
  score: number;
  color: HealthColor;
}

export interface MetricsRowHealth {
  rowId: string;
  code: string;
  name: string;
  variety: string;
  score: number;
  color: HealthColor;
  series: MetricsPoint[];
}

export interface MetricsVarietyHealth {
  variety: string;
  rowCodes: string[];
  score: number;
  color: HealthColor;
  series: MetricsPoint[];
}

export interface HarvestYearAmount {
  year: number;
  amount: number;
}

export interface HarvestRowMetrics {
  rowId: string;
  code: string;
  name: string;
  variety: string;
  total: number;
  byYear: HarvestYearAmount[];
}

export interface HarvestVarietyMetrics {
  variety: string;
  rowCodes: string[];
  total: number;
  byYear: HarvestYearAmount[];
}

export interface HarvestYearBreakdown {
  year: number;
  total: number;
  byRow: Array<{ rowId: string; code: string; amount: number }>;
  byVariety: Array<{ variety: string; amount: number }>;
}

export interface ActivityTypeCount {
  activityType: ActivityType;
  count: number;
}

export interface ActivitySeriesPoint {
  date: string;
  activityType: ActivityType;
  count: number;
}

export interface ActivityRowMetrics {
  rowId: string;
  code: string;
  name: string;
  byType: ActivityTypeCount[];
  series: ActivitySeriesPoint[];
}

export interface ActivityVarietyMetrics {
  variety: string;
  rowCodes: string[];
  byType: ActivityTypeCount[];
  series: ActivitySeriesPoint[];
}

export interface VineyardMetrics {
  vineyardId: string;
  asOf: string;
  period: MetricsPeriod;
  range: { start: string; end: string };
  health: {
    current: {
      score: number;
      color: HealthColor;
      reasons: HealthReason[];
    };
    series: MetricsPoint[];
    rows: MetricsRowHealth[];
    varieties: MetricsVarietyHealth[];
  };
  harvests: {
    unit: "lb";
    currentTotal: number;
    priorTotal: number;
    skippedNonLb: number;
    years: HarvestYearBreakdown[];
    byRow: HarvestRowMetrics[];
    byVariety: HarvestVarietyMetrics[];
  };
  activities: {
    byType: ActivityTypeCount[];
    series: ActivitySeriesPoint[];
    byRow: ActivityRowMetrics[];
    byVariety: ActivityVarietyMetrics[];
    /** Vineyard-scope watering split: weather-logged vs everything else. */
    wateringBySource: { weather: number; manual: number };
  };
}

/** Embedded row ref on tasks. `deletedAt` set when the row was removed. */
export interface RowRef {
  id: string;
  code: string;
  name: string;
  deletedAt?: string | null;
}

export type RowDeleteOpenTasksAction = (typeof ROW_DELETE_OPEN_TASK_ACTIONS)[number];

export interface RowDeleteCounts {
  /**
   * Live (not soft-deleted) records only, matching the Tasks / Harvests / Log work
   * pages. Soft vs hard mode is decided separately and also counts soft-deleted
   * history, so mode can be "soft" while every count is 0.
   */
  tasks: number;
  /** Live tasks with status pending | sent. */
  openTasks: number;
  harvests: number;
  activities: number;
}

export interface RowDeleteOpenTask {
  id: string;
  title: string;
  /** YYYY-MM-DD in the vineyard time zone. */
  dueDate: string;
  status: TaskStatus;
}

/** GET /vineyards/:vid/rows/:rowId/delete-preview */
export interface RowDeletePreview {
  rowId: string;
  code: string;
  mode: "soft" | "hard";
  counts: RowDeleteCounts;
  openTasks: RowDeleteOpenTask[];
  /** Identical to the message DELETE returns. */
  message: string;
}

/** DELETE /vineyards/:vid/rows/:rowId */
export interface RowDeleteResult {
  id: string;
  mode: "soft" | "hard";
  message: string;
  openTasks: RowDeleteOpenTasksAction;
  dismissedTaskCount: number;
  counts: RowDeleteCounts;
  /** Present on soft delete. */
  row?: Row;
}

export interface ScheduledTask extends Audited {
  id: string;
  vineyardId: string;
  seasonId?: string | null;
  seasonStatus?: "legacy" | "active" | "planned" | "closed" | null;
  templateKey?: string | null;
  rowId?: string | null;
  userId?: string | null;
  type: TaskType;
  title: string;
  body: string;
  dueAt: string;
  status: TaskStatus;
  relatedActivityType?: ActivityType | null;
  stage?: CalendarStage | null;
  variety?: string | null;
  scheduleMeta?: TaskScheduleMeta | null;
  row?: RowRef | null;
}


export type WeatherHazard = (typeof WEATHER_HAZARDS)[number];
export type WeatherAlertSeverity = (typeof WEATHER_ALERT_SEVERITIES)[number];
export type WeatherAlertSource = (typeof WEATHER_ALERT_SOURCES)[number];

export interface WeatherCurrent {
  observedAt: string;
  tempF: number;
  feelsLikeF: number | null;
  humidityPct: number | null;
  precipInches: number | null;
  windMph: number | null;
  windGustMph: number | null;
  weatherCode: number;
  summary: string;
}

export interface WeatherDaily {
  date: string;
  tempMaxF: number;
  tempMinF: number;
  precipInches: number;
  precipProbabilityPct: number | null;
  windMphMax: number | null;
  weatherCode: number;
  summary: string;
}

export interface WeatherAlert {
  id: string;
  hazard: WeatherHazard;
  severity: WeatherAlertSeverity;
  title: string;
  description: string;
  startsAt: string | null;
  endsAt: string | null;
  source: WeatherAlertSource;
}

/** GET /vineyards/:vid/weather — current + 7-day + alerts */
export interface VineyardWeather {
  vineyardId: string;
  timeZone: string;
  lat: number;
  lng: number;
  geocoded: boolean;
  provider: "open-meteo";
  fetchedAt: string;
  cached: boolean;
  cacheExpiresAt: string;
  current: WeatherCurrent;
  daily: WeatherDaily[];
  alerts: WeatherAlert[];
}

export interface WeatherHistoryDay {
  date: string;
  precipInches: number;
  tempMaxF: number | null;
  tempMinF: number | null;
  windMphMax: number | null;
}

/** GET /vineyards/:vid/weather/history */
export interface VineyardWeatherHistory {
  vineyardId: string;
  timeZone: string;
  provider: "open-meteo";
  fetchedAt: string;
  cached: boolean;
  cacheExpiresAt: string;
  days: WeatherHistoryDay[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}
