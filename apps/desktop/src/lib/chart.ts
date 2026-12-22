// Geometry of the trend charts: pure functions, no DOM.

/** One value per calendar day. */
export interface ChartPoint {
  /** ISO day, "2026-12-12". */
  day: string;
  value: number;
  /** Extra context for the tooltip and the table ("3 tentativi"). */
  note?: string;
}

const MS_PER_DAY = 86_400_000;

/** Days since the epoch for an ISO day: a calendar position, independent of the time zone. */
export function dayNumber(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return Number.NaN;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / MS_PER_DAY);
}

/** Maps [d0, d1] onto [r0, r1]; an empty domain maps everything to the middle of the range. */
export function scaleLinear(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  if (d1 === d0) return () => (r0 + r1) / 2;
  return (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
}

/**
 * Round axis values covering [min, max]: steps of 1, 2 or 5 times a power of ten, about `count`
 * of them. The first is at or below min, the last at or above max.
 */
export function niceTicks(min: number, max: number, count: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max <= min) max = min + 1;
  const rough = (max - min) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const first = Math.floor(min / step) * step;
  const ticks: number[] = [];
  // Rounding keeps 0.1 + 0.2 style noise out of the labels.
  for (let v = first; v < max + step; v += step) {
    ticks.push(Number(v.toFixed(6)));
    if (v >= max) break;
  }
  return ticks;
}

/** Index of the value closest to `x`; -1 for an empty list. */
export function nearestIndex(xs: readonly number[], x: number): number {
  let best = -1;
  let distance = Number.POSITIVE_INFINITY;
  xs.forEach((value, i) => {
    const d = Math.abs(value - x);
    if (d < distance) {
      distance = d;
      best = i;
    }
  });
  return best;
}

export interface XY {
  x: number;
  y: number;
}

const n = (v: number): string => v.toFixed(1);

/** SVG path through the points, in order. */
export function linePath(points: readonly XY[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${n(p.x)} ${n(p.y)}`).join(" ");
}

/** SVG path of the area between the line and a horizontal baseline. */
export function areaPath(points: readonly XY[], baseline: number): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return "";
  return `${linePath(points)} L${n(last.x)} ${n(baseline)} L${n(first.x)} ${n(baseline)} Z`;
}

/** A rectangle in chart coordinates (y grows downwards). */
export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** How finely a line is walked when looking for what it crosses, in pixels. */
const WALK_PX = 3;

/** True when the line through `points` stays out of the box: a label can sit there unobstructed. */
export function boxIsClear(points: readonly { x: number; y: number }[], box: Box): boolean {
  const inside = (x: number, y: number) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[i + 1] ?? a;
    if (!a || !b) continue;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / WALK_PX));
    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      if (inside(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
    }
  }
  return true;
}
