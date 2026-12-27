import { schedule, validate, type ScheduledTask } from "node-cron";
import { config } from "../../config.js";
import { prisma } from "../../db/prisma.js";
import { HttpError } from "../../middleware/error-handler.js";
import {
  shouldAutoCloseSeason,
  shouldAutoOpenSeason,
} from "./seasons.rollover.js";
import { autoCloseSeason, autoStartSeason } from "./seasons.service.js";

/** Hourly at :05 so year-end / New Year catch-up stays close to local midnight. */
export const SEASON_AUTO_ROLLOVER_CRON = "5 * * * *";

let scheduledTask: ScheduledTask | null = null;
let startupRun: Promise<void> | null = null;

export type SeasonRolloverVineyard = {
  id: string;
  name: string;
  timezone: string;
  autoRolloverEnabled: boolean;
};

export type SeasonRolloverResult = {
  vineyardId: string;
  vineyardName: string;
  closedYear: number | null;
  openedYear: number | null;
  skippedReason: string | null;
};

export type SeasonRolloverDeps = {
  listVineyards?: () => Promise<SeasonRolloverVineyard[]>;
  loadSeasons?: (vineyardId: string) => Promise<
    Array<{
      id: string;
      year: number;
      status: string;
      reopenedAt: Date | null;
      closedAt: Date | null;
    }>
  >;
  closeSeason?: (
    vineyardId: string,
    seasonId: string,
    now: Date,
  ) => Promise<unknown>;
  startSeason?: (vineyardId: string, now: Date) => Promise<{ season: { year: number } }>;
};

async function defaultListVineyards(): Promise<SeasonRolloverVineyard[]> {
  const rows = await prisma.vineyard.findMany({
    where: { deletedAt: null, autoRolloverEnabled: true },
    select: {
      id: true,
      name: true,
      timezone: true,
      autoRolloverEnabled: true,
    },
  });
  return rows;
}

async function defaultLoadSeasons(vineyardId: string) {
  return prisma.season.findMany({
    where: { vineyardId },
    select: {
      id: true,
      year: true,
      status: true,
      reopenedAt: true,
      closedAt: true,
    },
  });
}

export async function runSeasonAutoRolloverForVineyard(
  vineyard: SeasonRolloverVineyard,
  now: Date,
  deps: SeasonRolloverDeps = {},
): Promise<SeasonRolloverResult> {
  const timeZone = vineyard.timezone || "America/Chicago";
  const loadSeasons = deps.loadSeasons ?? defaultLoadSeasons;
  const closeSeason = deps.closeSeason ?? autoCloseSeason;
  const startSeason = deps.startSeason ?? autoStartSeason;

  if (!vineyard.autoRolloverEnabled) {
    return {
      vineyardId: vineyard.id,
      vineyardName: vineyard.name,
      closedYear: null,
      openedYear: null,
      skippedReason: "vineyard_rollover_disabled",
    };
  }

  let closedYear: number | null = null;
  let openedYear: number | null = null;

  const seasons = await loadSeasons(vineyard.id);
  const active = seasons.find((season) => season.status === "active") ?? null;
  if (
    active &&
    shouldAutoCloseSeason({
      now,
      timeZone,
      seasonYear: active.year,
      seasonStatus: active.status,
      reopenedAt: active.reopenedAt,
    })
  ) {
    try {
      await closeSeason(vineyard.id, active.id, now);
      closedYear = active.year;
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 409)) {
        throw error;
      }
    }
  }

  const afterClose = closedYear != null ? await loadSeasons(vineyard.id) : seasons;
  const stillActive = afterClose.some((season) => season.status === "active");
  const planned = afterClose.find((season) => season.status === "planned") ?? null;
  const lastClosed = afterClose
    .filter((season) => season.status === "closed")
    .sort((a, b) => {
      const aTime = a.closedAt?.getTime() ?? 0;
      const bTime = b.closedAt?.getTime() ?? 0;
      return bTime - aTime || b.year - a.year;
    })[0] ?? null;
  const dormant = !stillActive && lastClosed != null;
  const targetYear = planned
    ? planned.year
    : lastClosed
      ? lastClosed.year + 1
      : null;

  if (
    shouldAutoOpenSeason({
      now,
      timeZone,
      dormant,
      targetYear,
    })
  ) {
    try {
      const started = await startSeason(vineyard.id, now);
      openedYear = started.season.year;
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 409)) {
        throw error;
      }
    }
  }

  return {
    vineyardId: vineyard.id,
    vineyardName: vineyard.name,
    closedYear,
    openedYear,
    skippedReason:
      closedYear == null && openedYear == null ? "nothing_due" : null,
  };
}

export async function runSeasonAutoRolloverForAllVineyards(
  options: {
    now?: Date;
    enabled?: boolean;
    deps?: SeasonRolloverDeps;
  } = {},
): Promise<SeasonRolloverResult[]> {
  const enabled = options.enabled ?? config.seasonAutoRolloverEnabled;
  if (!enabled) return [];

  const now = options.now ?? new Date();
  const listVineyards = options.deps?.listVineyards ?? defaultListVineyards;
  const vineyards = await listVineyards();
  const results: SeasonRolloverResult[] = [];
  for (const vineyard of vineyards) {
    results.push(
      await runSeasonAutoRolloverForVineyard(vineyard, now, options.deps),
    );
  }
  return results;
}

export function startSeasonAutoRolloverScheduler(): ScheduledTask | null {
  if (!config.seasonAutoRolloverEnabled) {
    console.log(
      "[seasons] calendar-year auto rollover disabled (SEASON_AUTO_ROLLOVER_ENABLED is not true)",
    );
    return null;
  }

  if (!validate(SEASON_AUTO_ROLLOVER_CRON)) {
    console.error(
      `[seasons] invalid auto-rollover cron expression: ${SEASON_AUTO_ROLLOVER_CRON}`,
    );
    return null;
  }

  const run = async (reason: "startup" | "hourly") => {
    console.log(`[seasons] calendar-year auto rollover starting (${reason})`);
    try {
      const results = await runSeasonAutoRolloverForAllVineyards();
      if (results.length === 0) {
        console.log("[seasons] no vineyards have automatic rollover enabled");
      }
      for (const result of results) {
        console.log(
          `[seasons] ${result.vineyardName}: closed ${result.closedYear ?? "—"}, opened ${result.openedYear ?? "—"}` +
            (result.skippedReason ? ` (${result.skippedReason})` : ""),
        );
      }
    } catch (error) {
      console.error("[seasons] calendar-year auto rollover failed", error);
    }
  };

  scheduledTask = schedule(
    SEASON_AUTO_ROLLOVER_CRON,
    () => {
      void run("hourly");
    },
    {
      name: "season-auto-rollover",
      noOverlap: true,
    },
  );

  startupRun = run("startup");
  void startupRun;

  console.log(
    `[seasons] calendar-year auto rollover scheduled: "${SEASON_AUTO_ROLLOVER_CRON}" plus startup catch-up`,
  );
  return scheduledTask;
}

export async function stopSeasonAutoRolloverScheduler(): Promise<void> {
  if (scheduledTask) {
    await scheduledTask.destroy();
    scheduledTask = null;
  }
  if (startupRun) {
    await startupRun.catch(() => undefined);
    startupRun = null;
  }
}
