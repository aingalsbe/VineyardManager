import {
  RAIN_THRESHOLD_DEFAULT_INCHES,
  RAIN_THRESHOLD_MAX_INCHES,
  RAIN_THRESHOLD_MIN_INCHES,
} from "@vineyard/shared";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, updateVineyard } from "@/lib/api";

export function RainThresholdCard({
  vineyardId,
  rainThresholdInches,
  onSaved,
  readOnly = false,
}: {
  vineyardId: string;
  rainThresholdInches: number;
  onSaved: () => Promise<void> | void;
  readOnly?: boolean;
}) {
  const [value, setValue] = useState(String(rainThresholdInches));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValue(String(rainThresholdInches));
  }, [rainThresholdInches]);

  async function save(next: number) {
    setSaving(true);
    setError(null);
    if (
      !Number.isFinite(next) ||
      next < RAIN_THRESHOLD_MIN_INCHES ||
      next > RAIN_THRESHOLD_MAX_INCHES
    ) {
      setError(
        `Enter a rain threshold between ${RAIN_THRESHOLD_MIN_INCHES} and ${RAIN_THRESHOLD_MAX_INCHES} inches.`,
      );
      setSaving(false);
      return;
    }
    try {
      await updateVineyard(vineyardId, { rainThresholdInches: next });
      await onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not save rain threshold",
      );
    } finally {
      setSaving(false);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (readOnly) return;
    await save(Number(value));
  }

  return (
    <Card>
      <p className="text-sm font-medium text-primary">Weather</p>
      <CardTitle className="mt-1">Rain threshold</CardTitle>
      <CardDescription>
        When the daily rain check finds at least this much rain in the past 24
        hours, Vineyard Manager logs a vineyard-wide watering automatically.
        Default is {RAIN_THRESHOLD_DEFAULT_INCHES.toFixed(2)} inches.
      </CardDescription>
      <form className="mt-4 space-y-3" onSubmit={(event) => void onSubmit(event)}>
        <div>
          <Label htmlFor="rain-threshold">Inches of rain</Label>
          <Input
            id="rain-threshold"
            inputMode="decimal"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            disabled={saving || readOnly}
          />
          <p className="mt-1 text-sm text-muted">
            Allowed range: {RAIN_THRESHOLD_MIN_INCHES}–{RAIN_THRESHOLD_MAX_INCHES}{" "}
            inches. The automatic watering is labeled “Auto: rain X in” on the
            work log.
          </p>
        </div>
        {error ? (
          <p className="text-sm font-medium text-health-red" role="alert">
            {error}
          </p>
        ) : null}
        {readOnly ? null : (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save threshold"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => void save(RAIN_THRESHOLD_DEFAULT_INCHES)}
            >
              Reset default
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}
