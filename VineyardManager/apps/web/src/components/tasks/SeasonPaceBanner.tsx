import { useCallback, useEffect, useState } from "react";
import {
  PHENOLOGY_MILESTONE_SHORT_LABELS,
  WEATHER_SHIFT_CATEGORY_LABELS,
  formatShortMonthDay,
  isoDateInZone,
  type ObservedMilestone,
  type PhenologyMilestone,
  type RecordMilestoneResult,
  type SchedulePaceReport,
  type SeasonMilestonesResponse,
  type SuggestedScheduleShift,
  type TaskAdjustment,
  type WeatherPaceAdvisory,
} from "@vineyard/shared";
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  CloudSun,
  Plus,
  RefreshCw,
  ThermometerSun,
  X,
} from "lucide-react";
import { MilestoneLogDialog } from "@/components/tasks/MilestoneLogDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  ApiError,
  applyScheduleShifts,
  createTask,
  deleteMilestone,
  getSchedulePace,
  getSeasonMilestones,
} from "@/lib/api";
import { formatShortDate } from "@/lib/format";

function paceBadgeStyle(status: "ahead" | "on_pace" | "behind"): string {
  if (status === "ahead") {
    return "border-amber-700/30 bg-amber-50 text-amber-900";
  }
  if (status === "behind") {
    return "border-sky-700/30 bg-sky-50 text-sky-900";
  }
  return "border-emerald-700/30 bg-emerald-50 text-emerald-900";
}

function paceBadgeText(
  paceDays: number,
  status: "ahead" | "on_pace" | "behind",
): string {
  if (status === "ahead") return `${paceDays}d ahead`;
  if (status === "behind") return `${Math.abs(paceDays)}d behind`;
  return "On pace";
}

function formatGdd(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(
    Math.round(value),
  );
}

export function SeasonPaceBanner({
  vineyardId,
  timeZone,
  varieties = [],
  canOperate,
  refreshKey = 0,
  openSuggestedShifts = false,
  milestoneRequest = null,
  onDataLoaded,
  onShiftsApplied,
  onAdvisoryTaskCreated,
  onMilestoneRecorded,
}: {
  vineyardId: string;
  timeZone: string;
  varieties?: string[];
  canOperate: boolean;
  /** Increment to trigger a background re-check after task edits/completions. */
  refreshKey?: number;
  /** When true (e.g. /tasks?pace=shifts), scroll the suggested-shifts panel into view. */
  openSuggestedShifts?: boolean;
  /** Optional external request (e.g., from SeasonTimelineView stage header) to open MilestoneLogDialog. */
  milestoneRequest?: {
    kind: PhenologyMilestone;
    variety?: string | null;
    nonce: number;
  } | null;
  onDataLoaded?: (data: {
    report: SchedulePaceReport | null;
    milestones: SeasonMilestonesResponse | null;
  }) => void;
  onShiftsApplied: (adjustments: TaskAdjustment[]) => Promise<void> | void;
  onAdvisoryTaskCreated: (title: string) => Promise<void> | void;
  onMilestoneRecorded?: (result: RecordMilestoneResult) => Promise<void> | void;
}) {
  const [report, setReport] = useState<SchedulePaceReport | null>(null);
  const [milestonesData, setMilestonesData] =
    useState<SeasonMilestonesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [applying, setApplying] = useState(false);
  const [addingAdvisoryId, setAddingAdvisoryId] = useState<string | null>(null);
  const [removingMilestoneId, setRemovingMilestoneId] = useState<string | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);

  const [milestoneDialogOpen, setMilestoneDialogOpen] = useState(false);
  const [milestoneInitialKind, setMilestoneInitialKind] =
    useState<PhenologyMilestone>("bud_break");
  const [milestoneInitialVariety, setMilestoneInitialVariety] = useState<
    string | null
  >(null);

  const loadPace = useCallback(
    async (opts: { silent?: boolean; signal?: AbortSignal } = {}) => {
      if (opts.silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [paceRes, msRes] = await Promise.all([
          getSchedulePace(vineyardId, opts.signal),
          getSeasonMilestones(vineyardId, opts.signal).catch(() => null),
        ]);
        if (opts.signal?.aborted) return;
        setReport(paceRes);
        setMilestonesData(msRes);
        setSelectedIds(new Set(paceRes.suggestedShifts.map((s) => s.id)));
      } catch (err) {
        if (opts.signal?.aborted) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not check season weather pace.",
        );
      } finally {
        if (!opts.signal?.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [vineyardId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadPace({ silent: refreshKey > 0, signal: controller.signal });
    return () => controller.abort();
  }, [loadPace, refreshKey]);

  useEffect(() => {
    onDataLoaded?.({ report, milestones: milestonesData });
  }, [onDataLoaded, report, milestonesData]);

  useEffect(() => {
    if (!milestoneRequest) return;
    setMilestoneInitialKind(milestoneRequest.kind);
    setMilestoneInitialVariety(milestoneRequest.variety ?? null);
    setMilestoneDialogOpen(true);
  }, [milestoneRequest]);

  useEffect(() => {
    if (!openSuggestedShifts || loading || !report) return;
    const target =
      document.getElementById("suggested-shifts") ??
      document.getElementById("season-pace-banner");
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [openSuggestedShifts, loading, report]);

  const toggleShift = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handleApplyShifts = async () => {
    if (!report) return;
    const chosen = report.suggestedShifts.filter((s) => selectedIds.has(s.id));
    if (chosen.length === 0) return;

    setApplying(true);
    setActionError(null);
    try {
      const result = await applyScheduleShifts(
        vineyardId,
        chosen.map((s) => ({
          taskId: s.taskId,
          newDueAt: s.suggestedDueAt,
          reason: s.reason,
        })),
      );
      await onShiftsApplied(result.adjustments);
      await loadPace({ silent: true });
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Could not apply suggested schedule shifts.",
      );
    } finally {
      setApplying(false);
    }
  };

  const handleAddAdvisoryTask = async (advisory: WeatherPaceAdvisory) => {
    setAddingAdvisoryId(advisory.id);
    setActionError(null);
    try {
      await createTask(vineyardId, {
        rowId: null,
        type: "weather",
        title: advisory.title,
        body: advisory.body,
        dueAt: advisory.suggestedDate,
        status: "pending",
        relatedActivityType: advisory.relatedActivityType,
        variety: advisory.variety ?? null,
      });
      await onAdvisoryTaskCreated(advisory.title);
      await loadPace({ silent: true });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not add weather task.",
      );
    } finally {
      setAddingAdvisoryId(null);
    }
  };

  const handleRemoveMilestone = async (entry: ObservedMilestone) => {
    setRemovingMilestoneId(entry.id);
    setActionError(null);
    try {
      const updated = await deleteMilestone(vineyardId, entry.id);
      setMilestonesData((prev) =>
        prev ? { ...prev, milestones: updated.milestones } : prev,
      );
      await loadPace({ silent: true });
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : "Could not remove observed milestone.",
      );
    } finally {
      setRemovingMilestoneId(null);
    }
  };

  const openRecordMilestone = (kind: PhenologyMilestone = "bud_break") => {
    setMilestoneInitialKind(kind);
    setMilestoneInitialVariety(null);
    setMilestoneDialogOpen(true);
  };

  if (loading && !report) {
    return (
      <Card
        id="season-pace-banner"
        className="mb-5 min-h-20 animate-pulse bg-card/70 p-4"
        aria-busy="true"
      >
        <p className="sr-only">Loading season weather pace</p>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="mb-5 flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <p className="text-muted">{error}</p>
        <Button
          type="button"
          variant="outline"
          size="smTouch"
          onClick={() => void loadPace({ silent: false })}
        >
          Try again
        </Button>
      </Card>
    );
  }

  const observed = milestonesData?.milestones ?? [];
  const prevYear = milestonesData?.previousYear ?? null;
  const prevObserved = milestonesData?.previousYearMilestones ?? [];

  if (!report || !report.available || !report.climatePace) {
    if (!canOperate && observed.length === 0) return null;
    const yearLabel = milestonesData?.year ?? report?.year ?? new Date().getFullYear();
    return (
      <Card className="mb-5 space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
              <CalendarCheck2 className="size-3.5" />
              {yearLabel} Field Milestones
            </span>
            <p className="mt-0.5 text-sm text-muted">
              Record observed bud break, bloom, veraison, or dormancy dates to anchor your schedule.
            </p>
          </div>
          {canOperate ? (
            <Button
              type="button"
              variant="outline"
              size="smTouch"
              onClick={() => openRecordMilestone("bud_break")}
            >
              <CalendarCheck2 className="mr-1.5 size-3.5 text-primary" />
              Record milestone
            </Button>
          ) : null}
        </div>
        {observed.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {observed.map((entry) => (
              <span
                key={entry.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/25 bg-emerald-50/80 px-2.5 py-1 text-xs font-medium text-emerald-950"
              >
                <CheckCircle2 className="size-3 text-emerald-700" />
                <span>
                  {entry.variety ? `${entry.variety} · ` : ""}
                  {PHENOLOGY_MILESTONE_SHORT_LABELS[entry.milestone]} ·{" "}
                  {formatShortDate(entry.observedDate)}
                </span>
                {canOperate ? (
                  <button
                    type="button"
                    aria-label={`Remove ${entry.variety ?? "vineyard"} ${PHENOLOGY_MILESTONE_SHORT_LABELS[entry.milestone]} observation`}
                    disabled={removingMilestoneId === entry.id}
                    onClick={() => void handleRemoveMilestone(entry)}
                    className="ml-0.5 rounded-full p-0.5 text-emerald-800/70 hover:bg-emerald-200/60 hover:text-emerald-950 disabled:opacity-50"
                    title="Remove observation"
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </span>
            ))}
          </div>
        ) : null}
        {actionError ? (
          <p className="text-sm font-medium text-health-red" role="alert">
            {actionError}
          </p>
        ) : null}
        <MilestoneLogDialog
          open={milestoneDialogOpen}
          vineyardId={vineyardId}
          timeZone={timeZone}
          varieties={varieties}
          initialMilestone={milestoneInitialKind}
          initialVariety={milestoneInitialVariety}
          onClose={() => setMilestoneDialogOpen(false)}
          onSaved={async (result) => {
            setMilestonesData((prev) =>
              prev
                ? { ...prev, milestones: result.milestones }
                : {
                    seasonId: result.seasonId,
                    year: result.year,
                    milestones: result.milestones,
                    previousYear: null,
                    previousYearMilestones: [],
                  },
            );
            if (onMilestoneRecorded) await onMilestoneRecorded(result);
            await loadPace({ silent: true });
          }}
        />
      </Card>
    );
  }

  const pace = report.climatePace;

  const findVineyardObserved = (kind: PhenologyMilestone) =>
    observed.find((m) => m.milestone === kind && !m.variety) ??
    observed.find((m) => m.milestone === kind) ??
    null;
  const findPrevYearObserved = (kind: PhenologyMilestone) =>
    prevObserved.find((m) => m.milestone === kind && !m.variety) ??
    prevObserved.find((m) => m.milestone === kind) ??
    null;

  const obsBud = findVineyardObserved("bud_break");
  const obsBloom = findVineyardObserved("bloom");
  const obsVeraison = findVineyardObserved("veraison");
  const obsHarvest = findVineyardObserved("first_harvest");

  const prevBud = findPrevYearObserved("bud_break");
  const prevBloom = findPrevYearObserved("bloom");
  const prevVeraison = findPrevYearObserved("veraison");
  const prevHarvest = findPrevYearObserved("first_harvest");

  const selectedShifts = report.suggestedShifts.filter((s) =>
    selectedIds.has(s.id),
  );
  const aprWindowActive = Number(pace.asOfDate.slice(5, 7)) >= 4;
  const ytdGdd = aprWindowActive ? pace.gddYtdApr1 : pace.gddYtdJan1;
  const normalGdd = aprWindowActive ? pace.normalGddApr1 : pace.normalGddJan1;
  const gddWindowLabel = aprWindowActive ? "since Apr 1" : "since Jan 1";

  return (
    <Card id="season-pace-banner" className="mb-5 space-y-4 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
              <ThermometerSun className="size-3.5" />
              {report.year} Season Weather Pace
            </span>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${paceBadgeStyle(pace.status)}`}
            >
              {paceBadgeText(pace.paceDays, pace.status)}
            </span>
          </div>
          <p className="mt-1 text-base font-semibold text-foreground">
            {pace.summary}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            YTD heat units ({gddWindowLabel}, base 50°F):{" "}
            <span className="font-medium text-foreground">
              {formatGdd(ytdGdd)} GDD
            </span>{" "}
            vs. {formatGdd(normalGdd)} normal ({pace.yearsAnalyzed}-yr climate
            baseline · as of {formatShortDate(pace.asOfDate)}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {canOperate ? (
            <Button
              type="button"
              variant="outline"
              size="smTouch"
              disabled={applying}
              onClick={() => openRecordMilestone("bud_break")}
            >
              <CalendarCheck2 className="mr-1.5 size-3.5 text-primary" />
              Record milestone
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="smTouch"
            disabled={refreshing || applying}
            onClick={() => void loadPace({ silent: true })}
          >
            <RefreshCw
              className={`mr-1.5 size-3.5 ${refreshing ? "animate-spin" : ""}`}
            />
            {refreshing ? "Checking…" : "Refresh pace"}
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <MilestoneStatusPill
          label={obsBud ? "Bud break" : "Est. bud break"}
          value={formatShortDate(
            obsBud ? obsBud.observedDate : pace.projectedMilestones.budBreak,
          )}
          observed={Boolean(obsBud)}
          sublabel={
            obsBud?.variety
              ? obsBud.variety
              : prevBud && prevYear
                ? `${prevYear}: ${formatShortDate(prevBud.observedDate)}`
                : undefined
          }
          onRecord={
            canOperate ? () => openRecordMilestone("bud_break") : undefined
          }
        />
        <MilestoneStatusPill
          label={obsBloom ? "Bloom" : "Est. bloom"}
          value={formatShortDate(
            obsBloom ? obsBloom.observedDate : pace.projectedMilestones.bloom,
          )}
          observed={Boolean(obsBloom)}
          sublabel={
            obsBloom?.variety
              ? obsBloom.variety
              : prevBloom && prevYear
                ? `${prevYear}: ${formatShortDate(prevBloom.observedDate)}`
                : undefined
          }
          onRecord={
            canOperate ? () => openRecordMilestone("bloom") : undefined
          }
        />
        <MilestoneStatusPill
          label={obsVeraison ? "Veraison" : "Est. veraison"}
          value={formatShortDate(
            obsVeraison
              ? obsVeraison.observedDate
              : pace.projectedMilestones.veraison,
          )}
          observed={Boolean(obsVeraison)}
          sublabel={
            obsVeraison?.variety
              ? obsVeraison.variety
              : prevVeraison && prevYear
                ? `${prevYear}: ${formatShortDate(prevVeraison.observedDate)}`
                : undefined
          }
          onRecord={
            canOperate ? () => openRecordMilestone("veraison") : undefined
          }
        />
        <MilestoneStatusPill
          label={obsHarvest ? "First harvest" : "Est. mid harvest"}
          value={formatShortDate(
            obsHarvest
              ? obsHarvest.observedDate
              : pace.projectedMilestones.harvestMid,
          )}
          observed={Boolean(obsHarvest)}
          sublabel={
            obsHarvest?.variety
              ? obsHarvest.variety
              : prevHarvest && prevYear
                ? `${prevYear}: ${formatShortDate(prevHarvest.observedDate)}`
                : undefined
          }
          onRecord={
            canOperate ? () => openRecordMilestone("first_harvest") : undefined
          }
        />
      </dl>

      {observed.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <span className="text-xs font-medium text-muted">
            Field observations:
          </span>
          {observed.map((entry) => (
            <span
              key={entry.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-700/25 bg-emerald-50/80 px-2.5 py-1 text-xs font-medium text-emerald-950"
            >
              <CheckCircle2 className="size-3 text-emerald-700" />
              <span>
                {entry.variety ? `${entry.variety} · ` : ""}
                {PHENOLOGY_MILESTONE_SHORT_LABELS[entry.milestone]} ·{" "}
                {formatShortDate(entry.observedDate)}
              </span>
              {canOperate ? (
                <button
                  type="button"
                  aria-label={`Remove ${entry.variety ?? "vineyard"} ${PHENOLOGY_MILESTONE_SHORT_LABELS[entry.milestone]} observation`}
                  disabled={removingMilestoneId === entry.id}
                  onClick={() => void handleRemoveMilestone(entry)}
                  className="ml-0.5 rounded-full p-0.5 text-emerald-800/70 hover:bg-emerald-200/60 hover:text-emerald-950 disabled:opacity-50"
                >
                  <X className="size-3" />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}

      {report.suggestedShifts.length > 0 ? (
        <section
          id="suggested-shifts"
          aria-label="Suggested weather and pace schedule shifts"
          className="rounded-lg border border-primary/30 bg-primary/5 p-3.5"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <CalendarClock className="size-4 shrink-0 text-primary" />
              <h3 className="text-sm font-semibold text-foreground">
                Suggested schedule shifts ({report.suggestedShifts.length})
              </h3>
            </div>
            {canOperate ? (
              <Button
                type="button"
                size="smTouch"
                disabled={applying || selectedShifts.length === 0}
                onClick={() => void handleApplyShifts()}
              >
                {applying
                  ? "Applying…"
                  : `Apply ${selectedShifts.length} suggested ${selectedShifts.length === 1 ? "shift" : "shifts"}`}
              </Button>
            ) : (
              <span className="text-xs text-muted">
                Review only — managers can apply shifts
              </span>
            )}
          </div>

          <ul className="mt-3 space-y-2">
            {report.suggestedShifts.map((shift) => (
              <ShiftRow
                key={shift.id}
                shift={shift}
                timeZone={timeZone}
                canOperate={canOperate}
                checked={selectedIds.has(shift.id)}
                disabled={applying}
                onToggle={(checked) => toggleShift(shift.id, checked)}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {report.advisories.length > 0 ? (
        <section
          aria-label="Prevailing weather advisories"
          className="space-y-2"
        >
          {report.advisories.map((advisory) => {
            const isUrgent = advisory.severity === "urgent";
            return (
              <div
                key={advisory.id}
                className={
                  isUrgent
                    ? "flex flex-col gap-3 rounded-lg border border-red-700/30 bg-red-50/70 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    : "flex flex-col gap-3 rounded-lg border border-amber-700/30 bg-amber-50/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                }
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {isUrgent ? (
                      <AlertTriangle className="size-4 shrink-0 text-red-700" />
                    ) : (
                      <CloudSun className="size-4 shrink-0 text-amber-800" />
                    )}
                    <p className="text-sm font-semibold text-foreground">
                      {advisory.title}
                    </p>
                    <Badge variant="muted">
                      {WEATHER_SHIFT_CATEGORY_LABELS[advisory.category]}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-foreground/80">
                    {advisory.body}
                  </p>
                </div>
                {canOperate ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="smTouch"
                    className="shrink-0 bg-card"
                    disabled={addingAdvisoryId === advisory.id}
                    onClick={() => void handleAddAdvisoryTask(advisory)}
                  >
                    <Plus className="mr-1 size-3.5" />
                    {addingAdvisoryId === advisory.id
                      ? "Adding…"
                      : `Add task (${formatShortMonthDay(advisory.suggestedDate)})`}
                  </Button>
                ) : null}
              </div>
            );
          })}
        </section>
      ) : null}

      {actionError ? (
        <p className="text-sm font-medium text-health-red" role="alert">
          {actionError}
        </p>
      ) : null}

      <MilestoneLogDialog
        vineyardId={vineyardId}
        timeZone={timeZone}
        varieties={varieties}
        initialMilestone={milestoneInitialKind}
        initialVariety={milestoneInitialVariety}
        open={milestoneDialogOpen}
        onClose={() => setMilestoneDialogOpen(false)}
        onSaved={async (result) => {
          setMilestonesData((prev) =>
            prev
              ? { ...prev, milestones: result.milestones }
              : {
                  seasonId: result.seasonId,
                  year: result.year,
                  milestones: result.milestones,
                  previousYear: null,
                  previousYearMilestones: [],
                },
          );
          if (onMilestoneRecorded) await onMilestoneRecorded(result);
          await loadPace({ silent: true });
        }}
      />
    </Card>
  );
}

function MilestoneStatusPill({
  label,
  value,
  observed,
  sublabel,
  onRecord,
}: {
  label: string;
  value: string;
  observed: boolean;
  sublabel?: string;
  onRecord?: () => void;
}) {
  return (
    <div
      className={
        observed
          ? "rounded-lg border border-emerald-700/30 bg-emerald-50/50 px-3 py-2"
          : "rounded-lg border border-border/80 bg-background/50 px-3 py-2"
      }
    >
      <div className="flex items-center justify-between gap-1">
        <dt className="text-[11px] font-medium text-muted">{label}</dt>
        {observed ? (
          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-800">
            <CheckCircle2 className="size-3" />
            Observed
          </span>
        ) : onRecord ? (
          <button
            type="button"
            onClick={onRecord}
            className="text-[10px] font-semibold text-primary hover:underline"
          >
            Log
          </button>
        ) : null}
      </div>
      <dd className="mt-0.5 text-sm font-semibold text-foreground">{value}</dd>
      {sublabel ? (
        <p className="mt-0.5 truncate text-[11px] text-muted">{sublabel}</p>
      ) : null}
    </div>
  );
}

function ShiftRow({
  shift,
  timeZone,
  canOperate,
  checked,
  disabled,
  onToggle,
}: {
  shift: SuggestedScheduleShift;
  timeZone: string;
  canOperate: boolean;
  checked: boolean;
  disabled: boolean;
  onToggle: (checked: boolean) => void;
}) {
  const curIso = isoDateInZone(shift.currentDueAt, timeZone);
  const nextIso = isoDateInZone(shift.suggestedDueAt, timeZone);
  const deltaLabel =
    shift.deltaDays > 0 ? `+${shift.deltaDays}d` : `${shift.deltaDays}d`;

  return (
    <li className="rounded-md border border-border/80 bg-card p-2.5 text-sm">
      <label className="flex cursor-pointer items-start gap-2.5">
        {canOperate ? (
          <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(event) => onToggle(event.target.checked)}
            className="mt-1 size-4 shrink-0 accent-primary"
          />
        ) : null}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-foreground">{shift.title}</span>
            <Badge variant="muted">
              {WEATHER_SHIFT_CATEGORY_LABELS[shift.category]}
            </Badge>
            {shift.variety ? (
              <Badge variant="muted">{shift.variety}</Badge>
            ) : null}
            <span className="ml-auto text-xs font-semibold text-primary">
              {formatShortMonthDay(curIso)} → {formatShortMonthDay(nextIso)} (
              {deltaLabel})
            </span>
          </span>
          <span className="mt-0.5 block text-xs text-muted">
            {shift.reason}
          </span>
        </span>
      </label>
    </li>
  );
}
