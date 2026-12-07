import type { PointerEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  BAR_THICKNESS_PX,
  vineIconPositions,
  type HealthColor,
} from "@vineyard/shared";

const FILL: Record<HealthColor | "neutral", string> = {
  green: "var(--color-health-green)",
  yellow: "var(--color-health-yellow)",
  orange: "var(--color-health-orange)",
  red: "var(--color-health-red)",
  neutral: "var(--color-border)",
};

const LABEL: Record<HealthColor | "neutral", string> = {
  green: "var(--color-primary-foreground)",
  yellow: "var(--color-foreground)",
  orange: "var(--color-primary-foreground)",
  red: "var(--color-primary-foreground)",
  neutral: "var(--color-foreground)",
};

/** Canopy stroke accent so light-valued health hues (yellow/neutral) stay crisp on light ground. */
const CANOPY_STROKE: Record<HealthColor | "neutral", string> = {
  green: "#1f5a34",
  yellow: "#876a14",
  orange: "#8f481b",
  red: "#7f231d",
  neutral: "var(--color-muted)",
};

const CHAR_WIDTH_PX = 6.2;

function fitPillLabel(text: string, maxWidthPx: number): string {
  const usable = Math.max(28, maxWidthPx - 18);
  const maxChars = Math.max(3, Math.floor(usable / CHAR_WIDTH_PX));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(2, maxChars - 1)).trimEnd()}…`;
}

export function RowLayoutBar({
  code,
  name,
  vineCount = 0,
  x,
  y,
  rotationDeg,
  length,
  color,
  dormant = false,
  quiet = false,
  href,
  onActivate,
  showRotateHandle = false,
  onMovePointerDown,
  onRotatePointerDown,
  highlighted = false,
  rowId,
  label,
  fullLabel,
  pillShadowFilterId,
}: {
  code: string;
  name: string;
  /** Number of vines in this row; rendered 1-to-1 along the trellis (capped cleanly for very large rows). */
  vineCount?: number;
  x: number;
  y: number;
  rotationDeg: number;
  length: number;
  color: HealthColor | "neutral";
  /** True when the vineyard is dormant (neutral styling instead of health green). */
  dormant?: boolean;
  quiet?: boolean;
  href?: string;
  onActivate?: () => void;
  showRotateHandle?: boolean;
  onMovePointerDown?: (event: PointerEvent<SVGRectElement>) => void;
  onRotatePointerDown?: (event: PointerEvent<SVGCircleElement>) => void;
  /** Draw a primary-colored ring around the row (not a health color). */
  highlighted?: boolean;
  /** Exposed as data-row-id so overlays can scroll/focus the row. */
  rowId?: string;
  /** Short accessible & pill label (e.g. "NS3 Merlot"); defaults to code + name. */
  label?: string;
  /** Tooltip text incl. row name (e.g. "NS3 Merlot · North South 3"). */
  fullLabel?: string;
  /** Optional SVG <filter> id defined by the host <svg> for subtle pill elevation. */
  pillShadowFilterId?: string;
}) {
  const shortLabel = label ?? `${code} ${name}`;
  const vineSummary =
    vineCount === 1 ? "1 vine" : `${vineCount} vines`;
  const tooltip = `${fullLabel ?? shortLabel} · ${vineSummary}`;
  const navigate = useNavigate();

  const half = length / 2;
  const effectiveColor: HealthColor | "neutral" = dormant ? "neutral" : color;
  const clickable = Boolean(onActivate || href);
  const { positions: vineXs, capped } = vineIconPositions(vineCount, length);

  const rawPillText = capped ? `${shortLabel} (${vineCount})` : shortLabel;
  const maxPillWidth = Math.max(length + 34, 132);
  const pillText = fitPillLabel(rawPillText, maxPillWidth);
  const pillWidth = Math.min(
    maxPillWidth,
    Math.max(48, Math.ceil(pillText.length * CHAR_WIDTH_PX + 18)),
  );
  const pillHeight = 15.5;
  const pillY = -17;
  const pillCenterY = pillY + pillHeight / 2;

  const normalizedRot = ((rotationDeg % 360) + 360) % 360;
  const flipText = normalizedRot > 90 && normalizedRot <= 270;

  const hitHalf = Math.max(half + 4, pillWidth / 2 + 2);
  const wireY = 10.5;
  const wireColor = dormant ? "var(--color-muted)" : CANOPY_STROKE[effectiveColor];
  const canopyFill = dormant ? "var(--color-muted)" : FILL[effectiveColor];
  const canopyStroke = dormant ? "var(--color-foreground)" : CANOPY_STROKE[effectiveColor];

  const pillFill = dormant ? "var(--color-card)" : FILL[effectiveColor];
  const pillStroke = dormant ? "var(--color-muted)" : "var(--color-card)";
  const pillTextColor = dormant
    ? "var(--color-foreground)"
    : LABEL[effectiveColor];

  const cursor = onMovePointerDown
    ? "grab"
    : clickable
      ? "pointer"
      : "default";

  const body = (
    <g
      transform={`translate(${x} ${y}) rotate(${rotationDeg})`}
      opacity={quiet ? 0.65 : 1}
      role={onActivate ? "button" : undefined}
      tabIndex={onActivate ? 0 : undefined}
      data-row-id={rowId}
      data-highlighted={highlighted ? "true" : undefined}
      data-vine-count={vineCount}
      className={
        onActivate
          ? "group outline-none focus-visible:[&_.row-focus-ring]:opacity-100"
          : undefined
      }
      aria-label={
        onActivate
          ? `${shortLabel}, ${vineSummary}${highlighted ? ", highlighted" : ""}`
          : undefined
      }
      onClick={
        onActivate
          ? (event) => {
              event.stopPropagation();
              onActivate();
            }
          : undefined
      }
      onKeyDown={
        onActivate
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onActivate();
              }
            }
          : undefined
      }
    >
      <title>{tooltip}</title>

      {/* Highlight / keyboard-focus frame */}
      <rect
        className="row-focus-ring transition-opacity"
        x={-hitHalf - 4}
        y={-21}
        width={hitHalf * 2 + 8}
        height={BAR_THICKNESS_PX + 7}
        rx={11}
        fill="var(--color-primary)"
        fillOpacity={highlighted ? 0.08 : 0}
        stroke="var(--color-primary)"
        strokeWidth={highlighted ? 3 : 2.5}
        opacity={highlighted ? 1 : 0}
        style={{ pointerEvents: "none" }}
      />

      {/* Sleek trellis bed backdrop — length is strictly proportional to vine count */}
      <rect
        x={-half - 2}
        y={1}
        width={length + 4}
        height={13}
        rx={6.5}
        fill="var(--color-card)"
        fillOpacity={0.88}
        stroke={wireColor}
        strokeOpacity={0.32}
        strokeWidth={1}
        style={{ pointerEvents: "none" }}
      />

      {/* Trellis wire and end posts */}
      <line
        x1={-half}
        y1={wireY}
        x2={half}
        y2={wireY}
        stroke={wireColor}
        strokeOpacity={vineXs.length === 0 ? 0.55 : 0.72}
        strokeWidth={1.4}
        strokeLinecap="round"
        strokeDasharray={vineXs.length === 0 ? "4 3" : undefined}
        style={{ pointerEvents: "none" }}
      />
      <line
        x1={-half}
        y1={5.5}
        x2={-half}
        y2={12.5}
        stroke={wireColor}
        strokeWidth={2}
        strokeLinecap="round"
        style={{ pointerEvents: "none" }}
      />
      <line
        x1={half}
        y1={5.5}
        x2={half}
        y2={12.5}
        stroke={wireColor}
        strokeWidth={2}
        strokeLinecap="round"
        style={{ pointerEvents: "none" }}
      />

      {/* Individual 1-to-1 vine icons */}
      <g aria-hidden="true" style={{ pointerEvents: "none" }}>
        {vineXs.map((vx, index) => (
          <g key={index} transform={`translate(${vx} 0)`}>
            <line
              x1={0}
              y1={11.2}
              x2={0}
              y2={7.4}
              stroke={canopyStroke}
              strokeWidth={1.25}
              strokeLinecap="round"
            />
            <path
              d="M 0 7.9 C -2.7 7.5 -3.3 4.9 -1.4 3.5 C -0.4 4.3 0 5.9 0 7.9 Z"
              fill={canopyFill}
              stroke={canopyStroke}
              strokeWidth={0.5}
              strokeLinejoin="round"
            />
            <path
              d="M 0 7.9 C 2.7 7.5 3.3 4.9 1.4 3.5 C 0.4 4.3 0 5.9 0 7.9 Z"
              fill={canopyFill}
              stroke={canopyStroke}
              strokeWidth={0.5}
              strokeLinejoin="round"
            />
            <path
              d="M 0 6.3 C -1.2 4.9 -1.0 2.8 0 2.0 C 1.0 2.8 1.2 4.9 0 6.3 Z"
              fill={canopyFill}
              stroke={canopyStroke}
              strokeWidth={0.5}
              strokeLinejoin="round"
            />
          </g>
        ))}
      </g>

      {/* Health-colored pill tag above the vines showing Row ID + Variety */}
      <g
        filter={pillShadowFilterId ? `url(#${pillShadowFilterId})` : undefined}
        style={{ pointerEvents: "none" }}
      >
        <rect
          x={-pillWidth / 2}
          y={pillY}
          width={pillWidth}
          height={pillHeight}
          rx={8}
          fill={pillFill}
          stroke={pillStroke}
          strokeWidth={1.4}
        />
        <text
          x={0}
          y={pillCenterY + 0.5}
          textAnchor="middle"
          dominantBaseline="middle"
          fill={pillTextColor}
          fontSize={9.5}
          fontWeight={600}
          letterSpacing="0.01em"
          transform={flipText ? `rotate(180 0 ${pillCenterY})` : undefined}
          style={{ userSelect: "none" }}
        >
          {pillText}
        </text>
      </g>

      {/* Full-row interactive hit target for click and drag-to-move */}
      <rect
        x={-hitHalf}
        y={-18.5}
        width={hitHalf * 2}
        height={BAR_THICKNESS_PX + 2}
        rx={8}
        fill="transparent"
        style={{ cursor }}
        onPointerDown={onMovePointerDown}
      />

      {showRotateHandle ? (
        <g>
          <line
            x1={half + 2}
            y1={wireY}
            x2={half + 10}
            y2={wireY}
            stroke="var(--color-primary)"
            strokeWidth={1.5}
            style={{ pointerEvents: "none" }}
          />
          <circle
            cx={half + 14}
            cy={wireY}
            r={6.5}
            fill="var(--color-card)"
            stroke="var(--color-primary)"
            strokeWidth={2}
            style={{ cursor: "grab" }}
            onPointerDown={onRotatePointerDown}
          />
        </g>
      ) : null}
    </g>
  );

  if (onActivate) {
    return body;
  }

  if (href) {
    return (
      <a
        href={href}
        aria-label={`${shortLabel}, ${vineSummary}`}
        onClick={(event) => {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          ) {
            return;
          }
          event.preventDefault();
          navigate(href);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            navigate(href);
          }
        }}
      >
        {body}
      </a>
    );
  }
  return body;
}
