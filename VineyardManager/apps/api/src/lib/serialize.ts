import type { Activity, Harvest, Row, Season, Task, User, Vineyard } from "@prisma/client";
import {
  calendarStageSchema,
  computeReopenableUntil,
  observedMilestoneSchema,
  rowLayoutSchema,
  seasonClimatePaceSchema,
  taskScheduleMetaSchema,
  varietyHarvestTagsSchema,
  varietyProfilesSchema,
  type Activity as ActivityDto,
  type ActivityScope,
  type ActivitySource,
  type CalendarStage,
  type Harvest as HarvestDto,
  type ObservedMilestone,
  type PublicUser,
  type Row as RowDto,
  type RowLayout,
  type ScheduledTask,
  type SeasonClimatePace,
  type SeasonDto,
  type SeasonStatus,
  type SeasonSummary,
  type TaskScheduleMeta,
  type VarietyHarvestTags,
  type VarietyProfiles,
  type Vineyard as VineyardDto,
} from "@vineyard/shared";

function decimalToNumber(value: { toString(): string } | null): number | null {
  if (value == null) return null;
  return Number(value.toString());
}

function parseRowLayout(value: unknown): RowLayout | null {
  const parsed = rowLayoutSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function parseVarietyCatalog(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0,
  );
}

export function parseVarietyHarvestTags(value: unknown): VarietyHarvestTags {
  const parsed = varietyHarvestTagsSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

export function parseVarietyProfiles(value: unknown): VarietyProfiles {
  const parsed = varietyProfilesSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}

export function parseCalendarStage(value: unknown): CalendarStage | null {
  const parsed = calendarStageSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseTaskScheduleMeta(value: unknown): TaskScheduleMeta | null {
  if (value == null) return null;
  const parsed = taskScheduleMetaSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function serializePublicUser(
  user: Pick<User, "id" | "email" | "displayName" | "role" | "disabledAt">,
): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    disabledAt: user.disabledAt?.toISOString() ?? null,
  };
}

export function serializeVineyard(row: Vineyard): VineyardDto {
  return {
    id: row.id,
    ownerId: row.ownerId,
    name: row.name,
    address: row.address,
    lat: decimalToNumber(row.lat),
    lng: decimalToNumber(row.lng),
    timezone: row.timezone,
    healthThresholds:
      row.healthThresholds as unknown as VineyardDto["healthThresholds"],
    rainThresholdInches: decimalToNumber(row.rainThresholdInches) ?? 0.5,
    autoRolloverEnabled: Boolean(row.autoRolloverEnabled),
    varietyCatalog: parseVarietyCatalog(row.varietyCatalog),
    varietyHarvestTags: parseVarietyHarvestTags(row.varietyHarvestTags),
    varietyProfiles: parseVarietyProfiles(row.varietyProfiles),
    hasLogo: Boolean(row.logoPath),
    rowLayout: parseRowLayout(row.rowLayout),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
  };
}

export function serializeRow(record: Row): RowDto {
  return {
    id: record.id,
    vineyardId: record.vineyardId,
    code: record.code,
    name: record.name,
    variety: record.variety,
    lengthFeet: record.lengthFeet,
    lengthInches: record.lengthInches,
    vineCount: record.vineCount,
    plantedYear: record.plantedYear,
    status: record.status,
    notes: record.notes,
    preDeleteCode: record.preDeleteCode ?? null,
    preDeleteStatus: record.preDeleteStatus ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    deletedAt: record.deletedAt?.toISOString() ?? null,
  };
}

type RowRefRecord = {
  id: string;
  code: string;
  name: string;
  deletedAt?: Date | null;
};

type SeasonStatusRef = {
  status: SeasonStatus;
};

/** Embedded row ref; deletedAt is null unless the row was removed. */
function serializeRowRef(row: RowRefRecord | null | undefined) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    deletedAt: row.deletedAt?.toISOString() ?? null,
  };
}

export function serializeTask(
  record: Task & {
    row?: RowRefRecord | null;
    season?: SeasonStatusRef | null;
  },
): ScheduledTask {
  return {
    id: record.id,
    vineyardId: record.vineyardId,
    seasonId: record.seasonId ?? null,
    ...(record.season !== undefined
      ? { seasonStatus: record.season?.status ?? null }
      : {}),
    templateKey: record.templateKey ?? null,
    rowId: record.rowId,
    userId: record.userId,
    type: record.type,
    title: record.title,
    body: record.body,
    dueAt: record.dueAt.toISOString(),
    status: record.status,
    relatedActivityType: record.relatedActivityType,
    stage: parseCalendarStage(record.stage),
    variety: record.variety ?? null,
    scheduleMeta: parseTaskScheduleMeta(record.scheduleMeta),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    deletedAt: record.deletedAt?.toISOString() ?? null,
    row: serializeRowRef(record.row),
  };
}

export function serializeHarvest(
  record: Harvest & {
    row?: RowRefRecord | null;
    season?: SeasonStatusRef | null;
  },
): HarvestDto {
  return {
    id: record.id,
    rowId: record.rowId,
    vineyardId: record.vineyardId,
    seasonId: record.seasonId ?? null,
    ...(record.season !== undefined
      ? { seasonStatus: record.season?.status ?? null }
      : {}),
    harvestedAt: record.harvestedAt.toISOString(),
    yieldAmount: Number(record.yieldAmount.toString()),
    yieldUnit: record.yieldUnit,
    notes: record.notes,
    crew: record.crew,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    deletedAt: record.deletedAt?.toISOString() ?? null,
    row: serializeRowRef(record.row),
  };
}

export function serializeActivity(
  record: Activity & {
    row?: RowRefRecord | null;
    season?: SeasonStatusRef | null;
  },
  performedByDisplayName?: string | null,
): ActivityDto {
  return {
    id: record.id,
    vineyardId: record.vineyardId,
    seasonId: record.seasonId ?? null,
    ...(record.season !== undefined
      ? { seasonStatus: record.season?.status ?? null }
      : {}),
    rowId: record.rowId,
    scopeType: record.scopeType as ActivityScope,
    scopeId: record.scopeId,
    activityType: record.activityType,
    performedAt: record.performedAt.toISOString(),
    performedBy: record.performedBy,
    performedByDisplayName: performedByDisplayName ?? null,
    details: record.details as ActivityDto["details"],
    source: record.source as ActivitySource,
    hasPhoto: Boolean(record.photoPath),
    photoContentType: record.photoContentType ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    deletedAt: record.deletedAt?.toISOString() ?? null,
    row: serializeRowRef(record.row),
  };
}

function parseSummary(value: unknown): SeasonSummary | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as SeasonSummary;
}

function parseSummaryHistory(value: unknown): SeasonSummary[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is SeasonSummary =>
      Boolean(entry) && typeof entry === "object" && !Array.isArray(entry),
  );
}

function parseClimatePace(value: unknown): SeasonClimatePace | null {
  if (value == null) return null;
  const parsed = seasonClimatePaceSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseSeasonMilestones(value: unknown): ObservedMilestone[] {
  if (!Array.isArray(value)) return [];
  const items: ObservedMilestone[] = [];
  for (const entry of value) {
    const parsed = observedMilestoneSchema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
  }
  return items.sort(
    (a, b) =>
      a.observedDate.localeCompare(b.observedDate) ||
      a.milestone.localeCompare(b.milestone),
  );
}

export function serializeSeason(
  record: Season,
  options: { includeSummary?: boolean } = {},
): SeasonDto {
  const summary = parseSummary(record.summary);
  const summaryHistory = parseSummaryHistory(record.summaryHistory);
  const hasSummary = summary !== null || summaryHistory.length > 0;
  return {
    id: record.id,
    vineyardId: record.vineyardId,
    year: record.year,
    status: record.status,
    startedAt: record.startedAt?.toISOString() ?? null,
    closedAt: record.closedAt?.toISOString() ?? null,
    reopenedAt: record.reopenedAt?.toISOString() ?? null,
    startedBy: record.startedBy ?? null,
    closedBy: record.closedBy ?? null,
    closeVersion: record.closeVersion,
    reopenableUntil:
      record.status === "closed" ? computeReopenableUntil(record.closedAt) : null,
    hasSummary,
    climatePace: parseClimatePace(record.climatePace),
    milestones: parseSeasonMilestones(record.milestones),
    ...(options.includeSummary
      ? {
          summary: summary ?? summaryHistory[summaryHistory.length - 1] ?? null,
          summaryHistory,
        }
      : {}),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
