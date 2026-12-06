import { z } from 'zod';
import { FigureError, label, num, type Prim, type Tone } from './figure-base.ts';

/**
 * A number line (ADR-0015): ticks with numbers, closed (•) and open (○) points, hatched intervals
 * (up to three rows with different slant — a system of inequalities), signs over intervals (the
 * method of intervals) and arrows above the line (bodies moving along a road). The template draws
 * only what the statement gives: the solution set of an inequality asked for is never shaded.
 */
const end = z.union([num, z.literal('-inf'), z.literal('inf')]);
export const numberlineSchema = z.object({
  kind: z.literal('numberline'),
  from: num,
  to: num,
  /** Tick step; by default a round step giving about 6–10 ticks. */
  step: num.optional(),
  /** Write the numbers under the ticks. */
  numbers: z.boolean().default(true),
  /** Name of the axis at its arrow (x, м, t). */
  axis: label.optional(),
  points: z
    .array(
      z.object({
        x: num,
        open: z.boolean().default(false),
        /** Text under the point instead of its value ("a", "x₁", "А"); '' — no text. */
        label: label.optional(),
      }),
    )
    .max(8)
    .default([]),
  intervals: z
    .array(
      z.object({
        from: end,
        to: end,
        row: z.number().int().min(0).max(2).default(0),
      }),
    )
    .max(4)
    .default([]),
  /** Signs over intervals: `at` is a point inside the interval. */
  signs: z
    .array(z.object({ at: num, s: z.enum(['+', '-']) }))
    .max(6)
    .default([]),
  /** Arrows above the line, e.g. velocities of bodies; `row` lifts the arrow. */
  arrows: z
    .array(
      z.object({
        from: num,
        to: num,
        label: label.optional(),
        row: z.number().int().min(0).max(2).default(0),
      }),
    )
    .max(4)
    .default([]),
});
export type NumberlineSpec = z.infer<typeof numberlineSchema>;

const W = 10;
const ROW_TONE: Tone[] = ['accent', 'info', 'success'];

function niceStep(span: number) {
  const raw = span / 8;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
}

const fmt = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return (Object.is(r, -0) ? 0 : r).toString().replace('-', '−').replace('.', ',');
};

export function numberlinePrims(
  spec: NumberlineSpec,
  n: (v: string | number) => number,
  L: (s: string | undefined) => string | undefined,
): Prim[] {
  const a = n(spec.from);
  const b = n(spec.to);
  if (!(Number.isFinite(a) && Number.isFinite(b) && b > a)) throw new FigureError('empty range');
  const u = W / (b - a);
  const X = (v: number) => (v - a) * u;
  const inside = (v: number, what: string) => {
    if (!Number.isFinite(v) || v < a - 1e-9 || v > b + 1e-9)
      throw new FigureError(`${what} is outside the line`);
    return v;
  };
  const out: Prim[] = [];

  // Hatching first, under the line and the points.
  const rows = new Set<number>();
  for (const iv of spec.intervals) {
    const lo = iv.from === '-inf' ? -Infinity : inside(n(iv.from), 'interval');
    const hi = iv.to === 'inf' ? Infinity : inside(n(iv.to), 'interval');
    if (iv.from === 'inf' || iv.to === '-inf' || !(hi > lo))
      throw new FigureError('empty interval');
    const x0 = Number.isFinite(lo) ? X(lo) : -0.5;
    const x1 = Number.isFinite(hi) ? X(hi) : W + 0.5;
    const h = 0.5 + iv.row * 0.35;
    const slant = iv.row % 2 ? -0.22 : 0.22;
    const tone = ROW_TONE[iv.row]!;
    rows.add(iv.row);
    // Slanted strokes from the line up to the band, all inside the interval.
    for (let x = x0 + Math.max(0, -slant); x + Math.max(0, slant) <= x1 + 1e-9; x += 0.24)
      out.push({ t: 'line', a: [x, 0], b: [x + slant, h], tone, width: 1 });
    out.push({ t: 'line', a: [x0, h], b: [x1, h], tone, width: 1.2 });
  }

  // The axis, broken around open points so they read as hollow.
  const open = spec.points
    .filter((p) => p.open)
    .map((p) => X(inside(n(p.x), 'point')))
    .sort((p, q) => p - q);
  const r = 0.13;
  let x = -0.5;
  for (const o of open) {
    if (o - r > x) out.push({ t: 'line', a: [x, 0], b: [o - r, 0], tone: 'ink' });
    x = Math.max(x, o + r);
  }
  out.push({ t: 'arrow', a: [x, 0], b: [W + 0.7, 0], tone: 'ink' });
  if (spec.axis) out.push({ t: 'text', at: [W + 0.9, 0], s: L(spec.axis)!, anchor: 'start' });

  const step = spec.step === undefined ? niceStep(b - a) : n(spec.step);
  if (!(step > 0) || (b - a) / step > 40) throw new FigureError('bad tick step');
  const marked = spec.points.map((p) => n(p.x));
  const k0 = Math.ceil(a / step - 1e-9);
  const k1 = Math.floor(b / step + 1e-9);
  // Numbers are about 0.22 units per character: write every `every`-th one so they do not touch.
  const chars = Math.max(fmt(k0 * step).length, fmt(k1 * step).length, fmt(step).length);
  const every = Math.max(1, Math.ceil((chars * 0.3 + 0.35) / (step * u)));
  for (let k = k0; k <= k1; k++) {
    const v = k * step;
    out.push({ t: 'line', a: [X(v), -0.1], b: [X(v), 0.1], tone: 'ink', width: 1.2 });
    // A point's own text replaces the number under its tick.
    if (spec.numbers && k % every === 0 && !marked.some((m) => Math.abs(m - v) * u < 0.6))
      out.push({ t: 'text', at: [X(v), -0.55], s: fmt(v), tone: 'muted' });
  }

  for (const p of spec.points) {
    const v = inside(n(p.x), 'point');
    const at: [number, number] = [X(v), 0];
    if (p.open) out.push({ t: 'circle', c: at, r, tone: 'ink' });
    else out.push({ t: 'dot', at, tone: 'ink' });
    const s = p.label === undefined ? fmt(v) : L(p.label);
    if (s) out.push({ t: 'text', at: [at[0], -0.55], s });
  }

  const above = rows.size ? 0.5 + Math.max(...rows) * 0.35 + 0.45 : 0.55;
  for (const sg of spec.signs)
    out.push({
      t: 'text',
      at: [X(inside(n(sg.at), 'sign')), above],
      s: sg.s === '+' ? '+' : '−',
      tone: sg.s === '+' ? 'success' : 'accent',
    });
  for (const ar of spec.arrows) {
    const p = X(inside(n(ar.from), 'arrow'));
    const q = X(inside(n(ar.to), 'arrow'));
    if (Math.abs(q - p) < 1e-9) throw new FigureError('zero arrow');
    const y = above + 0.15 + ar.row * 0.9;
    out.push({ t: 'arrow', a: [p, y], b: [q, y], tone: 'accent' });
    if (ar.label)
      out.push({ t: 'text', at: [(p + q) / 2, y + 0.45], s: L(ar.label)!, tone: 'accent' });
  }
  return out;
}
