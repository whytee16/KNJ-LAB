import { z } from 'zod';
import { FigureError, label, num, type Prim, type Pt, type Tone } from './figure-base.ts';

/**
 * Charges and fields (ADR-0015): point charges, a uniform electric field (parallel arrows), a
 * magnetic field into or out of the page (× or ⊙ grid), wires seen end-on, a straight conductor
 * with current, and vectors of velocity, force or field strength at points. Coordinates are in a
 * frame of `w` × `h` units, y up. The answer — e.g. the direction of a force asked for — is simply
 * not drawn by the template.
 */
const pt = z.tuple([num, num]);
export const fieldSchema = z.object({
  kind: z.literal('field'),
  w: num.default(8),
  h: num.default(6),
  /** A uniform field over the frame: E with a direction in degrees, or B into / out of the page. */
  uniform: z
    .object({
      type: z.enum(['E', 'B_in', 'B_out']),
      angle: num.default(0),
      label: label.optional(),
    })
    .optional(),
  charges: z
    .array(z.object({ at: pt, sign: z.enum(['+', '-']), label: label.optional() }))
    .max(4)
    .default([]),
  /** A wire perpendicular to the page: current into (×) or out of (⊙) it. */
  wires: z
    .array(z.object({ at: pt, current: z.enum(['in', 'out']), label: label.optional() }))
    .max(3)
    .default([]),
  /** A straight conductor in the page; the arrow in the middle shows the current. */
  conductors: z
    .array(z.object({ from: pt, to: pt, label: label.optional() }))
    .max(2)
    .default([]),
  /** Vectors from a point: v — velocity, F — force, E — field strength (colour only). */
  vectors: z
    .array(
      z.object({
        at: pt,
        angle: num,
        size: num.default(2),
        kind: z.enum(['v', 'F', 'E']).default('F'),
        label: label.optional(),
      }),
    )
    .max(4)
    .default([]),
  /** Plain named points (a point where the field is asked for, a particle without a sign). */
  points: z
    .array(z.object({ at: pt, label: label.optional() }))
    .max(4)
    .default([]),
});
export type FieldSpec = z.infer<typeof fieldSchema>;

const TONE: Record<'v' | 'F' | 'E', Tone> = { v: 'success', F: 'accent', E: 'info' };
const rad = (deg: number) => (deg * Math.PI) / 180;

/** The part of the line p + t·u inside the box [0, w] × [0, h], if any. */
function clip(p: Pt, u: Pt, w: number, h: number): [Pt, Pt] | undefined {
  let t0 = -Infinity;
  let t1 = Infinity;
  for (const [pc, uc, hi] of [
    [p[0], u[0], w],
    [p[1], u[1], h],
  ] as const) {
    if (Math.abs(uc) < 1e-12) {
      if (pc < 0 || pc > hi) return undefined;
      continue;
    }
    const a = (0 - pc) / uc;
    const b = (hi - pc) / uc;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (t1 - t0 < 1e-9) return undefined;
  return [
    [p[0] + u[0] * t0, p[1] + u[1] * t0],
    [p[0] + u[0] * t1, p[1] + u[1] * t1],
  ];
}

export function fieldPrims(
  spec: FieldSpec,
  n: (v: string | number) => number,
  L: (s: string | undefined) => string | undefined,
): Prim[] {
  const w = n(spec.w);
  const h = n(spec.h);
  if (!(w > 0 && h > 0)) throw new FigureError('frame must be positive');
  const P = (p: [string | number, string | number]): Pt => {
    const q: Pt = [n(p[0]), n(p[1])];
    if (!q.every(Number.isFinite)) throw new FigureError('point is undefined');
    return q;
  };
  const out: Prim[] = [];
  const s = Math.min(w, h);
  const cross = (c: Pt, r: number, tone: Tone) => {
    const d = r * Math.SQRT1_2;
    out.push({ t: 'line', a: [c[0] - d, c[1] - d], b: [c[0] + d, c[1] + d], tone, width: 1.4 });
    out.push({ t: 'line', a: [c[0] - d, c[1] + d], b: [c[0] + d, c[1] - d], tone, width: 1.4 });
  };

  const u = spec.uniform;
  // A uniform field fills a frame of w × h.
  if (u)
    out.push({
      t: 'poly',
      pts: [
        [0, 0],
        [w, 0],
        [w, h],
        [0, h],
      ],
      closed: true,
      tone: 'muted',
    });
  if (u?.type === 'E') {
    const a = rad(n(u.angle));
    const dir: Pt = [Math.cos(a), Math.sin(a)];
    const nrm: Pt = [-dir[1], dir[0]];
    const c: Pt = [w / 2, h / 2];
    const step = s / 4;
    const half = Math.hypot(w, h) / 2;
    for (let k = -Math.ceil(half / step); k <= Math.ceil(half / step); k++) {
      // Lines run between the centre rows, so a charge in the middle sits between two of them.
      const p: Pt = [c[0] + nrm[0] * (k + 0.5) * step, c[1] + nrm[1] * (k + 0.5) * step];
      const seg = clip(p, dir, w, h);
      if (!seg || Math.hypot(seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]) < s * 0.3) continue;
      out.push({ t: 'arrow', a: seg[0], b: seg[1], tone: 'info' });
    }
    if (u.label)
      out.push({
        t: 'text',
        at: [w - s * 0.08, h + s * 0.08],
        s: L(u.label)!,
        anchor: 'end',
        tone: 'info',
      });
  } else if (u) {
    const step = s / 4;
    for (let x = step / 2; x < w; x += step)
      for (let y = step / 2; y < h; y += step) {
        if (u.type === 'B_in') cross([x, y], step * 0.12, 'muted');
        else {
          out.push({ t: 'circle', c: [x, y], r: step * 0.12, tone: 'muted' });
          out.push({ t: 'dot', at: [x, y], tone: 'muted' });
        }
      }
    if (u.label)
      out.push({
        t: 'text',
        at: [w - s * 0.08, h + s * 0.08],
        s: L(u.label)!,
        anchor: 'end',
        tone: 'muted',
      });
  }

  // Marks scale with the frame (a field) or with the spread of the given points.
  const coords = [
    ...spec.charges.map((q) => q.at),
    ...spec.wires.map((q) => q.at),
    ...spec.points.map((q) => q.at),
    ...spec.vectors.map((q) => q.at),
    ...spec.conductors.flatMap((q) => [q.from, q.to]),
  ].map(P);
  const spread = coords.length
    ? Math.max(
        1,
        Math.max(...coords.map((q) => q[0])) - Math.min(...coords.map((q) => q[0])),
        Math.max(...coords.map((q) => q[1])) - Math.min(...coords.map((q) => q[1])),
      )
    : s;
  const r = (u ? s : Math.min(s, spread)) * 0.045;
  for (const cd of spec.conductors) {
    const a = P(cd.from);
    const b = P(cd.to);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-9) throw new FigureError('conductor has zero length');
    out.push({ t: 'line', a, b, tone: 'ink', width: 3.5 });
    const d: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const tail: Pt = [m[0] - d[0] * r * 1.5, m[1] - d[1] * r * 1.5];
    const tip: Pt = [m[0] + d[0] * r * 1.5, m[1] + d[1] * r * 1.5];
    out.push({
      t: 'arrow',
      a: [tail[0] - d[1] * r * 1.6, tail[1] + d[0] * r * 1.6],
      b: [tip[0] - d[1] * r * 1.6, tip[1] + d[0] * r * 1.6],
      tone: 'accent',
    });
    if (cd.label)
      out.push({
        t: 'text',
        at: [m[0] - d[1] * r * 3.4, m[1] + d[0] * r * 3.4],
        s: L(cd.label)!,
        tone: 'accent',
      });
  }
  for (const wr of spec.wires) {
    const c = P(wr.at);
    out.push({ t: 'circle', c, r: r * 1.6, tone: 'ink' });
    if (wr.current === 'in') cross(c, r * 1.1, 'ink');
    else out.push({ t: 'dot', at: c, tone: 'ink' });
    if (wr.label)
      out.push({
        t: 'text',
        at: [c[0] + r * 2.4, c[1] + r * 2.4],
        s: L(wr.label)!,
        anchor: 'start',
      });
  }
  for (const v of spec.vectors) {
    const a = P(v.at);
    const size = n(v.size);
    if (!(size > 0)) throw new FigureError('vector size must be positive');
    const t = rad(n(v.angle));
    const d: Pt = [Math.cos(t), Math.sin(t)];
    const b: Pt = [a[0] + d[0] * size, a[1] + d[1] * size];
    const tone = TONE[v.kind];
    out.push({ t: 'arrow', a, b, tone });
    if (v.label)
      out.push({
        t: 'text',
        at: [b[0] + d[0] * r * 2.5 - d[1] * r * 1.5, b[1] + d[1] * r * 2.5 + d[0] * r * 1.5],
        s: L(v.label)!,
        tone,
      });
  }
  for (const q of spec.charges) {
    const c = P(q.at);
    const tone: Tone = q.sign === '+' ? 'accent' : 'info';
    out.push({ t: 'circle', c, r: r * 1.8, tone });
    out.push({ t: 'line', a: [c[0] - r, c[1]], b: [c[0] + r, c[1]], tone, width: 2 });
    if (q.sign === '+')
      out.push({ t: 'line', a: [c[0], c[1] - r], b: [c[0], c[1] + r], tone, width: 2 });
    if (q.label) out.push({ t: 'text', at: [c[0], c[1] - r * 4], s: L(q.label)! });
  }
  for (const p of spec.points) {
    const c = P(p.at);
    out.push({ t: 'dot', at: c, tone: 'ink' });
    if (p.label)
      out.push({ t: 'text', at: [c[0] + r * 1.5, c[1] + r * 2], s: L(p.label)!, anchor: 'start' });
  }
  return out;
}
