import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { CHART } from "../config";
import { TAB_STOP } from "../lib/a11y";
import {
  type ChartPoint,
  areaPath,
  boxIsClear,
  dayNumber,
  linePath,
  nearestIndex,
  niceTicks,
  scaleLinear,
} from "../lib/chart";
import { formatDay } from "../lib/text";
import { Disclosure } from "./ui";

export interface ReferenceLine {
  value: number;
  /** Name printed on the line ("bene"). */
  label: string;
}

export interface TrendChartProps {
  /** What is plotted: the accessible name of the chart. */
  label: string;
  points: readonly ChartPoint[];
  /** Fixed value range; without it the range follows the data, starting at 0. */
  domain?: readonly [number, number];
  /** Thresholds drawn across the plot. */
  references?: readonly ReferenceLine[];
  /** A value in words, for the tooltip and screen readers ("74 su 100"). */
  format: (value: number) => string;
  /** A value on the axis and at the end of the line; defaults to a rounded number. */
  formatShort?: (value: number) => string;
  size?: keyof typeof CHART.height;
  /** Column headings of the table view; without them the chart has no table of its own. */
  table?: { value: string; note?: string };
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) setWidth(Math.round(box.width));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const round = (v: number): string => String(Math.round(v));

/**
 * One value per day, as a line. The pointer (or the arrow keys, when the chart has focus) moves
 * a crosshair to the nearest day and shows its value; the same numbers are in the table view.
 */
export function TrendChart({
  label,
  points,
  domain,
  references = [],
  format,
  formatShort = round,
  size = "md",
  table,
}: TrendChartProps) {
  const [wrap, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const height = CHART.height[size];
  const { top, right, bottom, left } = CHART.margin;

  const geometry = useMemo(() => {
    if (width === 0 || points.length === 0) return null;
    const days = points.map((p) => dayNumber(p.day));
    const values = points.map((p) => p.value);
    const ticks = niceTicks(
      domain ? domain[0] : 0,
      domain ? domain[1] : Math.max(...values, ...references.map((r) => r.value)),
      CHART.tickCount,
    );
    const y = scaleLinear(ticks[0] ?? 0, ticks[ticks.length - 1] ?? 1, height - bottom, top);
    const x = scaleLinear(Math.min(...days), Math.max(...days), left, width - right);
    return { ticks, y, xy: points.map((p, i) => ({ x: x(days[i] ?? 0), y: y(p.value) })) };
  }, [width, height, points, domain, references, top, right, bottom, left]);

  const last = points.length - 1;
  const shown = active !== null && active <= last ? active : null;
  const current = points[shown ?? last];

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!geometry) return;
    const box = e.currentTarget.getBoundingClientRect();
    setActive(
      nearestIndex(
        geometry.xy.map((p) => p.x),
        e.clientX - box.left,
      ),
    );
  };

  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = shown ?? last;
    const to =
      e.key === "ArrowLeft" || e.key === "ArrowDown"
        ? Math.max(0, from - 1)
        : e.key === "ArrowRight" || e.key === "ArrowUp"
          ? Math.min(last, from + 1)
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (to === null) return;
    e.preventDefault();
    setActive(to);
  };

  if (points.length === 0 || !current) {
    return <p className="text-[0.9375rem] text-ink-2">Non ci sono ancora dati per questo periodo.</p>;
  }

  const describe = (p: ChartPoint) => `${formatDay(p.day)}: ${format(p.value)}${p.note ? `, ${p.note}` : ""}`;
  const end = geometry?.xy[last];
  const marked = shown !== null ? geometry?.xy[shown] : undefined;
  const dots = points.length <= CHART.dotsUpTo;
  const dayLabels = [0, ...(width >= CHART.middleLabelFromWidth && last >= 2 ? [Math.floor(last / 2)] : []), ...(last > 0 ? [last] : [])];

  return (
    <div className="space-y-3">
      <div
        ref={wrap}
        role="slider"
        tabIndex={TAB_STOP}
        aria-label={`${label}. Usa le frecce per leggere i valori giorno per giorno.`}
        aria-valuemin={1}
        aria-valuemax={points.length}
        aria-valuenow={(shown ?? last) + 1}
        aria-valuetext={describe(current)}
        onKeyDown={key}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive((a) => a ?? last)}
        onBlur={() => setActive(null)}
        className="relative touch-pan-y rounded-control select-none"
        style={{ height }}
      >
        {geometry && end && (
          <svg aria-hidden="true" width={width} height={height} className="block overflow-visible">
            {geometry.ticks.map((tick) => (
              <g key={tick}>
                <line x1={left} x2={width - right} y1={geometry.y(tick)} y2={geometry.y(tick)} className="stroke-line" strokeWidth={1} />
                <text x={left - 8} y={geometry.y(tick)} dy="0.32em" textAnchor="end" className="fill-ink-2 text-xs tabular-nums">
                  {formatShort(tick)}
                </text>
              </g>
            ))}
            {dayLabels.map((i, at) => {
              const p = geometry.xy[i];
              const point = points[i];
              if (!p || !point) return null;
              return (
                <text
                  key={i}
                  x={p.x}
                  y={height - 8}
                  textAnchor={dayLabels.length === 1 ? "middle" : at === 0 ? "start" : at === dayLabels.length - 1 ? "end" : "middle"}
                  className="fill-ink-2 text-xs"
                >
                  {formatDay(point.day)}
                </text>
              );
            })}

            {geometry.xy.length > 1 && (
              <path d={areaPath(geometry.xy, height - bottom)} className="fill-brand" opacity={0.1} />
            )}
            {references.map((r) => (
              <line
                key={r.label}
                x1={left}
                x2={width - right}
                y1={geometry.y(r.value)}
                y2={geometry.y(r.value)}
                className="stroke-ink-2"
                strokeWidth={1.5}
                strokeDasharray="6 4"
              />
            ))}
            {geometry.xy.length > 1 && (
              <path
                d={linePath(geometry.xy)}
                fill="none"
                className="stroke-brand"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {dots &&
              geometry.xy.slice(0, last).map((p, i) => (
                <circle key={points[i]?.day ?? i} cx={p.x} cy={p.y} r={4} className="fill-brand stroke-surface" strokeWidth={2} />
              ))}
            <circle cx={end.x} cy={end.y} r={5} className="fill-brand stroke-surface" strokeWidth={2} />
            {shown === null && (
              <text
                x={end.x}
                y={end.y < top + 18 ? end.y + 20 : end.y - 11}
                textAnchor="end"
                className="fill-ink stroke-surface text-sm font-semibold tabular-nums"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {formatShort(points[last]?.value ?? 0)}
              </text>
            )}

            {references.map((r) => {
              const text = `${r.label}: ${formatShort(r.value)}`;
              const { charPx, height: labelHeight, inset, clearance } = CHART.label;
              const y = geometry.y(r.value);
              const band = { y0: y - labelHeight - clearance, y1: y + clearance };
              const span = text.length * charPx + clearance;
              const atLeft = { x0: left, x1: left + inset + span, ...band };
              const atRight = { x0: width - right - inset - span, x1: width - right, ...band };
              // The end value is written above the last point: the label keeps clear of it too.
              const series = [...geometry.xy, { x: end.x, y: end.y - labelHeight }];
              const side = boxIsClear(series, atLeft) || !boxIsClear(series, atRight) ? "start" : "end";
              return (
                <text
                  key={r.label}
                  x={side === "start" ? left + inset : width - right - inset}
                  y={y - 5}
                  textAnchor={side}
                  className="fill-ink-2 stroke-surface text-xs font-medium"
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {text}
                </text>
              );
            })}

            {marked && (
              <g>
                <line x1={marked.x} x2={marked.x} y1={top} y2={height - bottom} className="stroke-ink-2" strokeWidth={1} />
                <circle cx={marked.x} cy={marked.y} r={6} className="fill-brand stroke-surface" strokeWidth={2} />
              </g>
            )}
          </svg>
        )}

        {marked && shown !== null && (
          <div
            aria-hidden="true" // the slider's aria-valuetext says the same
            data-testid="chart-tooltip"
            className="pointer-events-none absolute top-1 z-10 rounded-control border border-line bg-surface px-3 py-2 text-sm whitespace-nowrap shadow-pop"
            style={
              marked.x > width / 2
                ? { right: width - marked.x + 12 }
                : { left: marked.x + 12 }
            }
          >
            <p className="font-semibold">{format(current.value)}</p>
            <p className="text-ink-2">
              {formatDay(current.day)}
              {current.note ? ` · ${current.note}` : ""}
            </p>
          </div>
        )}
      </div>

      {table && (
        <Disclosure summary="Mostra i dati in tabella">
          <div role="group" aria-label={`${label}: tabella`} tabIndex={TAB_STOP} className="max-h-64 overflow-y-auto rounded-control">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">{label}</caption>
              <thead>
                <tr className="border-b border-line text-ink-2">
                  <th scope="col" className="py-1.5 pr-4 font-medium">
                    Giorno
                  </th>
                  <th scope="col" className="py-1.5 pr-4 font-medium">
                    {table.value}
                  </th>
                  {table.note && (
                    <th scope="col" className="py-1.5 font-medium">
                      {table.note}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.day} className="border-b border-line last:border-0">
                    <th scope="row" className="py-1.5 pr-4 font-normal">
                      {formatDay(p.day)}
                    </th>
                    <td className="py-1.5 pr-4 tabular-nums">{format(p.value)}</td>
                    {table.note && <td className="py-1.5 text-ink-2">{p.note ?? ""}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Disclosure>
      )}
    </div>
  );
}
