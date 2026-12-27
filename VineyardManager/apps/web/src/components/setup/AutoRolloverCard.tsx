import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { ApiError, updateVineyard } from "@/lib/api";

export function AutoRolloverCard({
  vineyardId,
  autoRolloverEnabled,
  onSaved,
  readOnly = false,
}: {
  vineyardId: string;
  autoRolloverEnabled: boolean;
  onSaved: () => Promise<void> | void;
  readOnly?: boolean;
}) {
  const [enabled, setEnabled] = useState(autoRolloverEnabled);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEnabled(autoRolloverEnabled);
  }, [autoRolloverEnabled]);

  async function save(next: boolean) {
    setSaving(true);
    setError(null);
    try {
      await updateVineyard(vineyardId, { autoRolloverEnabled: next });
      setEnabled(next);
      await onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not save automatic season rollover",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <p className="text-sm font-medium text-primary">Seasons</p>
      <CardTitle className="mt-1">Automatic calendar-year rollover</CardTitle>
      <CardDescription>
        When this is on, Vineyard Manager closes the active season at 11:55 PM
        on December 31 and starts the next calendar year on January 1, using
        this vineyard’s timezone. A Power User can still close, reopen, or
        start a season by hand.
      </CardDescription>
      <div className="mt-4 space-y-3">
        <label className="flex cursor-pointer items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-primary"
            checked={enabled}
            disabled={saving || readOnly}
            onChange={(event) => {
              const next = event.target.checked;
              setEnabled(next);
              if (!readOnly) void save(next);
            }}
          />
          <span>
            <span className="font-medium text-foreground">
              Enable automatic Jan 1–Dec 31 rollover
            </span>
            <span className="mt-0.5 block text-xs text-muted">
              Off by default. The server also needs
              SEASON_AUTO_ROLLOVER_ENABLED=true before any vineyard can roll
              over automatically.
            </span>
          </span>
        </label>
        {readOnly ? (
          <p className="text-sm text-muted">
            {enabled
              ? "Automatic rollover is on for this vineyard."
              : "Automatic rollover is off for this vineyard."}{" "}
            Only a power user can change this.
          </p>
        ) : null}
        {error ? (
          <p className="text-sm font-medium text-health-red" role="alert">
            {error}
          </p>
        ) : null}
        {readOnly ? null : (
          <Button
            type="button"
            variant="outline"
            disabled={saving || enabled === autoRolloverEnabled}
            onClick={() => void save(enabled)}
          >
            {saving ? "Saving…" : "Save rollover setting"}
          </Button>
        )}
      </div>
    </Card>
  );
}
