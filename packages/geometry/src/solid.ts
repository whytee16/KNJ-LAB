import { issue, solveLinear, type Issue } from '@knj/lab-kit';
import { z } from 'zod';
import { circumcentre } from './plane.ts';
import { placeTriangle, solveTriangle } from './triangle.ts';
import {
  add3,
  angle3,
  area3,
  centroid3,
  close,
  collinear3,
  cross3,
  deg,
  dist3,
  dot3,
  len3,
  lerp3,
  mul3,
  rad,
  signedArea,
  sub3,
  unit3,
  type P2,
  type P3,
} from './vec.ts';

/**
 * «Пространство» of the geometry constructor (М-16): polyhedra and solids of revolution from
 * exact coordinates (no loaded models), the height with its foot, sections by a plane through
 * three points, nets, inscribed and circumscribed spheres, distances and angles.
 */
const pos = z.number().finite().positive().max(1e6);
const name = z.string().regex(/^[A-Z][0-9]?$/);

export const baseSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('regular'), n: z.number().int().min(3).max(12), a: pos }),
  z.object({ type: z.literal('rect'), a: pos, b: pos }),
  z.object({
    type: z.literal('triangle'),
    given: z.partialRecord(z.enum(['a', 'b', 'c', 'A', 'B', 'C']), pos),
    right: z.enum(['A', 'B', 'C']).optional(),
  }),
  z.object({ type: z.literal('rhombus'), a: pos, angle: pos.max(179) }),
  z.object({ type: z.literal('parallelogram'), a: pos, b: pos, angle: pos.max(179) }),
]);
export type BaseSpec = z.infer<typeof baseSchema>;

export const solidSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('cube'), a: pos }),
  z.object({ kind: z.literal('cuboid'), a: pos, b: pos, c: pos }),
  z.object({
    kind: z.literal('prism'),
    base: baseSchema,
    h: pos,
    /** Oblique prism: shift of the top face (in base units). */
    shift: z.tuple([z.number().finite(), z.number().finite()]).optional(),
  }),
  z.object({
    kind: z.literal('pyramid'),
    base: baseSchema,
    /** Height, or a lateral edge, or the apothem (regular pyramid) — one of them fixes it. */
    h: pos.optional(),
    edge: pos.optional(),
    apothem: pos.optional(),
    apex: z.enum(['center', 'in', 'vertex', 'point']).default('center'),
    vertex: z.number().int().min(0).max(11).optional(),
    point: z.tuple([z.number().finite(), z.number().finite()]).optional(),
  }),
  z.object({
    kind: z.literal('frustum'),
    n: z.number().int().min(3).max(12),
    a1: pos,
    a2: pos,
    h: pos,
  }),
  z.object({ kind: z.literal('cylinder'), r: pos, h: pos }),
  z.object({ kind: z.literal('cone'), r: pos, h: pos.optional(), l: pos.optional() }),
  z.object({ kind: z.literal('tcone'), r1: pos, r2: pos, h: pos }),
  z.object({ kind: z.literal('sphere'), R: pos }),
  /** Trihedral angle by its three plane angles (degrees). */
  z.object({
    kind: z.literal('trihedral'),
    alpha: pos.max(179),
    beta: pos.max(179),
    gamma: pos.max(179),
  }),
]);
export type SolidSpec = z.infer<typeof solidSchema>;

export const object3dSchema = z.discriminatedUnion('t', [
  /** Point on the segment PQ at the fraction k from P (0.5 — midpoint). */
  z.object({
    id: z.string().max(8),
    t: z.literal('on'),
    name,
    p: z.tuple([name, name]),
    k: z.number().min(0).max(1),
  }),
  z.object({ id: z.string().max(8), t: z.literal('seg'), p: z.tuple([name, name]) }),
  z.object({ id: z.string().max(8), t: z.literal('section'), p: z.tuple([name, name, name]) }),
  z.object({ id: z.string().max(8), t: z.literal('sphere'), kind: z.enum(['circum', 'in']) }),
  z.object({
    id: z.string().max(8),
    t: z.literal('measure'),
    kind: z.enum(['length', 'angle', 'distLine', 'distPlane', 'skew', 'lineToPlane', 'dihedral']),
    p: z.array(name).min(2).max(5),
  }),
]);
export type Object3D = z.infer<typeof object3dSchema>;

export const spaceSchema = z.object({
  solid: solidSchema.nullable(),
  objects: z.array(object3dSchema).max(40).default([]),
});
export type SpaceState = z.infer<typeof spaceSchema>;
export const SPACE_LIMIT = 40;

export interface Polyhedron {
  names: string[];
  v: P3[];
  faces: number[][];
  edges: [number, number][];
}

export interface Round {
  kind: 'cylinder' | 'cone' | 'tcone' | 'sphere';
  r1: number;
  r2: number;
  h: number;
}

export interface SpaceSolution {
  poly: Polyhedron | null;
  round: Round | null;
  /** All named points: vertices, the height foot H, points on edges. */
  points: Record<string, P3>;
  /** Height of a pyramid: apex → foot; where the foot is. */
  height: {
    from: P3;
    foot: P3;
    where: 'circum' | 'in' | 'inside' | 'outside' | 'vertex' | 'edge';
  } | null;
  segments: { id: string; a: P3; b: P3 }[];
  sections: { id: string; pts: P3[]; area: number }[];
  spheres: { id: string; c: P3; r: number }[];
  values: Record<string, number>;
  measures: Record<string, number>;
  issues: Issue[];
  explain: string[];
  broken: string[];
}

const fmt = (x: number) => Math.round(x * 1000) / 1000;
const LETTERS = 'ABCDEFGHIJKL';

// ---------- bases

/** Base polygon in the plane z = 0, counter-clockwise, and whether a circle goes through it. */
function basePolygon(b: BaseSpec, issues: Issue[]): P2[] | null {
  switch (b.type) {
    case 'regular': {
      const R = b.a / (2 * Math.sin(Math.PI / b.n));
      return Array.from({ length: b.n }, (_, i) => {
        const phi = -Math.PI / 2 - Math.PI / b.n + (2 * Math.PI * i) / b.n;
        return [R * Math.cos(phi), R * Math.sin(phi)] as P2;
      });
    }
    case 'rect':
      return [
        [0, 0],
        [b.a, 0],
        [b.a, b.b],
        [0, b.b],
      ];
    case 'rhombus':
    case 'parallelogram': {
      const s = b.type === 'rhombus' ? b.a : b.b;
      const B: P2 = [s * Math.cos(rad(b.angle)), s * Math.sin(rad(b.angle))];
      return [[0, 0], [b.a, 0], [b.a + B[0], B[1]], B];
    }
    case 'triangle': {
      const t = solveTriangle(b.given, {}, b.right);
      const bad = t.issues.filter((i) => i.kind === 'impossible');
      if (bad.length || !t.variants[0]) {
        issues.push(...bad);
        return null;
      }
      const P = placeTriangle(t.variants[0]);
      return [P.A, P.B, P.C];
    }
  }
}

function inradius2(poly: P2[]): { c: P2; r: number } | null {
  // A tangential polygon: equal distances from the bisectors' intersection to all sides.
  const n = poly.length;
  const lines = poly.map((a, i) => {
    const b = poly[(i + 1) % n]!;
    const d: P2 = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(d[0], d[1]);
    // Inward normal for a counter-clockwise polygon.
    return { a, nrm: [-d[1] / l, d[0] / l] as P2 };
  });
  // Solve n·x − r = n·a for the first two sides and a third: x, y, r.
  const rows = lines.slice(0, 3).map((L) => [L.nrm[0], L.nrm[1], -1]);
  const rhs = lines.slice(0, 3).map((L) => L.nrm[0] * L.a[0] + L.nrm[1] * L.a[1]);
  const s = solveLinear(rows, rhs);
  if (!s) return null;
  const [x, y, r] = s as [number, number, number];
  const ok = lines.every((L) => close(L.nrm[0] * (x - L.a[0]) + L.nrm[1] * (y - L.a[1]), r, 1e-7));
  return ok && r > 0 ? { c: [x, y], r } : null;
}

function ccw(poly: P2[]): P2[] {
  return signedArea(poly) < 0 ? [...poly].reverse() : poly;
}

const up = (p: P2, z: number): P3 => [p[0], p[1], z];

function makePoly(names: string[], v: P3[], faces: number[][]): Polyhedron {
  const set = new Set<string>();
  const edges: [number, number][] = [];
  for (const f of faces)
    for (let i = 0; i < f.length; i++) {
      const a = f[i]!;
      const b = f[(i + 1) % f.length]!;
      const k = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (!set.has(k)) {
        set.add(k);
        edges.push([Math.min(a, b), Math.max(a, b)]);
      }
    }
  return { names, v, faces, edges };
}

function prismOf(base: P2[], h: number, shift: P2 = [0, 0]): Polyhedron {
  const n = base.length;
  const names = [
    ...LETTERS.slice(0, n).split(''),
    ...LETTERS.slice(0, n)
      .split('')
      .map((c) => `${c}1`),
  ];
  const v: P3[] = [
    ...base.map((p) => up(p, 0)),
    ...base.map((p) => up([p[0] + shift[0], p[1] + shift[1]], h)),
  ];
  const faces = [
    Array.from({ length: n }, (_, i) => n - 1 - i),
    Array.from({ length: n }, (_, i) => n + i),
    ...Array.from({ length: n }, (_, i) => [i, (i + 1) % n, n + ((i + 1) % n), n + i]),
  ];
  return makePoly(names, v, faces);
}

function pyramidOf(base: P2[], apex: P3): Polyhedron {
  const n = base.length;
  const names = [...LETTERS.slice(0, n).split(''), 'S'];
  const v: P3[] = [...base.map((p) => up(p, 0)), apex];
  const faces = [
    Array.from({ length: n }, (_, i) => n - 1 - i),
    ...Array.from({ length: n }, (_, i) => [i, (i + 1) % n, n]),
  ];
  return makePoly(names, v, faces);
}

// ---------- measures

export function volumeOf(p: Polyhedron): number {
  const c = centroid3(p.v);
  let vol = 0;
  for (const f of p.faces) {
    const a = p.v[f[0]!]!;
    for (let i = 1; i + 1 < f.length; i++) {
      const b = p.v[f[i]!]!;
      const d = p.v[f[i + 1]!]!;
      vol += Math.abs(dot3(sub3(a, c), cross3(sub3(b, c), sub3(d, c)))) / 6;
    }
  }
  return vol;
}

export const faceArea = (p: Polyhedron, f: number[]) => area3(f.map((i) => p.v[i]!));

function planeOf(a: P3, b: P3, c: P3): { n: P3; d: number } | null {
  if (collinear3(a, b, c)) return null;
  const n = unit3(cross3(sub3(b, a), sub3(c, a)));
  return { n, d: -dot3(n, a) };
}

const distToPlane = (p: P3, pl: { n: P3; d: number }) => Math.abs(dot3(pl.n, p) + pl.d);

function distToLine(p: P3, a: P3, b: P3): number {
  const d = sub3(b, a);
  return len3(cross3(sub3(p, a), d)) / len3(d);
}

function skewDistance(a: P3, b: P3, c: P3, d: P3): number {
  const u = sub3(b, a);
  const v = sub3(d, c);
  const n = cross3(u, v);
  if (len3(n) < 1e-12) return distToLine(a, c, d);
  return Math.abs(dot3(sub3(c, a), n)) / len3(n);
}

/** Section of a convex polyhedron by a plane: the polygon of edge intersections, in order. */
export function sectionOf(p: Polyhedron, pl: { n: P3; d: number }): P3[] {
  const pts: P3[] = [];
  const push = (q: P3) => {
    if (!pts.some((x) => dist3(x, q) < 1e-9)) pts.push(q);
  };
  for (const [i, j] of p.edges) {
    const a = p.v[i]!;
    const b = p.v[j]!;
    const da = dot3(pl.n, a) + pl.d;
    const db = dot3(pl.n, b) + pl.d;
    if (Math.abs(da) < 1e-9) push(a);
    if (Math.abs(db) < 1e-9) push(b);
    if (da * db < 0) push(lerp3(a, b, da / (da - db)));
  }
  if (pts.length < 3) return pts;
  const c = centroid3(pts);
  const e1 = unit3(sub3(pts[0]!, c));
  const e2 = cross3(pl.n, e1);
  return [...pts].sort(
    (x, y) =>
      Math.atan2(dot3(sub3(x, c), e2), dot3(sub3(x, c), e1)) -
      Math.atan2(dot3(sub3(y, c), e2), dot3(sub3(y, c), e1)),
  );
}

/** Sphere through all vertices, or null (e.g. a pyramid over a rhombus). */
function circumsphere(p: Polyhedron): { c: P3; r: number } | null {
  const [p0, ...rest] = p.v;
  for (let i = 0; i < rest.length; i++)
    for (let j = i + 1; j < rest.length; j++)
      for (let k = j + 1; k < rest.length; k++) {
        const q = [rest[i]!, rest[j]!, rest[k]!];
        const rows = q.map((x) => [2 * (x[0] - p0![0]), 2 * (x[1] - p0![1]), 2 * (x[2] - p0![2])]);
        const rhs = q.map((x) => dot3(x, x) - dot3(p0!, p0!));
        const s = solveLinear(rows, rhs);
        if (!s) continue;
        const c: P3 = [s[0]!, s[1]!, s[2]!];
        const r = dist3(c, p0!);
        return p.v.every((x) => close(dist3(c, x), r, 1e-7)) ? { c, r } : null;
      }
  return null;
}

/** Sphere touching all faces from inside, or null. */
function insphere(p: Polyhedron): { c: P3; r: number } | null {
  const centre = centroid3(p.v);
  const planes = p.faces.map((f) => {
    const pl = planeOf(p.v[f[0]!]!, p.v[f[1]!]!, p.v[f[2]!]!)!;
    // Outward normal.
    return dot3(pl.n, centre) + pl.d > 0 ? { n: mul3(pl.n, -1), d: -pl.d } : pl;
  });
  // n·x + d = −r for every face: x, y, z, r.
  for (let i = 0; i < planes.length; i++)
    for (let j = i + 1; j < planes.length; j++)
      for (let k = j + 1; k < planes.length; k++)
        for (let l = k + 1; l < planes.length; l++) {
          const q = [planes[i]!, planes[j]!, planes[k]!, planes[l]!];
          const s = solveLinear(
            q.map((x) => [x.n[0], x.n[1], x.n[2], 1]),
            q.map((x) => -x.d),
          );
          if (!s) continue;
          const c: P3 = [s[0]!, s[1]!, s[2]!];
          const r = s[3]!;
          if (!(r > 0)) return null;
          return planes.every((x) => close(dot3(x.n, c) + x.d, -r, 1e-7)) ? { c, r } : null;
        }
  return null;
}

/** Net of a polyhedron: faces unfolded onto the base plane around shared edges. */
export function netOf(p: Polyhedron): { faces: P2[][]; names: string[][] } {
  const placed = new Map<number, Map<number, P2>>();
  const base = p.faces[0]!;
  const a0 = p.v[base[0]!]!;
  const e1 = unit3(sub3(p.v[base[1]!]!, a0));
  const nb = unit3(cross3(e1, sub3(p.v[base[2]!]!, a0)));
  const e2 = cross3(nb, e1);
  const m0 = new Map<number, P2>();
  for (const i of base) {
    const d = sub3(p.v[i]!, a0);
    m0.set(i, [dot3(d, e1), dot3(d, e2)]);
  }
  placed.set(0, m0);
  const queue = [0];
  while (queue.length) {
    const fi = queue.shift()!;
    const f = p.faces[fi]!;
    const m = placed.get(fi)!;
    const parentCentre = centroid2([...m.values()]);
    p.faces.forEach((g, gi) => {
      if (placed.has(gi)) return;
      const shared = g.filter((x) => f.includes(x));
      if (shared.length !== 2) return;
      const [u, w] = shared as [number, number];
      const U = m.get(u)!;
      const W = m.get(w)!;
      const ax = unit3(sub3(p.v[w]!, p.v[u]!));
      const L = Math.hypot(W[0] - U[0], W[1] - U[1]);
      const dir: P2 = [(W[0] - U[0]) / L, (W[1] - U[1]) / L];
      let nrm: P2 = [-dir[1], dir[0]];
      // Away from the parent face.
      const side = (parentCentre[0] - U[0]) * nrm[0] + (parentCentre[1] - U[1]) * nrm[1];
      if (side > 0) nrm = [-nrm[0], -nrm[1]];
      const mg = new Map<number, P2>([
        [u, U],
        [w, W],
      ]);
      for (const x of g) {
        if (x === u || x === w) continue;
        const d = sub3(p.v[x]!, p.v[u]!);
        const t = dot3(d, ax);
        const hgt = len3(sub3(d, mul3(ax, t)));
        mg.set(x, [U[0] + dir[0] * t + nrm[0] * hgt, U[1] + dir[1] * t + nrm[1] * hgt]);
      }
      placed.set(gi, mg);
      queue.push(gi);
    });
  }
  const faces: P2[][] = [];
  const names: string[][] = [];
  p.faces.forEach((f, i) => {
    const m = placed.get(i);
    if (!m) return;
    faces.push(f.map((x) => m.get(x)!));
    names.push(f.map((x) => p.names[x]!));
  });
  return { faces, names };
}

function centroid2(ps: P2[]): P2 {
  return [
    ps.reduce((s, p) => s + p[0], 0) / ps.length,
    ps.reduce((s, p) => s + p[1], 0) / ps.length,
  ];
}

// ---------- solve

export function solveSpace(state: SpaceState): SpaceSolution {
  const out: SpaceSolution = {
    poly: null,
    round: null,
    points: {},
    height: null,
    segments: [],
    sections: [],
    spheres: [],
    values: {},
    measures: {},
    issues: [],
    explain: [],
    broken: [],
  };
  const s = state.solid;
  if (!s) return out;
  const v = out.values;
  const ex = out.explain;
  switch (s.kind) {
    case 'cube':
    case 'cuboid': {
      const [a, b, c] = s.kind === 'cube' ? [s.a, s.a, s.a] : [s.a, s.b, s.c];
      out.poly = prismOf(
        [
          [0, 0],
          [a, 0],
          [a, b],
          [0, b],
        ],
        c,
      );
      v.diagonal = Math.sqrt(a * a + b * b + c * c);
      v.height = c;
      ex.push(`d = \\sqrt{a^2 + b^2 + c^2} = ${fmt(v.diagonal)}`);
      break;
    }
    case 'prism': {
      const base = basePolygon(s.base, out.issues);
      if (!base) return out;
      out.poly = prismOf(ccw(base), s.h, s.shift ?? [0, 0]);
      v.height = s.h;
      v.edge = dist3(out.poly.v[0]!, out.poly.v[base.length]!);
      break;
    }
    case 'frustum': {
      if (close(s.a1, s.a2)) {
        out.issues.push(issue('impossible', 'geo.frustumEqual'));
        return out;
      }
      const reg = (a: number) => basePolygon({ type: 'regular', n: s.n, a }, out.issues)!;
      const b1 = reg(s.a1);
      const b2 = reg(s.a2);
      const n = s.n;
      const names = [
        ...LETTERS.slice(0, n).split(''),
        ...LETTERS.slice(0, n)
          .split('')
          .map((c) => `${c}1`),
      ];
      const vv: P3[] = [...b1.map((p) => up(p, 0)), ...b2.map((p) => up(p, s.h))];
      out.poly = makePoly(names, vv, [
        Array.from({ length: n }, (_, i) => n - 1 - i),
        Array.from({ length: n }, (_, i) => n + i),
        ...Array.from({ length: n }, (_, i) => [i, (i + 1) % n, n + ((i + 1) % n), n + i]),
      ]);
      v.height = s.h;
      v.edge = dist3(vv[0]!, vv[n]!);
      const r1 = s.a1 / (2 * Math.tan(Math.PI / n));
      const r2 = s.a2 / (2 * Math.tan(Math.PI / n));
      v.apothem = Math.hypot(s.h, r1 - r2);
      break;
    }
    case 'pyramid': {
      const raw = basePolygon(s.base, out.issues);
      if (!raw) return out;
      const base = ccw(raw);
      const O = circumcentre(base[0]!, base[1]!, base[2]!)!;
      const cyclic = base.every((p) =>
        close(
          Math.hypot(p[0] - O[0], p[1] - O[1]),
          Math.hypot(base[0]![0] - O[0], base[0]![1] - O[1]),
          1e-7,
        ),
      );
      const R = cyclic ? Math.hypot(base[0]![0] - O[0], base[0]![1] - O[1]) : NaN;
      const inc = inradius2(base);
      // Foot of the height.
      let foot: P2;
      let where: NonNullable<SpaceSolution['height']>['where'];
      if (s.apex === 'vertex') {
        foot = base[Math.min(s.vertex ?? 0, base.length - 1)]!;
        where = 'vertex';
      } else if (s.apex === 'in') {
        if (!inc) {
          out.issues.push(issue('impossible', 'geo.noInPoly', { p: 'base' }));
          return out;
        }
        foot = inc.c;
        where = 'in';
      } else if (s.apex === 'point') {
        const c = centroid2(base);
        foot = [c[0] + (s.point?.[0] ?? 0), c[1] + (s.point?.[1] ?? 0)];
        where = 'inside';
      } else {
        foot = cyclic ? O : centroid2(base);
        where = cyclic ? 'circum' : 'inside';
      }
      // Height from h, a lateral edge (apex over the circumcentre) or the apothem (incentre).
      let h = s.h;
      const edgeKnown = s.edge !== undefined;
      if (edgeKnown && s.apex === 'center') {
        if (!cyclic) {
          out.issues.push(issue('impossible', 'geo.noCircumPoly', { p: 'base', sum: 0 }));
          return out;
        }
        if (h !== undefined && s.edge! < h) {
          out.issues.push(
            issue('impossible', 'geo.edgeShorterThanHeight', { edge: fmt(s.edge!), h: fmt(h) }),
          );
          return out;
        }
        if (s.edge! <= R) {
          out.issues.push(
            issue('impossible', 'geo.edgeTooShort', { edge: fmt(s.edge!), R: fmt(R) }),
          );
          return out;
        }
        const hh = Math.sqrt(s.edge! * s.edge! - R * R);
        if (h !== undefined && !close(h, hh)) {
          out.issues.push(
            issue('impossible', 'geo.conditionConflict', {
              key: 'h',
              expected: fmt(hh),
              given: fmt(h),
            }),
          );
          return out;
        }
        h = hh;
      }
      if (s.apothem !== undefined) {
        if (
          !inc ||
          !(s.apex === 'center' || s.apex === 'in') ||
          (s.apex === 'center' && !close(Math.hypot(inc.c[0] - O[0], inc.c[1] - O[1]), 0))
        ) {
          out.issues.push(issue('impossible', 'geo.apothemNotRegular'));
          return out;
        }
        if (s.apothem <= inc.r) {
          out.issues.push(
            issue('impossible', 'geo.apothemTooShort', { ap: fmt(s.apothem), r: fmt(inc.r) }),
          );
          return out;
        }
        const hh = Math.sqrt(s.apothem * s.apothem - inc.r * inc.r);
        if (h !== undefined && !close(h, hh)) {
          out.issues.push(
            issue('impossible', 'geo.conditionConflict', {
              key: 'h',
              expected: fmt(hh),
              given: fmt(h),
            }),
          );
          return out;
        }
        h = hh;
      }
      if (h === undefined) {
        h = 5;
        out.issues.push(issue('note', 'geo.underdetermined', { n: 1, keys: 'h' }));
      }
      // Where the foot is relative to the base (outside is possible, not an error).
      if (where === 'circum' || where === 'inside') {
        const inside = base.every((p, i) => {
          const q = base[(i + 1) % base.length]!;
          return (q[0] - p[0]) * (foot[1] - p[1]) - (q[1] - p[1]) * (foot[0] - p[0]) > 1e-9;
        });
        const onEdge =
          !inside &&
          base.every((p, i) => {
            const q = base[(i + 1) % base.length]!;
            return (q[0] - p[0]) * (foot[1] - p[1]) - (q[1] - p[1]) * (foot[0] - p[0]) > -1e-9;
          });
        if (onEdge) where = 'edge';
        else if (!inside) {
          where = 'outside';
          out.issues.push(issue('note', 'geo.footOutsideBase'));
        }
      }
      const apex: P3 = [foot[0], foot[1], h];
      out.poly = pyramidOf(base, apex);
      out.height = { from: apex, foot: up(foot, 0), where };
      v.height = h;
      const n = base.length;
      v.edge = dist3(apex, out.poly.v[0]!);
      if (cyclic && where === 'circum')
        ex.push(`l = \\sqrt{h^2 + R^2} = \\sqrt{${fmt(h)}^2 + ${fmt(R)}^2} = ${fmt(v.edge)}`);
      if (inc && dist3(up(inc.c, 0), up(foot, 0)) < 1e-9) {
        v.apothem = Math.hypot(h, inc.r);
        v.angleFaceBase = deg(Math.atan2(h, inc.r));
        ex.push(`h_a = \\sqrt{h^2 + r^2} = ${fmt(v.apothem)}`);
      }
      if (cyclic && where === 'circum') v.angleEdgeBase = deg(Math.atan2(h, R));
      out.points.H = up(foot, 0);
      void n;
      break;
    }
    case 'cylinder': {
      out.round = { kind: 'cylinder', r1: s.r, r2: s.r, h: s.h };
      v.volume = Math.PI * s.r * s.r * s.h;
      v.lateral = 2 * Math.PI * s.r * s.h;
      v.baseArea = Math.PI * s.r * s.r;
      v.surface = v.lateral + 2 * v.baseArea;
      v.axial = 2 * s.r * s.h;
      v.height = s.h;
      v.sphereR = Math.hypot(s.r, s.h / 2);
      if (close(s.h, 2 * s.r)) v.inR = s.r;
      ex.push(`V = \\pi r^2 h = ${fmt(v.volume)}`, `S = 2\\pi r(r + h) = ${fmt(v.surface)}`);
      break;
    }
    case 'cone': {
      let h = s.h;
      if (s.l !== undefined) {
        if (s.l <= s.r) {
          out.issues.push(issue('impossible', 'geo.slantTooShort', { l: fmt(s.l), r: fmt(s.r) }));
          return out;
        }
        const hh = Math.sqrt(s.l * s.l - s.r * s.r);
        if (h !== undefined && !close(h, hh)) {
          out.issues.push(
            issue('impossible', h > s.l ? 'geo.edgeShorterThanHeight' : 'geo.conditionConflict', {
              key: 'h',
              edge: fmt(s.l),
              h: fmt(h),
              expected: fmt(hh),
              given: fmt(h),
            }),
          );
          return out;
        }
        h = hh;
      }
      if (h === undefined) {
        h = s.r;
        out.issues.push(issue('note', 'geo.underdetermined', { n: 1, keys: 'h' }));
      }
      const l = Math.hypot(h, s.r);
      out.round = { kind: 'cone', r1: s.r, r2: 0, h };
      v.height = h;
      v.slant = l;
      v.volume = (Math.PI * s.r * s.r * h) / 3;
      v.lateral = Math.PI * s.r * l;
      v.baseArea = Math.PI * s.r * s.r;
      v.surface = v.lateral + v.baseArea;
      v.axial = s.r * h;
      v.sphereR = (l * l) / (2 * h);
      v.inR = (s.r * h) / (s.r + l);
      v.angleEdgeBase = deg(Math.atan2(h, s.r));
      ex.push(`l = \\sqrt{h^2 + r^2} = ${fmt(l)}`, `V = \\tfrac13 \\pi r^2 h = ${fmt(v.volume)}`);
      break;
    }
    case 'tcone': {
      if (close(s.r1, s.r2)) {
        out.issues.push(issue('impossible', 'geo.frustumEqual'));
        return out;
      }
      const l = Math.hypot(s.h, s.r1 - s.r2);
      out.round = { kind: 'tcone', r1: s.r1, r2: s.r2, h: s.h };
      v.height = s.h;
      v.slant = l;
      v.volume = (Math.PI * s.h * (s.r1 * s.r1 + s.r1 * s.r2 + s.r2 * s.r2)) / 3;
      v.lateral = Math.PI * (s.r1 + s.r2) * l;
      v.surface = v.lateral + Math.PI * (s.r1 * s.r1 + s.r2 * s.r2);
      v.axial = (s.r1 + s.r2) * s.h;
      ex.push(`V = \\tfrac13 \\pi h (R^2 + Rr + r^2) = ${fmt(v.volume)}`);
      break;
    }
    case 'sphere': {
      out.round = { kind: 'sphere', r1: s.R, r2: s.R, h: 2 * s.R };
      v.volume = (4 / 3) * Math.PI * s.R ** 3;
      v.surface = 4 * Math.PI * s.R * s.R;
      v.sphereR = s.R;
      ex.push(`V = \\tfrac43 \\pi R^3 = ${fmt(v.volume)}`, `S = 4\\pi R^2 = ${fmt(v.surface)}`);
      break;
    }
    case 'trihedral': {
      const { alpha, beta, gamma } = s;
      const sum = alpha + beta + gamma;
      if (sum >= 360 - 1e-9) {
        out.issues.push(issue('impossible', 'geo.trihedralSum', { sum: fmt(sum) }));
        return out;
      }
      const sorted = [alpha, beta, gamma].sort((x, y) => x - y);
      if (sorted[2]! >= sorted[0]! + sorted[1]! - 1e-9) {
        out.issues.push(
          issue('impossible', 'geo.trihedralTriangle', {
            x: fmt(sorted[0]!),
            y: fmt(sorted[1]!),
            z: fmt(sorted[2]!),
          }),
        );
        return out;
      }
      // Corner S with unit edges: SA on x, SB in the xy plane, SC from the cosines.
      const A: P3 = [1, 0, 0];
      const B: P3 = [Math.cos(rad(gamma)), Math.sin(rad(gamma)), 0];
      const cx = Math.cos(rad(beta));
      const cy = (Math.cos(rad(alpha)) - cx * Math.cos(rad(gamma))) / Math.sin(rad(gamma));
      const cz = Math.sqrt(Math.max(0, 1 - cx * cx - cy * cy));
      const C: P3 = [cx, cy, cz];
      const S: P3 = [0, 0, 0];
      const k = 4;
      out.poly = makePoly(
        ['A', 'B', 'C', 'S'],
        [mul3(A, k), mul3(B, k), mul3(C, k), S],
        [
          [0, 2, 1],
          [0, 1, 3],
          [1, 2, 3],
          [2, 0, 3],
        ],
      );
      // Dihedral angle at the edge SC (opposite the plane angle γ).
      const n1 = cross3(C, A);
      const n2 = cross3(C, B);
      v.dihedral = deg(Math.acos(dot3(unit3(n1), unit3(n2))));
      break;
    }
  }

  const p = out.poly;
  if (p) {
    p.names.forEach((n, i) => (out.points[n] = p.v[i]!));
    if (s.kind !== 'trihedral') {
      v.volume = volumeOf(p);
      const areas = p.faces.map((f) => faceArea(p, f));
      v.surface = areas.reduce((a, b) => a + b, 0);
      v.baseArea = areas[0]!;
      const isPrism =
        s.kind === 'cube' || s.kind === 'cuboid' || s.kind === 'prism' || s.kind === 'frustum';
      v.lateral = v.surface - areas[0]! - (isPrism ? areas[1]! : 0);
      ex.push(
        s.kind === 'pyramid'
          ? `V = \\tfrac13 S_{осн} h = \\tfrac13 \\cdot ${fmt(v.baseArea)} \\cdot ${fmt(v.height!)} = ${fmt(v.volume)}`
          : s.kind === 'frustum'
            ? `V = \\tfrac13 h (S_1 + \\sqrt{S_1 S_2} + S_2) = ${fmt(v.volume)}`
            : `V = S_{осн} h = ${fmt(v.baseArea)} \\cdot ${fmt(v.height!)} = ${fmt(v.volume)}`,
      );
      ex.push(
        `S_{полн} = S_{бок} + S_{осн} = ${fmt(v.lateral)} + ${fmt(v.surface - v.lateral)} = ${fmt(v.surface)}`,
      );
      const cs = circumsphere(p);
      if (cs) v.sphereR = cs.r;
      const is = insphere(p);
      if (is) v.inR = is.r;
    }
  }

  // Constructions.
  for (const o of state.objects) {
    switch (o.t) {
      case 'on': {
        const a = out.points[o.p[0]];
        const b = out.points[o.p[1]];
        if (!a || !b) {
          out.broken.push(o.id);
          break;
        }
        out.points[o.name] = lerp3(a, b, o.k);
        break;
      }
      case 'seg': {
        const a = out.points[o.p[0]];
        const b = out.points[o.p[1]];
        if (!a || !b) out.broken.push(o.id);
        else out.segments.push({ id: o.id, a, b });
        break;
      }
      case 'section': {
        const q = o.p.map((x) => out.points[x]);
        if (!p || q.some((x) => !x)) {
          out.broken.push(o.id);
          break;
        }
        const pl = planeOf(q[0]!, q[1]!, q[2]!);
        if (!pl) {
          out.issues.push(issue('impossible', 'geo.sectionCollinear', { p: o.p.join('') }, o.id));
          out.broken.push(o.id);
          break;
        }
        const poly = sectionOf(p, pl);
        if (poly.length < 3) {
          out.issues.push(issue('note', 'geo.sectionEmpty', {}, o.id));
          out.broken.push(o.id);
          break;
        }
        const area = area3(poly);
        out.sections.push({ id: o.id, pts: poly, area });
        out.measures[o.id] = area;
        if (v.sectionArea === undefined) {
          v.sectionArea = area;
          v.sectionSides = poly.length;
        }
        break;
      }
      case 'sphere': {
        if (out.round) {
          const r = o.kind === 'circum' ? v.sphereR : v.inR;
          const c: P3 = [
            0,
            0,
            out.round.kind === 'sphere'
              ? 0
              : o.kind === 'in' && out.round.kind === 'cone'
                ? (r ?? 0)
                : out.round.h / 2,
          ];
          if (r === undefined) {
            out.issues.push(
              issue(
                'impossible',
                o.kind === 'in' ? 'geo.noInsphere' : 'geo.noCircumsphere',
                {},
                o.id,
              ),
            );
            out.broken.push(o.id);
          } else {
            const cc: P3 =
              out.round.kind === 'cone' && o.kind === 'circum' ? [0, 0, out.round.h - r] : c;
            out.spheres.push({ id: o.id, c: cc, r });
            out.measures[o.id] = r;
          }
          break;
        }
        if (!p) {
          out.broken.push(o.id);
          break;
        }
        const sph = o.kind === 'circum' ? circumsphere(p) : insphere(p);
        if (!sph) {
          out.issues.push(
            issue(
              'impossible',
              o.kind === 'in'
                ? 'geo.noInsphere'
                : s.kind === 'pyramid'
                  ? 'geo.noCircumspherePyramid'
                  : 'geo.noCircumsphere',
              {},
              o.id,
            ),
          );
          out.broken.push(o.id);
          break;
        }
        out.spheres.push({ id: o.id, ...sph });
        out.measures[o.id] = sph.r;
        break;
      }
      case 'measure': {
        const q = o.p.map((x) => out.points[x]);
        if (q.some((x) => !x)) {
          out.broken.push(o.id);
          break;
        }
        const [a, b, c, d] = q as P3[];
        let m = NaN;
        if (o.kind === 'length') m = dist3(a!, b!);
        else if (o.kind === 'angle' && c) m = angle3(a!, b!, c);
        else if (o.kind === 'distLine' && c) m = distToLine(a!, b!, c);
        else if (o.kind === 'distPlane' && c && d) {
          const pl = planeOf(b!, c, d);
          if (pl) m = distToPlane(a!, pl);
        } else if (o.kind === 'skew' && c && d) m = skewDistance(a!, b!, c, d);
        else if (o.kind === 'lineToPlane' && q.length === 5) {
          const pl = planeOf(c!, d!, q[4]!);
          if (pl) {
            const u = unit3(sub3(b!, a!));
            m = deg(Math.asin(Math.min(1, Math.abs(dot3(u, pl.n)))));
          }
        } else if (o.kind === 'dihedral' && c && d) {
          // Edge ab; c and d on the two faces.
          const e = unit3(sub3(b!, a!));
          const perp = (x: P3) => {
            const w = sub3(x, a!);
            return sub3(w, mul3(e, dot3(w, e)));
          };
          const pc = perp(c);
          const pd = perp(d);
          m = deg(Math.acos(Math.max(-1, Math.min(1, dot3(pc, pd) / (len3(pc) * len3(pd))))));
        }
        if (Number.isFinite(m)) out.measures[o.id] = m;
        else out.broken.push(o.id);
        break;
      }
    }
  }
  if (state.objects.length > SPACE_LIMIT - 5)
    out.issues.push(issue('note', 'geo.nearLimit', { n: state.objects.length, max: SPACE_LIMIT }));
  void add3;
  return out;
}
