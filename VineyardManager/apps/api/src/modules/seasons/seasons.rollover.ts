import { calendarDateInZone } from "@vineyard/shared";

export type LocalDateTimeParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

const PARTS_CACHE = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = PARTS_CACHE.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  PARTS_CACHE.set(timeZone, formatter);
  return formatter;
}

/** Local calendar date + clock parts in the vineyard timezone. */
export function localDateTimeParts(
  date: Date,
  timeZone: string,
): LocalDateTimeParts {
  const parts = getPartsFormatter(timeZone).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = parts.find((part) => part.type === type)?.value;
    return Number(value);
  };
  let hour = read("hour");
  if (hour === 24) hour = 0;
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour,
    minute: read("minute"),
  };
}

function isOnOrAfterYearEndCutoff(
  parts: LocalDateTimeParts,
  seasonYear: number,
): boolean {
  if (parts.year > seasonYear) return true;
  if (parts.year < seasonYear) return false;
  if (parts.month < 12 || (parts.month === 12 && parts.day < 31)) return false;
  if (parts.month === 12 && parts.day === 31) {
    return parts.hour > 23 || (parts.hour === 23 && parts.minute >= 55);
  }
  return false;
}

/**
 * Auto-close when local time is on/after Dec 31 23:55 of the season year
 * (or later, for catch-up) and the season was not manually reopened after
 * that cutoff.
 */
export function shouldAutoCloseSeason(input: {
  now: Date;
  timeZone: string;
  seasonYear: number;
  seasonStatus: string;
  reopenedAt: Date | null;
}): boolean {
  if (input.seasonStatus !== "active") return false;
  const local = localDateTimeParts(input.now, input.timeZone);
  if (input.seasonYear > local.year) return false;
  if (!isOnOrAfterYearEndCutoff(local, input.seasonYear)) return false;
  if (input.reopenedAt) {
    const reopened = localDateTimeParts(input.reopenedAt, input.timeZone);
    if (isOnOrAfterYearEndCutoff(reopened, input.seasonYear)) return false;
  }
  return true;
}

/**
 * Auto-open on/after Jan 1 of the target year while the vineyard is dormant.
 * Target year is the planned season year, else last closed year + 1.
 */
export function shouldAutoOpenSeason(input: {
  now: Date;
  timeZone: string;
  dormant: boolean;
  targetYear: number | null;
}): boolean {
  if (!input.dormant || input.targetYear == null) return false;
  const localYear = Number(calendarDateInZone(input.now, input.timeZone).slice(0, 4));
  return input.targetYear <= localYear;
}

/** Keep existing planned-season tasks; otherwise seed the default calendar. */
export function shouldSeedDefaultCalendarOnAutoOpen(
  existingTaskCount: number,
): boolean {
  return existingTaskCount <= 0;
}
