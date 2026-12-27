import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { formatRowLength, type Vineyard } from "@vineyard/shared";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { CalendarSeedCard } from "@/components/setup/CalendarSeedCard";
import { HealthThresholdsCard } from "@/components/setup/HealthThresholdsCard";
import { AutoRolloverCard } from "@/components/setup/AutoRolloverCard";
import { RainThresholdCard } from "@/components/setup/RainThresholdCard";
import { UserGuideCard } from "@/components/setup/UserGuideCard";
import { PeopleCard } from "@/components/setup/PeopleCard";
import { SeasonCard } from "@/components/setup/SeasonCard";
import { VarietyCatalogCard } from "@/components/setup/VarietyCatalogCard";
import { VineyardForm } from "@/components/setup/VineyardForm";
import { RowLayoutEditor } from "@/components/setup/RowLayoutEditor";
import { StatCard } from "@/components/StatCard";
import type { AppOutletContext } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { useCurrentSeason } from "@/hooks/useCurrentSeason";
import { useRoleAccess } from "@/hooks/useRoleAccess";
import { useVineyardHealth } from "@/hooks/useVineyardHealth";
import { useVineyardRows } from "@/hooks/useVineyardRows";
import { summarizeRows } from "@/lib/summarize-rows";

export function SetupPage() {
  const { canSetup, user } = useRoleAccess();
  const { vineyard, reloadVineyard } = useOutletContext<AppOutletContext>();
  const { state, reload } = useVineyardRows();
  const health = useVineyardHealth();
  const season = useCurrentSeason();
  const [scheduleBuilderNonce, setScheduleBuilderNonce] = useState(0);
  const stats =
    state.status === "ready" ? summarizeRows(state.rows) : null;
  const current: Vineyard | null =
    state.status === "ready" ? state.vineyard : vineyard;
  const isDormant =
    season.state.status === "ready" && season.state.current.dormant;

  async function onVineyardSaved() {
    await reloadVineyard();
    await reload({ silent: true });
    await season.reload({ silent: true });
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Setup"
        description="Vineyard identity, rows on the pad, grape names, this year’s calendar, and health cutoffs."
      />
      {canSetup ? null : (
        <p className="mb-6 rounded-xl border border-border bg-card px-4 py-3 text-muted">
          Only a power user can change vineyard setup.
        </p>
      )}

      <UserGuideCard />

      {state.status === "loading" ? (
        <div className="mb-6 grid gap-4 sm:grid-cols-3" aria-busy="true">
          <Card className="min-h-24 animate-pulse bg-card/70" />
          <Card className="min-h-24 animate-pulse bg-card/70" />
          <Card className="min-h-24 animate-pulse bg-card/70" />
          <p className="sr-only">Loading vineyard stats</p>
        </div>
      ) : null}

      {state.status === "error" ? (
        <div className="mb-6">
          <EmptyState
            title="Could not load vineyard stats"
            action={
              <Button type="button" onClick={() => void reload()}>
                Try again
              </Button>
            }
          >
            {state.message}
          </EmptyState>
        </div>
      ) : null}

      <div className="mb-6">
        {state.status === "loading" && !current ? (
          <Card className="min-h-40 animate-pulse bg-card/70" />
        ) : (
          <VineyardForm
            vineyard={current}
            readOnly={!canSetup}
            onSaved={onVineyardSaved}
          />
        )}
      </div>

      {current ? (
        <section className="mb-6">
          <SeasonCard
            vineyardId={current.id}
            current={season.state.status === "ready" ? season.state.current : null}
            loading={season.state.status === "loading"}
            error={season.state.status === "error" ? season.state.message : null}
            canSetup={canSetup}
            onChanged={async () => {
              await Promise.all([
                season.reload({ silent: true }),
                health.reload({ silent: true }),
              ]);
            }}
          />
        </section>
      ) : null}

      {stats ? (
        <section className="mb-6 grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Active rows"
            value={String(stats.active)}
            hint={
              stats.total === stats.active
                ? `${stats.total} rows on the property`
                : `${stats.total} rows total`
            }
          />
          <StatCard
            label="Total length"
            value={formatRowLength(stats.lengthFeet, stats.lengthInches)}
            hint={`Across ${stats.total} ${stats.total === 1 ? "row" : "rows"}`}
          />
          <StatCard
            label="Vines"
            value={String(stats.vines)}
            hint="Sum of vine counts on every row"
          />
        </section>
      ) : null}

      {state.status === "ready" && current ? (
        <section className="mb-6">
          <Card>
            <p className="text-sm font-medium text-primary">Step 2</p>
            <CardTitle className="mt-1">Map rows</CardTitle>
            <CardDescription>
              Drag rows to match the property. Length and vine icons come from
              each row’s vine count. Save when the pad looks right.
            </CardDescription>
            {state.rows.length === 0 ? (
              <p className="mt-4 text-muted">
                Add rows first, then place them here.
              </p>
            ) : (
              <div className="mt-4">
                <RowLayoutEditor
                  vineyardId={current.id}
                  rows={state.rows}
                  readOnly={!canSetup}
                  savedLayout={current.rowLayout}
                  healthByRowId={
                    new Map(
                      health.state.status === "ready"
                        ? health.state.health.rows.map((row) => [row.rowId, row])
                        : [],
                    )
                  }
                  onSaved={onVineyardSaved}
                />
              </div>
            )}
          </Card>
        </section>
      ) : null}

      {current ? (
        <div className="grid gap-4 md:grid-cols-2">
          <VarietyCatalogCard
            vineyardId={current.id}
            readOnly={!canSetup}
            catalog={current.varietyCatalog}
            harvestTags={current.varietyHarvestTags}
            varietyProfiles={current.varietyProfiles}
            usedOnRows={
              state.status === "ready"
                ? state.rows.map((row) => row.variety)
                : []
            }
            hasActiveSeason={!isDormant}
            onOpenScheduleBuilder={() =>
              setScheduleBuilderNonce((prev) => prev + 1)
            }
            onSaved={onVineyardSaved}
          />
          <CalendarSeedCard
            vineyardId={current.id}
            address={current.address}
            timezone={current.timezone}
            readOnly={!canSetup}
            dormant={isDormant}
            openBuilderNonce={scheduleBuilderNonce}
            onApplied={async () => {
              await Promise.all([
                onVineyardSaved(),
                health.reload({ silent: true }),
              ]);
            }}
          />
          <RainThresholdCard
            vineyardId={current.id}
            rainThresholdInches={current.rainThresholdInches ?? 0.5}
            readOnly={!canSetup}
            onSaved={onVineyardSaved}
          />
          <AutoRolloverCard
            vineyardId={current.id}
            autoRolloverEnabled={Boolean(current.autoRolloverEnabled)}
            readOnly={!canSetup}
            onSaved={onVineyardSaved}
          />
          <div className="md:col-span-2">
            <HealthThresholdsCard
              vineyardId={current.id}
              readOnly={!canSetup}
              greenMin={current.healthThresholds.greenMin}
              yellowMin={current.healthThresholds.yellowMin}
              orangeMin={current.healthThresholds.orangeMin}
              onSaved={async () => {
                await onVineyardSaved();
                await health.reload({ silent: true });
              }}
            />
          </div>
        </div>
      ) : null}

      {canSetup && current && user ? (
        <section className="mt-6">
          <PeopleCard
            vineyardId={current.id}
            ownerId={current.ownerId}
            currentUserId={user.id}
          />
        </section>
      ) : null}
    </div>
  );
}
