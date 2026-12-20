'use client';

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

/**
 * Width of an element in CSS pixels (updates on resize). Drawings use it as their viewBox width,
 * so one unit is one pixel and labels keep their size on phones and wide screens alike.
 */
export function useMeasuredWidth<T extends HTMLElement>(
  fallback: number,
): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(Math.max(240, Math.round(el.clientWidth)));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** "Nice" tick step for an axis of the given length. */
export function niceStep(max: number, target = 5): number {
  if (!(max > 0)) return 1;
  const raw = max / target;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
}

export function ticks(max: number, target = 5): number[] {
  const step = niceStep(max, target);
  const out: number[] = [];
  // The last tick is the first one at or above `max`, so the data always fits inside the grid.
  for (let i = 0; ; i++) {
    const v = Number((i * step).toFixed(6));
    out.push(v);
    if (v >= max - step * 1e-9) break;
  }
  return out;
}

/** Ticks over [min, max] for an axis that does not start at zero (min > 0). */
export function rangeTicks(min: number, max: number, target = 5): number[] {
  if (!(min > 0) || !(max > min)) return ticks(max, target);
  const step = niceStep(max - min, target);
  const out: number[] = [];
  for (let i = Math.floor(min / step + 1e-9); out.length < 100; i++) {
    const v = Number((i * step).toFixed(6));
    out.push(v);
    if (v >= max - step * 1e-9) break;
  }
  return out;
}

/**
 * Value, slope and area (trapezoids from the first point) of a polyline at x — for the chart
 * probe. Exported for tests.
 */
export function readSeries(series: { x: number; y: number }[], x: number) {
  let i = 1;
  while (i < series.length - 1 && series[i]!.x < x) i++;
  const a = series[i - 1]!;
  const b = series[i]!;
  const k = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x);
  const y = a.y + k * (b.y - a.y);
  const slope = b.x === a.x ? 0 : (b.y - a.y) / (b.x - a.x);
  let area = 0;
  const upTo = series.slice(0, i);
  for (let j = 1; j < upTo.length; j++)
    area += ((upTo[j]!.y + upTo[j - 1]!.y) / 2) * (upTo[j]!.x - upTo[j - 1]!.x);
  area += ((a.y + y) / 2) * (x - a.x);
  return { x, y, slope, area, upTo: [...upTo, { x, y }] };
}

const H = 240;
const M = { l: 48, r: 16, t: 12, b: 40 };
const fmt = (n: number) => String(Number(n.toFixed(2))).replace('.', ',');
/** Tick labels keep the digits of small steps (refractive index 1,515; 1,52…). */
const tickFmt = (n: number) => String(Number(n.toFixed(4))).replace('.', ',');

/**
 * Dependency chart in plain SVG (no chart library): axes, grid, the line and the current point.
 * Axes start at zero (or at `xMin` / a positive `yMin`); limits are fixed by the caller so the scale
 * does not jump while playing.
 */
export function GameChart({
  title,
  xLabel,
  yLabel,
  series,
  xMax,
  yMax,
  marker,
  description,
  more,
  label,
  yMin = 0,
  xMin = 0,
  probe,
}: {
  title: string;
  xLabel: string;
  yLabel: string;
  series: { x: number; y: number }[];
  xMax: number;
  yMax: number;
  marker?: { x: number; y: number };
  description: string;
  /** Extra lines with a legend (e.g. kinetic and potential energy). */
  more?: {
    points: { x: number; y: number }[];
    tone: 'info' | 'success' | 'muted';
    label: string;
  }[];
  /** Legend label of the main line (shown when there are extra lines). */
  label?: string;
  /** Lower bound of the y axis (negative for oscillations); below zero the ticks reach just past it. */
  yMin?: number;
  /** Lower bound of the x axis when the quantity does not start at zero (wavelength 400…700 nm). */
  xMin?: number;
  /**
   * Interactive reading (lab kit, ADR-0017): a cursor with the value under it, and toggles for the
   * tangent at the cursor (slope) and the shaded area under the line from its start to the cursor.
   */
  probe?: { tangent: string; area: string; slope: string; areaValue: string };
}) {
  const [cursor, setCursor] = useState<number | null>(null);
  const [showTangent, setShowTangent] = useState(false);
  const [showArea, setShowArea] = useState(false);
  const [ref, W] = useMeasuredWidth<HTMLElement>(560);
  const xs = rangeTicks(xMin, xMax, W < 400 ? 4 : 6);
  const ysUp = yMin > 0 ? rangeTicks(yMin, yMax, 5) : ticks(yMax, yMin < 0 ? 3 : 5);
  // Below zero the ticks go with the same step only as far as yMin needs (symmetric when yMin = −yMax).
  const step = ysUp[1] ?? 1;
  const down: number[] = [];
  for (let v = step; yMin < 0 && down.length < 40; v += step) {
    down.push(-Number(v.toFixed(6)));
    if (v >= -yMin - step * 1e-9) break;
  }
  const ys = [...down.reverse(), ...ysUp];
  const xTop = xs[xs.length - 1]! || 1;
  const xLeft = xs[0]!;
  const xSpan = xTop - xLeft || 1;
  const yTop = ys[ys.length - 1]! || 1;
  const yBottom = ys[0]!;
  const px = (x: number) => M.l + ((x - xLeft) / xSpan) * (W - M.l - M.r);
  const py = (y: number) => H - M.b - ((y - yBottom) / (yTop - yBottom)) * (H - M.t - M.b);
  const path = (pts: { x: number; y: number }[]) =>
    pts.map((p, i) => `${i ? 'L' : 'M'}${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join('');
  const d = path(series);
  const probeAt =
    cursor === null || !probe || series.length < 2 ? null : readSeries(series, cursor);
  const onPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!probe || series.length < 2) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = xLeft + ((((e.clientX - box.left) / box.width) * W - M.l) / (W - M.l - M.r)) * xSpan;
    const first = series[0]!.x;
    const last = series[series.length - 1]!.x;
    setCursor(Math.min(last, Math.max(first, x)));
  };
  const toneClass = {
    info: 'stroke-info',
    success: 'stroke-success',
    muted: 'stroke-text-muted',
  } as const;

  return (
    <figure ref={ref} className="flex flex-col gap-1">
      <figcaption data-chart-title="" className="text-sm font-medium text-text-muted">
        {title}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${title}. ${description}`}
        className={probe ? 'w-full touch-none' : 'w-full'}
        onPointerMove={probe ? onPointer : undefined}
        onPointerDown={probe ? onPointer : undefined}
      >
        <g className="text-border" stroke="currentColor" strokeWidth="1">
          {xs.map((v) => (
            <line key={`x${v}`} x1={px(v)} x2={px(v)} y1={M.t} y2={H - M.b} />
          ))}
          {ys.map((v) => (
            <line key={`y${v}`} x1={M.l} x2={W - M.r} y1={py(v)} y2={py(v)} />
          ))}
        </g>
        <g className="font-num fill-text-muted text-xs">
          {xs.map((v) => (
            <text key={`xt${v}`} x={px(v)} y={H - M.b + 14} textAnchor="middle">
              {tickFmt(v)}
            </text>
          ))}
          {ys.map((v) => (
            <text key={`yt${v}`} x={M.l - 6} y={py(v) + 3} textAnchor="end">
              {tickFmt(v)}
            </text>
          ))}
          <text x={(M.l + W - M.r) / 2} y={H - 6} textAnchor="middle">
            {xLabel}
          </text>
          <text
            x={10}
            y={(M.t + H - M.b) / 2}
            textAnchor="middle"
            transform={`rotate(-90 10 ${(M.t + H - M.b) / 2})`}
          >
            {yLabel}
          </text>
        </g>
        {(more ?? []).map((m) => (
          <path
            key={m.label}
            d={path(m.points)}
            fill="none"
            className={toneClass[m.tone]}
            strokeWidth="2"
            strokeDasharray={m.tone === 'muted' ? '5 4' : undefined}
          />
        ))}
        {probeAt && showArea ? (
          <path
            d={`${path(probeAt.upTo)}L${px(probeAt.x).toFixed(1)},${py(Math.max(yBottom, 0)).toFixed(1)}L${px(series[0]!.x).toFixed(1)},${py(Math.max(yBottom, 0)).toFixed(1)}Z`}
            className="fill-accent/15"
            data-testid="chart-area"
          />
        ) : null}
        <path
          d={d}
          fill="none"
          className="stroke-accent"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {probeAt ? (
          <g data-testid="chart-cursor">
            <line
              x1={px(probeAt.x)}
              x2={px(probeAt.x)}
              y1={M.t}
              y2={H - M.b}
              className="stroke-text-muted"
              strokeDasharray="3 3"
            />
            {showTangent ? (
              <line
                x1={px(probeAt.x - xSpan * 0.15)}
                y1={py(probeAt.y - probeAt.slope * xSpan * 0.15)}
                x2={px(probeAt.x + xSpan * 0.15)}
                y2={py(probeAt.y + probeAt.slope * xSpan * 0.15)}
                className="stroke-info"
                strokeWidth="2"
                data-testid="chart-tangent"
              />
            ) : null}
            <circle
              cx={px(probeAt.x)}
              cy={py(probeAt.y)}
              r="4"
              className="fill-surface stroke-accent"
              strokeWidth="2"
            />
          </g>
        ) : null}
        {marker ? (
          <circle
            cx={px(marker.x)}
            cy={py(marker.y)}
            r="5"
            className="fill-accent stroke-surface"
            strokeWidth="2"
          />
        ) : null}
      </svg>
      {probe && series.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            aria-pressed={showTangent}
            onClick={() => setShowTangent((v) => !v)}
            className={`min-h-11 rounded-md border px-3 ${showTangent ? 'border-accent bg-accent text-accent-contrast' : 'border-border text-text-muted'}`}
          >
            {probe.tangent}
          </button>
          <button
            type="button"
            aria-pressed={showArea}
            onClick={() => setShowArea((v) => !v)}
            className={`min-h-11 rounded-md border px-3 ${showArea ? 'border-accent bg-accent text-accent-contrast' : 'border-border text-text-muted'}`}
          >
            {probe.area}
          </button>
          {probeAt ? (
            <span
              className="font-num tabular-nums text-text-muted"
              aria-live="polite"
              data-testid="chart-readout"
            >
              {xLabel.split(',')[0]} = {fmt(probeAt.x)}; {yLabel.split(',')[0]} = {fmt(probeAt.y)}
              {showTangent ? `; ${probe.slope} = ${fmt(probeAt.slope)}` : ''}
              {showArea ? `; ${probe.areaValue} = ${fmt(probeAt.area)}` : ''}
            </span>
          ) : null}
        </div>
      ) : null}
      {more?.length ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
          {label ? (
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-0.5 w-4 bg-accent" />
              {label}
            </li>
          ) : null}
          {more.map((m) => (
            <li key={m.label} className="flex items-center gap-1.5">
              <span
                aria-hidden
                className={`inline-block h-0.5 w-4 ${m.tone === 'info' ? 'bg-info' : m.tone === 'success' ? 'bg-success' : 'bg-text-muted'}`}
              />
              {m.label}
            </li>
          ))}
        </ul>
      ) : null}
    </figure>
  );
}
