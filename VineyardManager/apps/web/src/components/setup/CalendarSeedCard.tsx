import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import type { ApplyScheduleResult } from "@vineyard/shared";
import { CalendarClock } from "lucide-react";
import { ScheduleBuilderDialog } from "@/components/setup/ScheduleBuilderDialog";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";

export function CalendarSeedCard({
  vineyardId,
  address,
  timezone,
  readOnly = false,
  dormant = false,
  openBuilderNonce = 0,
  onApplied,
}: {
  vineyardId: string;
  address: string;
  timezone: string;
  readOnly?: boolean;
  dormant?: boolean;
  /** Increment to open ScheduleBuilderDialog programmatically (e.g. after confirming a variety profile). */
  openBuilderNonce?: number;
  onApplied?: () => Promise<void> | void;
}) {
  const [builderOpen, setBuilderOpen] = useState(false);
  const [result, setResult] = useState<ApplyScheduleResult | null>(null);

  useEffect(() => {
    if (openBuilderNonce > 0 && !readOnly && !dormant) {
      setBuilderOpen(true);
    }
  }, [openBuilderNonce, readOnly, dormant]);

  async function handleApplied(next: ApplyScheduleResult) {
    setResult(next);
    if (onApplied) await onApplied();
  }

  return (
    <Card>
      <p className="text-sm font-medium text-primary">Season schedule</p>
      <CardTitle className="mt-1">Build & review this season’s schedule</CardTitle>
      <CardDescription>
        Generates a bud-break to post-harvest work plan from your location’s
        historical weather and confirmed grape profiles. Linked follow-up tasks
        adjust automatically when work is completed.
      </CardDescription>
      <p className="mt-3 text-sm text-muted">
        {address} · {timezone}
      </p>
      {readOnly ? (
        <p id="calendar-seed-reason" className="mt-2 text-sm text-muted">
          Only a power user can build or update the season schedule.
        </p>
      ) : dormant ? (
        <p id="calendar-seed-reason" className="mt-2 text-sm text-muted">
          Start the next season first, then build its schedule.
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={readOnly || dormant}
          aria-describedby={readOnly || dormant ? "calendar-seed-reason" : undefined}
          onClick={() => setBuilderOpen(true)}
        >
          <CalendarClock className="mr-1.5 size-4" />
          Build / review season schedule
        </Button>
        <Button asChild variant="outline">
          <Link to="/tasks">Open tasks</Link>
        </Button>
      </div>
      {result ? (
        <p className="mt-3 text-sm font-medium text-emerald-800" role="status">
          Added {result.createdTaskCount}{" "}
          {result.createdTaskCount === 1 ? "task" : "tasks"} to your{" "}
          {result.year} schedule
          {result.skippedExistingCount > 0
            ? ` (${result.skippedExistingCount} already present)`
            : ""}
          .
        </p>
      ) : null}

      <ScheduleBuilderDialog
        vineyardId={vineyardId}
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        onApplied={handleApplied}
      />
    </Card>
  );
}
