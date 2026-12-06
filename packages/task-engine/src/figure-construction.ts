import { z } from 'zod';
import { FigureError, label, num, type Prim, type Pt } from './figure-base.ts';

/**
 * Plane constructions (ADR-0015): points by coordinates, segments, rays and lines through them,
 * angle arcs, right-angle marks, equal-length ticks and parallel marks — for the first geometry
 * topics (Г7.1, Г7.4), where a triangle or a quadrilateral is not enough. Coordinates are only a
 * layout: the figure is drawn to scale but carries no axes.
 */
const ref = label.min(1);
export const constructionSchema = z.object({
  kind: z.literal('construction'),
  points: z
    .array(
      z.object({
        name: ref,
        at: z.tuple([num, num]),
        /** A helper point: no dot and no name (e.g. a point a ray goes through). */
        hidden: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(10),
  segments: z
    .array(
      z.object({
        from: ref,
        to: ref,
        label: label.optional(),
        dash: z.boolean().optional(),
        /** Where the label sits along the segment, from `from` (0) to `to` (1): crossing diagonals. */
        at: z.number().min(0.1).max(0.9).optional(),
      }),
    )
    .max(8)
    .default([]),
  /** A ray from a point through another, drawn a little past the figure. */
  rays: z
    .array(z.object({ from: ref, through: ref, label: label.optional() }))
    .max(6)
    .default([]),
  /** A straight line through two points, drawn past both. */
  lines: z
    .array(z.object({ through: z.tuple([ref, ref]), label: label.optional() }))
    .max(4)
    .default([]),
  /**
   * Angle at a point between the directions to two others: an arc with a label, `arcs` = 2 or 3
   * for equal angles, or the square mark of a right angle.
   */
  angles: z
    .array(
      z.object({
        at: ref,
        from: ref,
        to: ref,
        s: label.optional(),
        arcs: z.number().int().min(1).max(3).default(1),
        right: z.boolean().default(false),
      }),
    )
    .max(4)
    .default([]),
  /** Circles by a centre point and a radius. */
  circles: z
    .array(z.object({ at: ref, r: num }))
    .max(3)
    .default([]),
  /** Equal segments: `n` short strokes across the middle. */
  ticks: z
    .array(z.object({ from: ref, to: ref, n: z.number().int().min(1).max(3).default(1) }))
    .max(6)
    .default([]),
  /** Parallel segments: `n` small arrowheads in the middle, pointing from `from` to `to`. */
  parallel: z
    .array(z.object({ from: ref, to: ref, n: z.number().int().min(1).max(3).default(1) }))
    .max(4)
    .default([]),
});
export type ConstructionSpec = z.infer<typeof constructionSchema>;

const sub = (p: Pt, q: Pt): Pt => [p[0] - q[0], p[1] - q[1]];
const add = (p: Pt, q: Pt): Pt => [p[0] + q[0], p[1] + q[1]];
const mul = (p: Pt, k: number): Pt => [p[0] * k, p[1] * k];
const unit = (p: Pt): Pt => {
  const l = Math.hypot(p[0], p[1]);
  if (l < 1e-12) throw new FigureError('two points coincide');
  return [p[0] / l, p[1] / l];
};

export function constructionPrims(
  spec: ConstructionSpec,
  n: (v: string | number) => number,
  L: (s: string | undefined) => string | undefined,
): Prim[] {
  const pts = new Map<string, Pt>();
  for (const p of spec.points) {
    if (pts.has(p.name)) throw new FigureError(`duplicate point ${p.name}`);
    const at: Pt = [n(p.at[0]), n(p.at[1])];
    if (!at.every(Number.isFinite)) throw new FigureError(`point ${p.name} is undefined`);
    pts.set(p.name, at);
  }
  const get = (name: string) => {
    const p = pts.get(name);
    if (!p) throw new FigureError(`unknown point ${name}`);
    return p;
  };
  const rings = spec.circles.map((c) => {
    const r = n(c.r);
    if (!(r > 0) || !Number.isFinite(r)) throw new FigureError('circle radius must be positive');
    return { c: get(c.at), r };
  });
  const all = [
    ...pts.values(),
    ...rings.flatMap(({ c, r }): Pt[] => [add(c, [r, r]), sub(c, [r, r])]),
  ];
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const size = Math.max(1, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const g = size * 0.06;
  const centre: Pt = [
    xs.reduce((s, x) => s + x, 0) / xs.length,
    ys.reduce((s, y) => s + y, 0) / ys.length,
  ];
  const away = (p: Pt, d: number): Pt => {
    const v = sub(p, centre);
    const l = Math.hypot(...v);
    return l < size * 0.02 ? add(p, [d * 0.7, d * 0.7]) : add(p, mul(v, d / l));
  };
  /** Left of the direction a → b, at the middle. */
  const beside = (a: Pt, b: Pt, d: number, t = 0.5): Pt => {
    const u = unit(sub(b, a));
    return add(add(a, mul(sub(b, a), t)), [-u[1] * d, u[0] * d]);
  };

  const out: Prim[] = rings.map(({ c, r }): Prim => ({ t: 'circle', c, r, tone: 'ink' }));
  const ext = size * 0.25;
  for (const l of spec.lines) {
    const [a, b] = [get(l.through[0]), get(l.through[1])];
    const u = unit(sub(b, a));
    const p = sub(a, mul(u, ext));
    const q = add(b, mul(u, ext));
    out.push({ t: 'line', a: p, b: q, tone: 'ink' });
    if (l.label) out.push({ t: 'text', at: add(q, [-u[1] * g, u[0] * g]), s: L(l.label)! });
  }
  for (const r of spec.rays) {
    const [a, b] = [get(r.from), get(r.through)];
    const u = unit(sub(b, a));
    const q = add(b, mul(u, ext));
    out.push({ t: 'line', a, b: q, tone: 'ink' });
    if (r.label) out.push({ t: 'text', at: add(q, [-u[1] * g, u[0] * g]), s: L(r.label)! });
  }
  for (const s of spec.segments) {
    const [a, b] = [get(s.from), get(s.to)];
    unit(sub(b, a));
    out.push({ t: 'line', a, b, tone: 'ink', dash: s.dash });
    if (s.label) {
      // On the outer side of the segment, away from the centre of the figure. Points on one line
      // (a tie) get the label below, while their names go above.
      const t = s.at ?? 0.5;
      const left = beside(a, b, g, t);
      const right = beside(b, a, g, 1 - t);
      const below = left[1] < right[1] ? left : right;
      const dl = Math.hypot(...sub(left, centre));
      const dr = Math.hypot(...sub(right, centre));
      const far = Math.abs(dl - dr) < size * 1e-6 ? below === left : dl > dr;
      out.push({ t: 'text', at: far ? left : right, s: L(s.label)! });
    }
  }
  for (const t of spec.ticks) {
    const [a, b] = [get(t.from), get(t.to)];
    const u = unit(sub(b, a));
    const nrm: Pt = [-u[1], u[0]];
    const m = mul(add(a, b), 0.5);
    for (let i = 0; i < t.n; i++) {
      const c = add(m, mul(u, (i - (t.n - 1) / 2) * g * 0.35));
      out.push({
        t: 'line',
        a: add(c, mul(nrm, g * 0.3)),
        b: sub(c, mul(nrm, g * 0.3)),
        tone: 'ink',
        width: 1.4,
      });
    }
  }
  for (const t of spec.parallel) {
    const [a, b] = [get(t.from), get(t.to)];
    const u = unit(sub(b, a));
    const nrm: Pt = [-u[1], u[0]];
    const m = mul(add(a, b), 0.5);
    for (let i = 0; i < t.n; i++) {
      const tip = add(m, mul(u, (i - (t.n - 1) / 2) * g * 0.4 + g * 0.2));
      const back = sub(tip, mul(u, g * 0.35));
      out.push({
        t: 'poly',
        pts: [add(back, mul(nrm, g * 0.25)), tip, sub(back, mul(nrm, g * 0.25))],
        tone: 'ink',
      });
    }
  }
  for (const an of spec.angles) {
    const v = get(an.at);
    const u1 = unit(sub(get(an.from), v));
    const u2 = unit(sub(get(an.to), v));
    if (an.right) {
      out.push({ t: 'mark', at: v, u: u1, v: u2, size: g * 0.6 });
      continue;
    }
    let a0 = Math.atan2(u1[1], u1[0]);
    const a1 = Math.atan2(u2[1], u2[0]);
    let d = a1 - a0;
    while (d <= -Math.PI) d += 2 * Math.PI;
    while (d > Math.PI) d -= 2 * Math.PI;
    if (Math.abs(d) < 1e-9) throw new FigureError('zero angle');
    if (d < 0) a0 = a1;
    const span = Math.abs(d);
    // Small angles of a small part of the figure get a smaller arc, so labels do not run together.
    const near = Math.min(Math.hypot(...sub(get(an.from), v)), Math.hypot(...sub(get(an.to), v)));
    const r = Math.min(g * 2, near * 0.22);
    for (let i = 0; i < an.arcs; i++)
      out.push({ t: 'arc', c: v, r: r + i * g * 0.25, a0, a1: a0 + span, tone: 'accent' });
    if (an.s) {
      const m = a0 + span / 2;
      const rr = r + (an.arcs - 1) * g * 0.25 + Math.min(g * 1.3, r * 0.7);
      out.push({
        t: 'text',
        at: [v[0] + rr * Math.cos(m), v[1] + rr * Math.sin(m)],
        s: L(an.s)!,
        tone: 'accent',
      });
    }
  }
  /**
   * The name goes where no drawn line leaves the point: of 16 directions, the one farthest (in
   * angle) from every line through the point and from the middle of each angle arc at it; ties go
   * away from the centre of the figure.
   */
  const nameAt = (name: string, at: Pt): Pt => {
    const dirs: number[] = [];
    const eps = size * 1e-6;
    const along = (a: Pt, b: Pt, kind: 'segment' | 'ray' | 'line') => {
      const u = unit(sub(b, a));
      const w = sub(at, a);
      if (Math.abs(w[0] * u[1] - w[1] * u[0]) > eps) return;
      const t = w[0] * u[0] + w[1] * u[1];
      const len = Math.hypot(...sub(b, a));
      const end = kind === 'segment' ? len : Infinity;
      const start = kind === 'line' ? -Infinity : 0;
      if (t < start - eps || t > end + eps) return;
      if (t < end - eps) dirs.push(Math.atan2(u[1], u[0]));
      if (t > start + eps) dirs.push(Math.atan2(-u[1], -u[0]));
    };
    spec.segments.forEach((x) => along(get(x.from), get(x.to), 'segment'));
    spec.rays.forEach((x) => along(get(x.from), get(x.through), 'ray'));
    spec.lines.forEach((x) => along(get(x.through[0]), get(x.through[1]), 'line'));
    for (const an of spec.angles) {
      if (an.at !== name) continue;
      const u = add(unit(sub(get(an.from), at)), unit(sub(get(an.to), at)));
      if (Math.hypot(...u) > 1e-9) dirs.push(Math.atan2(u[1], u[0]));
    }
    const out0 = sub(at, centre);
    const outA = Math.hypot(...out0) < size * 0.02 ? Math.PI / 4 : Math.atan2(out0[1], out0[0]);
    const gap = (a: number, b: number) => {
      const d = Math.abs(((a - b) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      return Math.min(d, 2 * Math.PI - d);
    };
    let best = outA;
    let score = -Infinity;
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const free = dirs.length ? Math.min(...dirs.map((d) => gap(a, d))) : Math.PI;
      const sc = Math.min(free, Math.PI / 2) * 10 - gap(a, outA);
      if (sc > score + 1e-9) [best, score] = [a, sc];
    }
    return add(at, [g * Math.cos(best), g * Math.sin(best)]);
  };
  for (const p of spec.points) {
    if (p.hidden) continue;
    const at = get(p.name);
    out.push({ t: 'dot', at, tone: 'ink' });
    out.push({ t: 'text', at: nameAt(p.name, at), s: p.name });
  }
  return out;
}
