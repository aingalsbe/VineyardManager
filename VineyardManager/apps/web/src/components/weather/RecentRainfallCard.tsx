import { useEffect, useState } from "react";
import type { VineyardWeatherHistory } from "@vineyard/shared";
import { Droplets } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { formatPrecipInches } from "@/components/weather/formatWeather";
import { ApiError, getVineyardWeatherHistory } from "@/lib/api";
import { dayMetRainThreshold, RECENT_RAINFALL_DAYS } from "@/lib/rainfall";

type HistoryState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; history: VineyardWeatherHistory };

export function RecentRainfallCard({
  vineyardId,
  rainThresholdInches,
  compact = false,
}: {
  vineyardId: string;
  rainThresholdInches: number;
  compact?: boolean;
}) {
  const [state, setState] = useState<HistoryState>({ status: "loading" });
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading" });
    getVineyardWeatherHistory(vineyardId, RECENT_RAINFALL_DAYS, controller.signal)
      .then((history) => {
        if (!controller.signal.aborted) setState({ status: "ready", history });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          status: "error",
          message:
            error instanceof ApiError
              ? error.message
              : "Could not load recent rainfall.",
        });
      });
    return () => controller.abort();
  }, [vineyardId, reloadNonce]);

  const body = (
    <>
      {state.status === "loading" ? (
        <p className="text-sm text-muted" aria-busy="true">
          Loading recent rainfall…
        </p>
      ) : null}
      {state.status === "error" ? (
        <div className="space-y-2" role="alert">
          <p className="text-sm text-muted">{state.message}</p>
          <Button
            type="button"
            variant="outline"
            size="smTouch"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            Try again
          </Button>
        </div>
      ) : null}
      {state.status === "ready" ? (
        <RainfallDayList
          days={state.history.days}
          thresholdInches={rainThresholdInches}
          timeZone={state.history.timeZone}
        />
      ) : null}
    </>
  );

  if (compact) {
    return (
      <div>
        <h3 className="mb-2 text-sm font-medium text-muted">Recent rainfall</h3>
        <p className="mb-2 text-xs text-muted">
          Last {RECENT_RAINFALL_DAYS} days. Days at or above the{" "}
          {rainThresholdInches.toFixed(2)} in rain threshold are marked.
        </p>
        {body}
      </div>
    );
  }

  return (
    <Card>
      <p className="text-sm font-medium text-primary">Weather</p>
      <CardTitle className="mt-1">Recent rainfall</CardTitle>
      <CardDescription>
        Daily rainfall for the last {RECENT_RAINFALL_DAYS} days. Days that met
        or exceeded the vineyard rain threshold ({rainThresholdInches.toFixed(2)}{" "}
        in) are marked.
      </CardDescription>
      <div className="mt-4">{body}</div>
    </Card>
  );
}

function RainfallDayList({
  days,
  thresholdInches,
  timeZone,
}: {
  days: VineyardWeatherHistory["days"];
  thresholdInches: number;
  timeZone: string;
}) {
  if (days.length === 0) {
    return <p className="text-sm text-muted">No recent rainfall history yet.</p>;
  }

  const ordered = [...days].reverse();
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {ordered.map((day) => {
        const met = dayMetRainThreshold(day.precipInches, thresholdInches);
        return (
          <li
            key={day.date}
            className="flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-sm"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Droplets
                className={
                  met ? "size-4 shrink-0 text-primary" : "size-4 shrink-0 text-muted"
                }
                aria-hidden
              />
              <span className="font-medium text-foreground">
                {formatHistoryDate(day.date, timeZone)}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="tabular-nums text-foreground">
                {formatPrecipInches(day.precipInches)}
              </span>
              {met ? (
                <Badge variant="default">Met threshold</Badge>
              ) : (
                <span className="text-xs text-muted">Below threshold</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function formatHistoryDate(isoDate: string, timeZone: string): string {
  const date = new Date(`${isoDate}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone,
  });
}
