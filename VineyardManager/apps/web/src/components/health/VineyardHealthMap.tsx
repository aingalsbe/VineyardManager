import { useId, useState } from "react";
import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import {
  barLengthPx,
  layoutFromDefaultGrid,
  layoutViewBox,
  type HealthColor,
  type Row,
  type RowHealth,
  type RowLayout,
} from "@vineyard/shared";
import { RowLayoutBar } from "@/components/health/RowLayoutBar";
import { Button } from "@/components/ui/button";
import { DORMANT_SWATCH, healthSwatch, isDormantHealth } from "@/lib/health";
import { rowFullLabel, rowLabel } from "@/lib/rowLabel";
import { cn } from "@/lib/utils";

const overallBorder: Record<HealthColor, string> = {
  green: "border-health-green",
  yellow: "border-health-yellow",
  orange: "border-health-orange",
  red: "border-health-red",
};

const ZOOM_STEPS = [1, 1.25, 1.5, 2, 2.5] as const;

const DOT_GRID_STYLE = {
  backgroundImage:
    "radial-gradient(circle, color-mix(in srgb, var(--color-border) 90%, transparent) 1.1px, transparent 1.1px)",
  backgroundSize: "18px 18px",
} as const;

export function VineyardHealthMap({
  overallColor,
  dormant = false,
  healthRows,
  vineyardRows,
  rowLayout,
  onSelectRow,
  highlightRowId = null,
  enableZoom = true,
  svgClassName,
  className,
}: {
  overallColor: HealthColor;
  /** True when the vineyard is dormant (uses neutral border and dormant row styling). */
  dormant?: boolean;
  healthRows: RowHealth[];
  vineyardRows: Row[];
  rowLayout: RowLayout | null;
  onSelectRow?: (rowId: string) => void;
  /** Row to outline with a primary ring (health colors stay unchanged). */
  highlightRowId?: string | null;
  /** Show Fit / Zoom controls for phone and large-monitor inspection. */
  enableZoom?: boolean;
  /** Override the SVG sizing when at Fit (100%) zoom. */
  svgClassName?: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const pillShadowId = `vineyard-pill-shadow-${uid}`;
  const [zoomIndex, setZoomIndex] = useState(0);
  const zoom = ZOOM_STEPS[zoomIndex] ?? 1;

  const healthById = new Map(healthRows.map((row) => [row.rowId, row]));
  const rowById = new Map(vineyardRows.map((row) => [row.id, row]));
  const knownIds = new Set(vineyardRows.map((row) => row.id));

  const placements = (
    rowLayout?.rows.length
      ? rowLayout.rows
      : layoutFromDefaultGrid(
          vineyardRows.map((row) => ({ id: row.id, code: row.code })),
        ).rows
  ).filter((item) => knownIds.has(item.rowId));

  const placedIds = new Set(placements.map((item) => item.rowId));
  const unplaced = vineyardRows.filter((row) => !placedIds.has(row.id));
  const lengths = placements.map((item) => {
    const row = rowById.get(item.rowId);
    return barLengthPx(
      row?.vineCount ?? 0,
      row?.lengthFeet ?? 0,
      row?.lengthInches ?? 0,
    );
  });
  const viewBox = layoutViewBox(placements, lengths);

  const isZoomed = zoom > 1;
  // When zoomed, give the SVG an explicit minimum width so vector rows enlarge
  // cleanly on phones (390px) as well as wide monitors, with pan/scroll inside.
  const zoomedMinWidthPx = Math.round(
    Math.max(viewBox.width * zoom * 1.15, 360 * zoom),
  );

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border-4 bg-background",
        dormant ? "border-border" : overallBorder[overallColor],
        className,
      )}
    >
      {enableZoom ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-card/80 px-3 py-1.5">
          <p className="text-xs text-muted">
            Row length matches vine count
          </p>
          <div className="flex items-center gap-1" role="group" aria-label="Map zoom">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-11 sm:size-8"
              disabled={zoomIndex === 0}
              aria-label="Zoom out"
              onClick={() => setZoomIndex((index) => Math.max(0, index - 1))}
            >
              <ZoomOut className="size-4" aria-hidden />
            </Button>
            <Button
              type="button"
              variant={isZoomed ? "outline" : "ghost"}
              size="sm"
              className="h-11 min-w-[3.75rem] px-2 text-xs font-medium tabular-nums sm:h-8"
              disabled={!isZoomed}
              aria-label={isZoomed ? `Reset zoom from ${Math.round(zoom * 100)}% to fit` : "Map fit to screen"}
              onClick={() => setZoomIndex(0)}
            >
              {isZoomed ? (
                <span className="inline-flex items-center gap-1">
                  <RotateCcw className="size-3" aria-hidden />
                  {Math.round(zoom * 100)}%
                </span>
              ) : (
                "Fit"
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-11 sm:size-8"
              disabled={zoomIndex === ZOOM_STEPS.length - 1}
              aria-label="Zoom in"
              onClick={() =>
                setZoomIndex((index) => Math.min(ZOOM_STEPS.length - 1, index + 1))
              }
            >
              <ZoomIn className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      ) : null}

      <div
        style={DOT_GRID_STYLE}
        className={cn(
          "relative w-full p-2 sm:p-3 md:p-4",
          isZoomed
            ? "max-h-[min(74dvh,820px)] overflow-auto touch-pan-x touch-pan-y"
            : "overflow-hidden",
        )}
      >
        <svg
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
          preserveAspectRatio="xMidYMid meet"
          style={
            isZoomed
              ? {
                  width: `${Math.round(zoom * 100)}%`,
                  minWidth: `${zoomedMinWidthPx}px`,
                }
              : undefined
          }
          className={cn(
            "mx-auto block h-auto overflow-visible",
            isZoomed
              ? "max-w-none"
              : cn("w-full max-h-[min(560px,58dvh)] max-w-full", svgClassName),
          )}
          role="img"
          aria-label="Vineyard health map"
        >
          <defs>
            <filter
              id={pillShadowId}
              x="-20%"
              y="-35%"
              width="140%"
              height="190%"
            >
              <feDropShadow
                dx="0"
                dy="1"
                stdDeviation="1.1"
                floodColor="#122033"
                floodOpacity="0.16"
              />
            </filter>
          </defs>

          {placements.map((item) => {
            const row = rowById.get(item.rowId);
            if (!row) return null;
            const health = healthById.get(row.id);
            const rowDormant = dormant || isDormantHealth(health);
            return (
              <RowLayoutBar
                key={item.rowId}
                rowId={row.id}
                highlighted={row.id === highlightRowId}
                code={row.code}
                name={row.name}
                vineCount={row.vineCount}
                label={rowLabel(row)}
                fullLabel={rowFullLabel(row)}
                x={item.x}
                y={item.y}
                rotationDeg={item.rotationDeg}
                length={barLengthPx(row.vineCount, row.lengthFeet, row.lengthInches)}
                color={health?.color ?? "neutral"}
                dormant={rowDormant}
                quiet={row.status === "retired" || row.status === "fallow"}
                pillShadowFilterId={pillShadowId}
                onActivate={
                  onSelectRow ? () => onSelectRow(row.id) : undefined
                }
              />
            );
          })}
        </svg>
      </div>

      {unplaced.length > 0 ? (
        <div className="border-t border-border/70 bg-card/60 px-3 py-3 md:px-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
            Unplaced rows
          </p>
          <ul className="flex flex-wrap gap-2" aria-label="Rows not on the map">
            {unplaced.map((row) => {
              const health = healthById.get(row.id);
              const rowDormant = dormant || isDormantHealth(health);
              const swatch = rowDormant
                ? DORMANT_SWATCH
                : health
                  ? healthSwatch[health.color]
                  : "bg-border";
              const vineText =
                row.vineCount === 1 ? "1 vine" : `${row.vineCount} vines`;
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    data-row-id={row.id}
                    aria-label={`${rowLabel(row)}, ${vineText}${row.id === highlightRowId ? ", highlighted" : ""}`}
                    title={`${rowFullLabel(row)} · ${vineText}`}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground shadow-xs transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                      (row.status === "retired" || row.status === "fallow") &&
                        "opacity-70",
                      row.id === highlightRowId &&
                        "ring-2 ring-primary ring-offset-2 ring-offset-background",
                    )}
                    onClick={() => onSelectRow?.(row.id)}
                  >
                    <span
                      className={cn("size-2.5 shrink-0 rounded-full", swatch)}
                      aria-hidden
                    />
                    <span>{rowLabel(row)}</span>
                    <span className="text-xs font-normal text-muted">
                      {vineText}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
