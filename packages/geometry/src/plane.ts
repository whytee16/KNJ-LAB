import { issue, type Issue } from '@knj/lab-kit';
import { z } from 'zod';
import { placeTriangle, solveTriangle, TRI_KEYS, type Tri, type TriKey } from './triangle.ts';
import {
  add2,
  angle2,
  close,
  collinear2,
  cross2,
  dist2,
  dot2,
  len2,
  mid2,
  mul2,
  project2,
  rad,
  signedArea,
  sub2,
  type P2,
} from './vec.ts';

/**
 * «Плоскость» of the geometry constructor (М-16). The scene is a document: a base figure fixed by
 * conditions (named points A, B, C…), free points the student drags, and constructions built on
 * point names. `solvePlane` computes every point exactly (analytic geometry, no picture
 * measuring), the measures, the conditions' determinacy and what cannot be.
 */
const name = z.string().regex(/^[A-Z][0-9₀-₉']?$|^[A-Z]{1,2}[0-9]?$/);
const num = z.number().finite();
const pos = z.number().finite().positive().max(1e6);

export const figure2dSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('triangle'),
    given: z.partialRecord(z.enum(['a', 'b', 'c', 'A', 'B', 'C']), pos),
    right: z.enum(['A', 'B', 'C']).optional(),
  }),
  z.object({ kind: z.literal('parallelogram'), a: pos, b: pos, angle: pos.max(179) }),
  z.object({ kind: z.literal('rectangle'), a: pos, b: pos }),
  z.object({ kind: z.literal('square'), a: pos }),
  z.object({
    kind: z.literal('rhombus'),
    a: pos.optional(),
    angle: pos.max(179).optional(),
    d1: pos.optional(),
    d2: pos.optional(),
  }),
  z.object({
    kind: z.literal('trapezoid'),
    /** Bases AD = a (lower) and BC = b (upper). */
    a: pos,
    b: pos,
    /** Legs AB = c and CD = d, or height h for an isosceles trapezoid. */
    c: pos.optional(),
    d: pos.optional(),
    h: pos.optional(),
  }),
  z.object({ kind: z.literal('regular'), n: z.number().int().min(3).max(12), a: pos }),
  z.object({ kind: z.literal('circle'), R: pos }),
]);
export type Figure2D = z.infer<typeof figure2dSchema>;

const pair = z.tuple([name, name]);
const triple = z.tuple([name, name, name]);

export const object2dSchema = z.discriminatedUnion('t', [
  z.object({ id: z.string().max(8), t: z.enum(['seg', 'line', 'ray']), p: pair }),
  z.object({ id: z.string().max(8), t: z.literal('poly'), p: z.array(name).min(3).max(12) }),
  z.object({ id: z.string().max(8), t: z.literal('mid'), name, p: pair }),
  z.object({
    id: z.string().max(8),
    t: z.literal('foot'),
    kind: z.enum(['altitude', 'median', 'bisector']),
    name,
    from: name,
    p: pair,
  }),
  z.object({
    id: z.string().max(8),
    t: z.literal('center'),
    kind: z.enum(['circum', 'in', 'centroid', 'ortho']),
    name,
    p: triple,
  }),
  z.object({
    id: z.string().max(8),
    t: z.literal('circle'),
    kind: z.enum(['radius', 'through', 'three', 'in', 'circum']),
    p: z.array(name).min(1).max(8),
    r: pos.optional(),
  }),
  z.object({ id: z.string().max(8), t: z.enum(['perp', 'par']), from: name, p: pair }),
  z.object({ id: z.string().max(8), t: z.literal('pbis'), p: pair }),
  z.object({
    id: z.string().max(8),
    t: z.literal('inter'),
    name,
    a: z.string().max(8),
    b: z.string().max(8),
    k: z.union([z.literal(0), z.literal(1)]).default(0),
  }),
  z.object({
    id: z.string().max(8),
    t: z.literal('measure'),
    kind: z.enum(['length', 'angle', 'area', 'dist']),
    p: z.array(name).min(2).max(12),
  }),
  z.object({
    id: z.string().max(8),
    t: z.literal('claim'),
    /** «Этот отрезок — высота / медиана / биссектриса из V к стороне PQ». */
    kind: z.enum(['altitude', 'median', 'bisector']),
    seg: pair,
    from: name,
    p: pair,
  }),
]);
export type Object2D = z.infer<typeof object2dSchema>;

export const planeSchema = z.object({
  figure: figure2dSchema.nullable(),
  /** Free parameters of an under-determined figure (the student moves them). */
  free: z.partialRecord(z.enum(['a', 'b', 'c', 'A', 'B', 'C']), pos).default({}),
  /** Which of two possible triangles (SSA). */
  variant: z.number().int().min(0).max(1).default(0),
  points: z
    .array(z.object({ name, x: num, y: num }))
    .max(40)
    .default([]),
  objects: z.array(object2dSchema).max(80).default([]),
});
export type PlaneState = z.infer<typeof planeSchema>;

export const PLANE_LIMIT = 80;

export type Line = { a: P2; b: P2; kind: 'seg' | 'line' | 'ray' };
export type Circle = { c: P2; r: number };

export interface PlanePoint {
  name: string;
  p: P2;
  /** fixed: by the figure's conditions; free: dragged; built: by a construction. */
  role: 'fixed' | 'free' | 'built';
}

export interface Drawn {
  id: string;
  kind: 'seg' | 'line' | 'ray' | 'poly' | 'circle' | 'extension' | 'rightMark';
  pts: P2[];
  r?: number;
  /** Highlighted (the student's own construction, a claim result). */
  accent?: boolean;
}

export interface PlaneSolution {
  points: Record<string, PlanePoint>;
  drawn: Drawn[];
  values: Record<string, number>;
  /** Measures by object id. */
  measures: Record<string, number>;
  issues: Issue[];
  explain: string[];
  /** Figure's free parameters (slider keys) and the two-variant flag. */
  freeKeys: TriKey[];
  variants: number;
  /** Claim results by object id: ok, or the reason with numbers. */
  claims: Record<string, { ok: boolean; key: string; vars?: Record<string, number | string> }>;
  /** Objects that could not be built (missing points, parallel lines…). */
  broken: string[];
}

const fmt = (x: number) => Math.round(x * 1000) / 1000;

// ---------- base figures

function figurePoints(
  f: Figure2D,
  state: PlaneState,
  out: PlaneSolution,
): { pts: [string, P2][]; outline: string[] | null; circle?: Circle; tri?: Tri } {
  const v = out.values;
  const ex = out.explain;
  switch (f.kind) {
    case 'triangle': {
      const s = solveTriangle(f.given, state.free, f.right);
      out.issues.push(...s.issues);
      out.freeKeys = s.free;
      out.variants = s.variants.length;
      const t = s.variants[Math.min(state.variant, s.variants.length - 1)];
      if (!t || s.issues.some((i) => i.kind === 'impossible')) return { pts: [], outline: null };
      const P = placeTriangle(t);
      for (const k of TRI_KEYS) v[k] = t[k];
      const S = 0.5 * t.b * t.c * Math.sin(rad(t.A));
      const p = (t.a + t.b + t.c) / 2;
      v.area = S;
      v.perimeter = 2 * p;
      v.R = t.a / (2 * Math.sin(rad(t.A)));
      v.r = S / p;
      for (const [V, side] of [
        ['A', 'a'],
        ['B', 'b'],
        ['C', 'c'],
      ] as const) {
        const x = t[side];
        v[`h${V}`] = (2 * S) / x;
        const others = (['a', 'b', 'c'] as const).filter((q) => q !== side);
        const [y, z] = [t[others[0]!], t[others[1]!]];
        v[`m${V}`] = 0.5 * Math.sqrt(2 * y * y + 2 * z * z - x * x);
        v[`l${V}`] = (2 * y * z * Math.cos(rad(t[V] / 2))) / (y + z);
      }
      ex.push(
        `S = \\tfrac12 bc\\sin A = \\tfrac12 \\cdot ${fmt(t.b)} \\cdot ${fmt(t.c)} \\cdot \\sin ${fmt(t.A)}^\\circ = ${fmt(S)}`,
      );
      ex.push(`R = \\dfrac{a}{2\\sin A} = ${fmt(v.R)},\\quad r = \\dfrac{S}{p} = ${fmt(v.r)}`);
      return {
        pts: [
          ['A', P.A],
          ['B', P.B],
          ['C', P.C],
        ],
        outline: ['A', 'B', 'C'],
        tri: t,
      };
    }
    case 'parallelogram':
    case 'rectangle':
    case 'square': {
      const a = f.a;
      const b = f.kind === 'square' ? f.a : f.b;
      const ang = f.kind === 'parallelogram' ? f.angle : 90;
      return quadFrom(a, b, ang, out);
    }
    case 'rhombus': {
      let a = f.a;
      let ang = f.angle;
      if (f.d1 !== undefined && f.d2 !== undefined) {
        const a2 = Math.hypot(f.d1 / 2, f.d2 / 2);
        if (a !== undefined && !close(a, a2)) {
          out.issues.push(
            issue('impossible', 'geo.conditionConflict', {
              key: 'a',
              expected: fmt(a2),
              given: fmt(a),
            }),
          );
          return { pts: [], outline: null };
        }
        a = a2;
        ang = (2 * Math.atan2(f.d2, f.d1) * 180) / Math.PI;
      } else if (a !== undefined && (f.d1 !== undefined || f.d2 !== undefined)) {
        // AC = 2a·cos(A/2), BD = 2a·sin(A/2).
        const d = (f.d1 ?? f.d2)!;
        if (d >= 2 * a) {
          out.issues.push(issue('impossible', 'geo.diagonalTooLong', { d: fmt(d), a: fmt(a) }));
          return { pts: [], outline: null };
        }
        const half = f.d1 !== undefined ? Math.acos(d / (2 * a)) : Math.asin(d / (2 * a));
        ang = (2 * half * 180) / Math.PI;
      }
      if (a === undefined) a = 5;
      if (ang === undefined) {
        ang = 60;
        out.issues.push(issue('note', 'geo.underdetermined', { n: 1, keys: 'A' }));
        out.freeKeys = ['A'];
      }
      return quadFrom(a, a, ang, out);
    }
    case 'trapezoid': {
      const { a, b } = f;
      let x: number; // horizontal offset of B from A
      let h: number;
      if (f.c !== undefined && f.d !== undefined) {
        // Triangle with sides c, d and |a − b| gives the legs' slopes.
        const base = Math.abs(a - b);
        if (base < 1e-12) {
          out.issues.push(issue('impossible', 'geo.trapezoidEqualBases'));
          return { pts: [], outline: null };
        }
        const t = solveTriangle({ c: base, b: f.c, a: f.d });
        if (t.issues.some((i) => i.kind === 'impossible')) {
          out.issues.push(
            issue('impossible', 'geo.trapezoidLegs', {
              c: fmt(f.c),
              d: fmt(f.d),
              diff: fmt(base),
            }),
          );
          return { pts: [], outline: null };
        }
        const tri = t.variants[0]!;
        h = f.c * Math.sin(rad(tri.A));
        x = f.c * Math.cos(rad(tri.A)) * (a > b ? 1 : -1);
      } else {
        // Isosceles: legs c or height h.
        const off = (a - b) / 2;
        if (f.h !== undefined) h = f.h;
        else if (f.c !== undefined) {
          if (f.c <= Math.abs(off)) {
            out.issues.push(
              issue('impossible', 'geo.trapezoidLegs', {
                c: fmt(f.c),
                d: fmt(f.c),
                diff: fmt(Math.abs(a - b)),
              }),
            );
            return { pts: [], outline: null };
          }
          h = Math.sqrt(f.c * f.c - off * off);
        } else {
          h = Math.max(1, Math.abs(off));
          out.issues.push(issue('note', 'geo.underdetermined', { n: 1, keys: 'h' }));
        }
        x = off;
      }
      const A: P2 = [0, 0];
      const D: P2 = [a, 0];
      const B: P2 = [x, h];
      const C: P2 = [x + b, h];
      v.a = a;
      v.b = b;
      v.h = h;
      v.c = dist2(A, B);
      v.d = dist2(C, D);
      v.midline = (a + b) / 2;
      v.area = ((a + b) / 2) * h;
      v.perimeter = a + b + v.c + v.d;
      v.d1 = dist2(A, C);
      v.d2 = dist2(B, D);
      v.angle = angle2(D, A, B);
      out.explain.push(
        `S = \\dfrac{a + b}{2} h = \\dfrac{${fmt(a)} + ${fmt(b)}}{2} \\cdot ${fmt(h)} = ${fmt(v.area)}`,
      );
      return {
        pts: [
          ['A', A],
          ['B', B],
          ['C', C],
          ['D', D],
        ],
        outline: ['A', 'B', 'C', 'D'],
      };
    }
    case 'regular': {
      const { n, a } = f;
      const R = a / (2 * Math.sin(Math.PI / n));
      const r = a / (2 * Math.tan(Math.PI / n));
      const letters = 'ABCDEFGHIJKL'.slice(0, n).split('');
      const pts: [string, P2][] = letters.map((L, i) => {
        const phi = -Math.PI / 2 - Math.PI / n + (2 * Math.PI * i) / n;
        return [L, [R * Math.cos(phi) + R, R * Math.sin(phi) + R]];
      });
      v.a = a;
      v.R = R;
      v.r = r;
      v.perimeter = n * a;
      v.area = (n * a * r) / 2;
      v.angle = 180 - 360 / n;
      out.explain.push(
        `R = \\dfrac{a}{2\\sin\\frac{180^\\circ}{${n}}} = ${fmt(R)},\\quad S = \\tfrac12 P r = ${fmt(v.area)}`,
      );
      return { pts, outline: letters };
    }
    case 'circle': {
      v.R = f.R;
      v.area = Math.PI * f.R * f.R;
      v.length = 2 * Math.PI * f.R;
      out.explain.push(`S = \\pi R^2 = ${fmt(v.area)},\\quad C = 2\\pi R = ${fmt(v.length)}`);
      return { pts: [['O', [f.R, f.R]]], outline: null, circle: { c: [f.R, f.R], r: f.R } };
    }
  }
}

function quadFrom(a: number, b: number, ang: number, out: PlaneSolution) {
  const A: P2 = [0, 0];
  const D: P2 = [a, 0];
  const B: P2 = [b * Math.cos(rad(ang)), b * Math.sin(rad(ang))];
  const C = add2(B, D);
  const v = out.values;
  v.a = a;
  v.b = b;
  v.angle = ang;
  v.h = b * Math.sin(rad(ang));
  v.area = a * v.h;
  v.perimeter = 2 * (a + b);
  v.d1 = dist2(A, C);
  v.d2 = dist2(B, D);
  if (close(ang, 90)) v.R = v.d1 / 2;
  if (close(a, b)) v.r = v.h / 2;
  out.explain.push(
    `S = ab\\sin\\alpha = ${fmt(a)} \\cdot ${fmt(b)} \\cdot \\sin ${fmt(ang)}^\\circ = ${fmt(v.area)}`,
  );
  return {
    pts: [
      ['A', A],
      ['B', B],
      ['C', C],
      ['D', D],
    ] as [string, P2][],
    outline: ['A', 'B', 'C', 'D'],
  };
}

// ---------- constructions

function intersectLL(l1: Line, l2: Line): P2 | null {
  const d1 = sub2(l1.b, l1.a);
  const d2 = sub2(l2.b, l2.a);
  const den = cross2(d1, d2);
  if (Math.abs(den) < 1e-12 * Math.max(1, len2(d1) * len2(d2))) return null;
  const t = cross2(sub2(l2.a, l1.a), d2) / den;
  const u = cross2(sub2(l2.a, l1.a), d1) / den;
  const inside = (kind: Line['kind'], s: number) =>
    kind === 'line' || (kind === 'ray' ? s >= -1e-9 : s >= -1e-9 && s <= 1 + 1e-9);
  if (!inside(l1.kind, t) || !inside(l2.kind, u)) return null;
  return add2(l1.a, mul2(d1, t));
}

function intersectLC(l: Line, c: Circle): P2[] {
  const { q } = project2(c.c, l.a, l.b);
  const d = dist2(q, c.c);
  if (d > c.r * (1 + 1e-12)) return [];
  const h = Math.sqrt(Math.max(0, c.r * c.r - d * d));
  const u = sub2(l.b, l.a);
  const e = mul2(u, 1 / len2(u));
  const pts = h < 1e-12 ? [q] : [add2(q, mul2(e, -h)), add2(q, mul2(e, h))];
  return pts.filter((p) => {
    if (l.kind === 'line') return true;
    const t = dot2(sub2(p, l.a), u) / dot2(u, u);
    return l.kind === 'ray' ? t >= -1e-9 : t >= -1e-9 && t <= 1 + 1e-9;
  });
}

function intersectCC(c1: Circle, c2: Circle): P2[] {
  const d = dist2(c1.c, c2.c);
  if (d < 1e-12 || d > c1.r + c2.r + 1e-12 || d < Math.abs(c1.r - c2.r) - 1e-12) return [];
  const a = (c1.r * c1.r - c2.r * c2.r + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, c1.r * c1.r - a * a));
  const e = mul2(sub2(c2.c, c1.c), 1 / d);
  const m = add2(c1.c, mul2(e, a));
  const n: P2 = [-e[1], e[0]];
  return h < 1e-12 ? [m] : [add2(m, mul2(n, h)), add2(m, mul2(n, -h))];
}

/** Circumcentre of three points, or null when they are on one line. */
export function circumcentre(a: P2, b: P2, c: P2): P2 | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const scale = Math.max(dist2(a, b), dist2(b, c), dist2(a, c), 1);
  if (Math.abs(d) < 1e-9 * scale * scale) return null;
  const s = (p: P2) => p[0] * p[0] + p[1] * p[1];
  return [
    (s(a) * (b[1] - c[1]) + s(b) * (c[1] - a[1]) + s(c) * (a[1] - b[1])) / d,
    (s(a) * (c[0] - b[0]) + s(b) * (a[0] - c[0]) + s(c) * (b[0] - a[0])) / d,
  ];
}

function incentre(a: P2, b: P2, c: P2): P2 {
  const la = dist2(b, c);
  const lb = dist2(a, c);
  const lc = dist2(a, b);
  const s = la + lb + lc;
  return [(la * a[0] + lb * b[0] + lc * c[0]) / s, (la * a[1] + lb * b[1] + lc * c[1]) / s];
}

/** Points a construction depends on (names) — for cascading deletion. */
export function objectPoints(o: Object2D): string[] {
  switch (o.t) {
    case 'foot':
    case 'perp':
    case 'par':
      return [o.from, ...o.p];
    case 'claim':
      return [...o.seg, o.from, ...o.p];
    case 'inter':
      return [];
    default:
      return [...o.p];
  }
}

/** Name of the point an object creates, if any. */
export function objectCreates(o: Object2D): string | null {
  return o.t === 'mid' || o.t === 'foot' || o.t === 'center' || o.t === 'inter' ? o.name : null;
}

/**
 * Everything that disappears with a point or an object: objects built on it, the points they
 * create, and further on. The lab shows this list before deleting.
 */
export function dependents(state: PlaneState, target: { point?: string; object?: string }) {
  const gonePts = new Set<string>(target.point ? [target.point] : []);
  const goneObjs = new Set<string>(target.object ? [target.object] : []);
  let changed = true;
  while (changed) {
    changed = false;
    for (const o of state.objects) {
      if (goneObjs.has(o.id)) continue;
      const uses =
        objectPoints(o).some((p) => gonePts.has(p)) ||
        (o.t === 'inter' && (goneObjs.has(o.a) || goneObjs.has(o.b)));
      if (uses) {
        goneObjs.add(o.id);
        changed = true;
      }
    }
    for (const o of state.objects) {
      const made = objectCreates(o);
      if (made && goneObjs.has(o.id) && !gonePts.has(made)) {
        gonePts.add(made);
        changed = true;
      }
    }
  }
  return { points: [...gonePts], objects: [...goneObjs] };
}

export function solvePlane(state: PlaneState): PlaneSolution {
  const out: PlaneSolution = {
    points: {},
    drawn: [],
    values: {},
    measures: {},
    issues: [],
    explain: [],
    freeKeys: [],
    variants: 1,
    claims: {},
    broken: [],
  };
  const P = out.points;
  if (state.figure) {
    const fig = figurePoints(state.figure, state, out);
    for (const [n, p] of fig.pts) P[n] = { name: n, p, role: 'fixed' };
    if (fig.outline)
      out.drawn.push({ id: 'figure', kind: 'poly', pts: fig.outline.map((n) => P[n]!.p) });
    if (fig.circle)
      out.drawn.push({ id: 'figure', kind: 'circle', pts: [fig.circle.c], r: fig.circle.r });
  }
  for (const pt of state.points)
    if (!P[pt.name]) P[pt.name] = { name: pt.name, p: [pt.x, pt.y], role: 'free' };

  const lines = new Map<string, Line>();
  const circles = new Map<string, Circle>();
  const at = (n: string) => P[n]?.p;
  const scale = Math.max(
    1,
    ...Object.values(P).map((q) => Math.max(Math.abs(q.p[0]), Math.abs(q.p[1]))),
  );

  for (const o of state.objects) {
    const need = objectPoints(o).map(at);
    if (need.some((x) => !x)) {
      out.broken.push(o.id);
      continue;
    }
    const pts = need as P2[];
    switch (o.t) {
      case 'seg':
      case 'line':
      case 'ray': {
        if (dist2(pts[0]!, pts[1]!) < 1e-12) {
          out.broken.push(o.id);
          break;
        }
        const l: Line = { a: pts[0]!, b: pts[1]!, kind: o.t };
        lines.set(o.id, l);
        out.drawn.push({ id: o.id, kind: o.t, pts, accent: true });
        break;
      }
      case 'poly':
        out.drawn.push({ id: o.id, kind: 'poly', pts, accent: true });
        break;
      case 'mid':
        P[o.name] = { name: o.name, p: mid2(pts[0]!, pts[1]!), role: 'built' };
        break;
      case 'foot': {
        const [V, A, B] = pts as [P2, P2, P2];
        let F: P2;
        if (o.kind === 'median') F = mid2(A, B);
        else if (o.kind === 'bisector') {
          const la = dist2(V, A);
          const lb = dist2(V, B);
          F = add2(A, mul2(sub2(B, A), la / (la + lb)));
        } else {
          const pr = project2(V, A, B);
          F = pr.q;
          // The foot outside the side: the extension is drawn dashed (possible, not an error).
          if (pr.t < -1e-9 || pr.t > 1 + 1e-9) {
            out.drawn.push({ id: `${o.id}-ext`, kind: 'extension', pts: [pr.t < 0 ? A : B, F] });
            out.issues.push(issue('note', 'geo.footOutside', { from: o.from }, o.id));
          }
          if (dist2(V, F) > 1e-9)
            out.drawn.push({ id: `${o.id}-r`, kind: 'rightMark', pts: [F, V, B] });
        }
        P[o.name] = { name: o.name, p: F, role: 'built' };
        const l: Line = { a: V, b: F, kind: 'seg' };
        lines.set(o.id, l);
        out.drawn.push({ id: o.id, kind: 'seg', pts: [V, F], accent: true });
        break;
      }
      case 'center': {
        const [A, B, C] = pts as [P2, P2, P2];
        let c: P2 | null;
        if (o.kind === 'circum') c = circumcentre(A, B, C);
        else if (collinear2(A, B, C, scale)) c = null;
        else if (o.kind === 'in') c = incentre(A, B, C);
        else if (o.kind === 'centroid') c = mul2(add2(add2(A, B), C), 1 / 3);
        else {
          const O = circumcentre(A, B, C)!;
          c = sub2(add2(add2(A, B), C), mul2(O, 2));
        }
        if (!c) {
          out.issues.push(issue('impossible', 'geo.collinearCircle', { p: o.p.join('') }, o.id));
          out.broken.push(o.id);
          break;
        }
        P[o.name] = { name: o.name, p: c, role: 'built' };
        break;
      }
      case 'circle': {
        let c: Circle | null = null;
        if (o.kind === 'radius') c = o.r ? { c: pts[0]!, r: o.r } : null;
        else if (o.kind === 'through')
          c = pts[1] ? { c: pts[0]!, r: dist2(pts[0]!, pts[1]) } : null;
        else if (o.kind === 'three' || o.kind === 'circum') {
          if (pts.length < 3) break;
          const O = circumcentre(pts[0]!, pts[1]!, pts[2]!);
          if (!O) {
            out.issues.push(issue('impossible', 'geo.collinearCircle', { p: o.p.join('') }, o.id));
            out.broken.push(o.id);
            break;
          }
          c = { c: O, r: dist2(O, pts[0]!) };
          // A quadrilateral (or more) is inscribed only if all vertices are on the circle.
          if (pts.length > 3 && !pts.every((q) => close(dist2(O, q), c!.r, 1e-7))) {
            const sum =
              pts.length === 4
                ? fmt(angle2(pts[3]!, pts[0]!, pts[1]!) + angle2(pts[1]!, pts[2]!, pts[3]!))
                : 0;
            out.issues.push(
              issue(
                'impossible',
                pts.length === 4 ? 'geo.noCircumQuad' : 'geo.noCircumPoly',
                { sum, p: o.p.join('') },
                o.id,
              ),
            );
            out.broken.push(o.id);
            c = null;
            break;
          }
        } else {
          // Inscribed circle: a triangle always; a polygon only if one point is equidistant
          // from all sides (for a quadrilateral: AB + CD = BC + AD, convex).
          if (pts.length === 3) {
            if (collinear2(pts[0]!, pts[1]!, pts[2]!, scale)) {
              out.issues.push(
                issue('impossible', 'geo.collinearCircle', { p: o.p.join('') }, o.id),
              );
              out.broken.push(o.id);
              break;
            }
            const I = incentre(pts[0]!, pts[1]!, pts[2]!);
            c = {
              c: I,
              r:
                (2 * Math.abs(signedArea(pts))) /
                (dist2(pts[0]!, pts[1]!) + dist2(pts[1]!, pts[2]!) + dist2(pts[0]!, pts[2]!)),
            };
          } else {
            const side = (i: number) => dist2(pts[i]!, pts[(i + 1) % pts.length]!);
            if (pts.length === 4) {
              const s1 = side(0) + side(2);
              const s2 = side(1) + side(3);
              if (!close(s1, s2, 1e-7)) {
                out.issues.push(
                  issue(
                    'impossible',
                    'geo.noInQuad',
                    { s1: fmt(s1), s2: fmt(s2), p: o.p.join('') },
                    o.id,
                  ),
                );
                out.broken.push(o.id);
                break;
              }
            }
            // Centre: intersection of two angle bisectors; checked against all sides.
            const bis = (i: number): Line => {
              const V = pts[i]!;
              const A = pts[(i + pts.length - 1) % pts.length]!;
              const B = pts[(i + 1) % pts.length]!;
              const u = mul2(sub2(A, V), 1 / dist2(A, V));
              const w = mul2(sub2(B, V), 1 / dist2(B, V));
              return { a: V, b: add2(V, add2(u, w)), kind: 'line' };
            };
            const I = intersectLL(bis(0), bis(1));
            const dists = pts.map((_, i) => {
              const A = pts[i]!;
              const B = pts[(i + 1) % pts.length]!;
              return I ? dist2(I, project2(I, A, B).q) : NaN;
            });
            if (!I || !dists.every((d) => close(d, dists[0]!, 1e-7))) {
              out.issues.push(issue('impossible', 'geo.noInPoly', { p: o.p.join('') }, o.id));
              out.broken.push(o.id);
              break;
            }
            c = { c: I, r: dists[0]! };
          }
        }
        if (!c) {
          out.broken.push(o.id);
          break;
        }
        circles.set(o.id, c);
        out.measures[o.id] = c.r;
        out.drawn.push({ id: o.id, kind: 'circle', pts: [c.c], r: c.r, accent: true });
        break;
      }
      case 'perp':
      case 'par': {
        const [Q, A, B] = pts as [P2, P2, P2];
        const d = sub2(B, A);
        const dir: P2 = o.t === 'par' ? d : [-d[1], d[0]];
        const l: Line = { a: Q, b: add2(Q, dir), kind: 'line' };
        lines.set(o.id, l);
        out.drawn.push({ id: o.id, kind: 'line', pts: [l.a, l.b], accent: true });
        break;
      }
      case 'pbis': {
        const [A, B] = pts as [P2, P2];
        const M = mid2(A, B);
        const d = sub2(B, A);
        const l: Line = { a: M, b: add2(M, [-d[1], d[0]]), kind: 'line' };
        lines.set(o.id, l);
        out.drawn.push({ id: o.id, kind: 'line', pts: [l.a, l.b], accent: true });
        break;
      }
      case 'inter': {
        const fig = (id: string) =>
          id === 'figure' && state.figure?.kind === 'circle'
            ? { c: { c: P.O!.p, r: state.figure.R } as Circle }
            : lines.has(id)
              ? { l: lines.get(id)! }
              : circles.has(id)
                ? { c: circles.get(id)! }
                : null;
        const A = fig(o.a);
        const B = fig(o.b);
        let found: P2[] = [];
        if (A?.l && B?.l) {
          const x = intersectLL(A.l, B.l);
          found = x ? [x] : [];
        } else if (A?.l && B?.c) found = intersectLC(A.l, B.c);
        else if (A?.c && B?.l) found = intersectLC(B.l, A.c);
        else if (A?.c && B?.c) found = intersectCC(A.c, B.c);
        const x = found[Math.min(o.k, found.length - 1)];
        if (!x && A?.c && B?.c) {
          // Two compass arcs that do not meet: the construction cannot be done (a triangle by
          // three sides breaks the triangle inequality).
          const d = dist2(A.c.c, B.c.c);
          const [r1, r2] = A.c.r >= B.c.r ? [A.c.r, B.c.r] : [B.c.r, A.c.r];
          out.issues.push(
            issue(
              'impossible',
              d < r1 - r2 ? 'geo.arcsInside' : 'geo.arcsMiss',
              { r1: fmt(r1), r2: fmt(r2), sum: fmt(r1 + r2), diff: fmt(r1 - r2), d: fmt(d) },
              o.id,
            ),
          );
          out.broken.push(o.id);
          break;
        }
        if (!x) {
          out.issues.push(issue('note', 'geo.noIntersection', {}, o.id));
          out.broken.push(o.id);
          break;
        }
        P[o.name] = { name: o.name, p: x, role: 'built' };
        break;
      }
      case 'measure': {
        let m: number;
        if (o.kind === 'length') m = dist2(pts[0]!, pts[1]!);
        else if (o.kind === 'angle') m = pts.length >= 3 ? angle2(pts[0]!, pts[1]!, pts[2]!) : NaN;
        else if (o.kind === 'dist')
          m = pts.length >= 3 ? dist2(pts[0]!, project2(pts[0]!, pts[1]!, pts[2]!).q) : NaN;
        else m = Math.abs(signedArea(pts));
        if (Number.isFinite(m)) out.measures[o.id] = m;
        else out.broken.push(o.id);
        break;
      }
      case 'claim': {
        const [S1, S2, V, A, B] = pts as [P2, P2, P2, P2, P2];
        // The segment must start at V and end on the line AB.
        const end = dist2(S1, V) < 1e-9 * scale ? S2 : dist2(S2, V) < 1e-9 * scale ? S1 : null;
        if (!end) {
          out.claims[o.id] = { ok: false, key: 'geo.claim.notFrom', vars: { from: o.from } };
          break;
        }
        const onLine = dist2(end, project2(end, A, B).q) <= 1e-7 * scale;
        if (!onLine) {
          out.claims[o.id] = {
            ok: false,
            key: 'geo.claim.notOnSide',
            vars: { side: o.p.join('') },
          };
          break;
        }
        if (o.kind === 'altitude') {
          const ang = angle2(V, end, A === end ? B : A);
          out.claims[o.id] = close(ang, 90, 1e-7)
            ? { ok: true, key: 'geo.claim.ok' }
            : {
                ok: false,
                key: 'geo.claim.notPerp',
                vars: { side: o.p.join(''), angle: fmt(ang) },
              };
        } else if (o.kind === 'median') {
          const t = project2(end, A, B).t;
          out.claims[o.id] = close(t, 0.5, 1e-7)
            ? { ok: true, key: 'geo.claim.ok' }
            : {
                ok: false,
                key: 'geo.claim.notMiddle',
                vars: { x: fmt(dist2(A, end)), y: fmt(dist2(end, B)) },
              };
        } else {
          const a1 = angle2(A, V, end);
          const a2 = angle2(end, V, B);
          out.claims[o.id] = close(a1, a2, 1e-7)
            ? { ok: true, key: 'geo.claim.ok' }
            : { ok: false, key: 'geo.claim.notBisector', vars: { x: fmt(a1), y: fmt(a2) } };
        }
        break;
      }
    }
  }
  if (state.objects.length > PLANE_LIMIT - 10)
    out.issues.push(issue('note', 'geo.nearLimit', { n: state.objects.length, max: PLANE_LIMIT }));
  return out;
}
