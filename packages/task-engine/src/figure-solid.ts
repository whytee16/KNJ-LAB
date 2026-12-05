import { z } from 'zod';
import { FigureError, label, labels, num, type Prim, type Pt } from './figure-base.ts';

/**
 * Solid figures for stereometry (ADR-0014). The body is built in 3D (x to the right, y away from
 * the viewer, z up) and drawn in a parallel projection:
 * - polyhedra and coordinate axes — the school oblique (cabinet) projection: the front face keeps
 *   its shape, depth goes at 45° and is halved;
 * - bodies of revolution — the textbook view from slightly above: bases are horizontal ellipses.
 * Hidden edges are dashed: a face is visible when its outer normal looks at the viewer. Extra
 * segments (diagonals, heights, sections) are dashed when they lie only on hidden faces or inside
 * the body. Round bodies use a 48-sided model for that test and are outlined as ellipses.
 */
const pointSchema = z.union([
  /** By coordinates (x towards the viewer, y to the right, z up) — only with shape `axes`. */
  z.object({ name: label, at: z.tuple([num, num, num]), drop: z.boolean().default(false) }),
  /** On the segment between two named points: t = 0 at the first, 1 at the second. */
  z.object({ name: label, on: z.tuple([label, label]), t: num.default(0.5) }),
  /** Centroid of named points (centre of a face or of the base). */
  z.object({ name: label, of: z.array(label).min(2).max(8) }),
]);

export const solidSchema = z.object({
  kind: z.literal('solid'),
  shape: z.enum([
    'cube',
    'cuboid',
    'prism',
    'pyramid',
    'frustum',
    'cylinder',
    'cone',
    'truncated_cone',
    'sphere',
    'axes',
  ]),
  /** Edge of a cube; length of a cuboid; base edge of a prism, pyramid or frustum (bottom). */
  a: num.optional(),
  /** Width of a cuboid (depth); with n = 3 — legs CA = a, CB = b of a right-triangle base; with n = 4 — a rectangle a × b. */
  b: num.optional(),
  /** Height. */
  h: num.optional(),
  /** Top base edge of a frustum. */
  top: num.optional(),
  /** Radius (bottom radius of a truncated cone). */
  r: num.optional(),
  /** Top radius of a truncated cone. */
  r2: num.optional(),
  /** Number of base sides of a prism, pyramid or frustum (regular unless `b` is given). */
  n: z.number().int().min(3).max(8).default(4),
  /** Polyhedra: oblique projection (default) or the view from slightly above, as for round bodies. */
  view: z.enum(['oblique', 'front']).optional(),
  /**
   * Turn of the base about the vertical axis, degrees (counter-clockwise from above). Helps when a
   * vertex projects onto an edge, e.g. a regular tetrahedron reads best with turn = −25. Default:
   * 0 in the oblique projection, 25 in the view from slightly above (else the front face hides the
   * side ones).
   */
  turn: z.number().min(-180).max(180).optional(),
  /** Where the pyramid apex stands: over the centre of the base, over the first vertex, over the circumcentre. */
  apex: z.enum(['center', 'vertex', 'circum']).default('center'),
  /**
   * Own vertex names, in order: base, then top (or the apex). Round bodies: cylinder and
   * truncated cone — O, O₁, A, B, A₁, B₁; cone — O, S, A, B; sphere — O, A. Axes — O.
   */
  vertices: z.array(label).max(16).optional(),
  points: z.array(pointSchema).max(8).default([]),
  /** Extra segments between named points; `dash` overrides the visibility rule. */
  segments: z
    .array(
      z.object({ from: label, to: label, label: label.optional(), dash: z.boolean().optional() }),
    )
    .max(8)
    .default([]),
  /** A section: a polygon through named points, shaded. */
  section: z.array(label).min(3).max(6).optional(),
  /** Labels on edges or segments. */
  edges: z
    .array(z.object({ from: label, to: label, s: label }))
    .max(6)
    .default([]),
  /** Angle arcs at a named point between two others. */
  angles: z
    .array(z.object({ at: label, from: label, to: label, s: label.optional() }))
    .max(3)
    .default([]),
  /** Round bodies: labels of the radius, the height and the slant height (drawn when given). */
  dims: labels(['r', 'h', 'l'] as const),
  /** Axes: length of each axis (default — a little beyond the points). */
  size: num.optional(),
  /**
   * A second body inside (or around) the first, drawn in the accent colour: a ball in a cube, a
   * cone in a cylinder, a cube in a ball. Both are drawn in the view from slightly above. By default
   * the vertical centres coincide; `z` is the height of the inner base (of the centre of a ball)
   * above the outer base (above the centre of an outer ball). Inner vertex names are printed and
   * can be used by points and segments only when given in `vertices`.
   */
  inner: z
    .object({
      shape: z.enum(['cube', 'cuboid', 'prism', 'pyramid', 'cylinder', 'cone', 'sphere']),
      a: num.optional(),
      b: num.optional(),
      h: num.optional(),
      r: num.optional(),
      n: z.number().int().min(3).max(8).default(4),
      turn: z.number().min(-180).max(180).optional(),
      vertices: z.array(label).max(16).optional(),
      dims: labels(['r', 'h', 'l'] as const),
      z: num.optional(),
    })
    .optional(),
});
export type SolidSpec = z.infer<typeof solidSchema>;
type InnerSpec = NonNullable<SolidSpec['inner']>;

type V3 = [number, number, number];
const sub3 = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const add3 = (p: V3, q: V3): V3 => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
const mul3 = (p: V3, k: number): V3 => [p[0] * k, p[1] * k, p[2] * k];
const dot3 = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p: V3, q: V3): V3 => [
  p[1] * q[2] - p[2] * q[1],
  p[2] * q[0] - p[0] * q[2],
  p[0] * q[1] - p[1] * q[0],
];
const mean3 = (ps: V3[]) => mul3(ps.reduce(add3, [0, 0, 0]), 1 / ps.length);
const lerp3 = (p: V3, q: V3, t: number) => add3(p, mul3(sub3(q, p), t));

const LETTERS = 'ABCDEFGH';
const SUB1 = '₁';
const ROUND = new Set(['cylinder', 'cone', 'truncated_cone', 'sphere']);
const FACETS = 48;

interface Body {
  pts: Map<string, V3>;
  /** Faces by point names (polyhedra) or by hidden model indices (round bodies). */
  faces: V3[][];
  /** Visible polyhedron edges to draw with their visibility. */
  edges: [string, string][];
  /** Names printed next to the points. */
  shown: string[];
}

const positive = (v: number | undefined, what: string) => {
  if (v === undefined || !(v > 0) || !Number.isFinite(v))
    throw new FigureError(`${what} must be positive`);
  return v;
};

/** Base polygon in the plane z = 0, counter-clockwise from above, the front edge first. */
function basePolygon(n: number, a: number, b: number | undefined): V3[] {
  // Right triangle ABC with the right angle at C in front: leg CA = a goes back to the left,
  // CB = b back to the right (turned by 45°, so no vertex projects onto another edge).
  if (b !== undefined && n === 3) {
    const k = Math.SQRT1_2;
    const tri: V3[] = [
      [-a * k, a * k, 0],
      [b * k, b * k, 0],
      [0, 0, 0],
    ];
    const c = mean3(tri);
    return tri.map((p) => sub3(p, c));
  }
  if (b !== undefined && n === 4)
    return [
      [-a / 2, -b / 2, 0],
      [a / 2, -b / 2, 0],
      [a / 2, b / 2, 0],
      [-a / 2, b / 2, 0],
    ];
  const R = a / (2 * Math.sin(Math.PI / n));
  const start = -90 - 180 / n;
  return Array.from({ length: n }, (_, i) => {
    const t = ((start + (360 * i) / n) * Math.PI) / 180;
    return [R * Math.cos(t), R * Math.sin(t), 0] as V3;
  });
}

function circumcentre(p: V3[]): V3 {
  if (p.length !== 3) return mean3(p);
  const [A, B, C] = p as [V3, V3, V3];
  const b = sub3(B, A);
  const c = sub3(C, A);
  const d = 2 * (b[0] * c[1] - b[1] * c[0]);
  const bb = b[0] ** 2 + b[1] ** 2;
  const cc = c[0] ** 2 + c[1] ** 2;
  return [A[0] + (c[1] * bb - b[1] * cc) / d, A[1] + (b[0] * cc - c[0] * bb) / d, 0];
}

function polyhedron(spec: SolidSpec, n: (v: string | number) => number): Body {
  const names = spec.vertices;
  const pts = new Map<string, V3>();
  const faces: V3[][] = [];
  const edges: [string, string][] = [];
  const put = (i: number, def: string, p: V3) => {
    const name = names?.[i] ?? def;
    if (pts.has(name)) throw new FigureError(`duplicate point ${name}`);
    pts.set(name, p);
    return name;
  };
  const ring = (ns: string[]) => ns.forEach((p, i) => edges.push([p, ns[(i + 1) % ns.length]!]));
  let base: V3[];
  const shape = spec.shape;
  if (shape === 'cube' || shape === 'cuboid') {
    const a = positive(spec.a === undefined ? undefined : n(spec.a), 'a');
    const b = shape === 'cube' ? a : positive(spec.b === undefined ? undefined : n(spec.b), 'b');
    base = basePolygon(4, a, b);
  } else {
    const a = positive(spec.a === undefined ? undefined : n(spec.a), 'a');
    const b = spec.b === undefined ? undefined : positive(n(spec.b), 'b');
    if (b !== undefined && spec.n > 4) throw new FigureError('b needs n = 3 or 4');
    base = basePolygon(spec.n, a, b);
  }
  const turn = spec.turn ?? (spec.view === 'front' || spec.inner ? 25 : 0);
  if (turn) {
    const t = (turn * Math.PI) / 180;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    base = base.map(([x, y]) => [x * c - y * s, x * s + y * c, 0] as V3);
  }
  const k = base.length;
  const h =
    shape === 'cube'
      ? positive(n(spec.a!), 'a')
      : positive(spec.h === undefined ? undefined : n(spec.h), 'h');
  const bottom = base.map((p, i) => put(i, LETTERS[i]!, p));
  faces.push([...bottom].reverse().map((s) => pts.get(s)!));
  ring(bottom);
  if (shape === 'pyramid') {
    const c =
      spec.apex === 'vertex' ? base[0]! : spec.apex === 'circum' ? circumcentre(base) : mean3(base);
    const S = put(k, 'S', [c[0], c[1], h]);
    bottom.forEach((p, i) => {
      faces.push([pts.get(p)!, pts.get(bottom[(i + 1) % k]!)!, pts.get(S)!]);
      edges.push([p, S]);
    });
  } else {
    let topPts = base.map((p) => [p[0], p[1], h] as V3);
    if (shape === 'frustum') {
      const t = positive(spec.top === undefined ? undefined : n(spec.top), 'top');
      const a = n(spec.a!);
      if (!(t < a)) throw new FigureError('top must be less than a');
      const c = mean3(base);
      topPts = base.map((p) => {
        const q = lerp3(c, p, t / a);
        return [q[0], q[1], h] as V3;
      });
    }
    const top = topPts.map((p, i) => put(k + i, `${LETTERS[i]}${SUB1}`, p));
    faces.push(top.map((s) => pts.get(s)!));
    ring(top);
    bottom.forEach((p, i) => {
      const j = (i + 1) % k;
      faces.push([pts.get(p)!, pts.get(bottom[j]!)!, pts.get(top[j]!)!, pts.get(top[i]!)!]);
      edges.push([p, top[i]!]);
    });
  }
  return { pts, faces, edges, shown: [...pts.keys()] };
}

function roundBody(spec: SolidSpec, n: (v: string | number) => number): Body {
  const names = spec.vertices;
  const pts = new Map<string, V3>();
  const faces: V3[][] = [];
  const put = (i: number, def: string, p: V3) => pts.set(names?.[i] ?? def, p);
  const r = positive(spec.r === undefined ? undefined : n(spec.r), 'r');
  const circle = (rr: number, z: number) =>
    Array.from({ length: FACETS }, (_, i) => {
      const t = (2 * Math.PI * i) / FACETS;
      return [rr * Math.cos(t), rr * Math.sin(t), z] as V3;
    });
  if (spec.shape === 'sphere') {
    put(0, 'O', [0, 0, 0]);
    put(1, 'A', [r, 0, 0]);
    return { pts, faces, edges: [], shown: names ? [...pts.keys()] : [] };
  }
  const h = positive(spec.h === undefined ? undefined : n(spec.h), 'h');
  const low = circle(r, 0);
  faces.push([...low].reverse());
  put(0, 'O', [0, 0, 0]);
  if (spec.shape === 'cone') {
    put(1, 'S', [0, 0, h]);
    put(2, 'A', [-r, 0, 0]);
    put(3, 'B', [r, 0, 0]);
    low.forEach((p, i) => faces.push([p, low[(i + 1) % FACETS]!, [0, 0, h]]));
  } else {
    const r2 =
      spec.shape === 'cylinder'
        ? r
        : positive(spec.r2 === undefined ? undefined : n(spec.r2), 'r2');
    const up = circle(r2, h);
    faces.push(up);
    low.forEach((p, i) => {
      const j = (i + 1) % FACETS;
      faces.push([p, low[j]!, up[j]!, up[i]!]);
    });
    put(1, `O${SUB1}`, [0, 0, h]);
    put(2, 'A', [-r, 0, 0]);
    put(3, 'B', [r, 0, 0]);
    put(4, `A${SUB1}`, [-r2, 0, h]);
    put(5, `B${SUB1}`, [r2, 0, h]);
  }
  return { pts, faces, edges: [], shown: names ? [...pts.keys()] : [] };
}

/** Height of the vertical centre above the base (a ball: its centre is the origin). */
function zCentre(spec: SolidSpec | InnerSpec, n: (v: string | number) => number) {
  if (spec.shape === 'sphere' || spec.shape === 'axes') return 0;
  const h = spec.shape === 'cube' ? spec.a : spec.h;
  return positive(h === undefined ? undefined : n(h), spec.shape === 'cube' ? 'a' : 'h') / 2;
}

/** The inner body as a full spec, drawn from slightly above. */
const innerSpec = (i: InnerSpec): SolidSpec => ({
  ...i,
  kind: 'solid',
  view: 'front',
  apex: 'center',
  points: [],
  segments: [],
  edges: [],
  angles: [],
});

const shiftPrim = (p: Prim, dz: number): Prim => {
  const s = (q: Pt): Pt => [q[0], q[1] + dz];
  const tone = (t: Prim & { tone?: string }) =>
    !t.tone || t.tone === 'ink' ? { tone: 'accent' as const } : {};
  switch (p.t) {
    case 'line':
      return { ...p, a: s(p.a), b: s(p.b), ...tone(p) };
    case 'poly':
      return { ...p, pts: p.pts.map(s), ...tone(p) };
    case 'circle':
    case 'arc':
      return { ...p, c: s(p.c), ...tone(p) };
    case 'arrow':
      return { ...p, a: s(p.a), b: s(p.b) };
    case 'mark':
    case 'text':
    case 'dot':
      return { ...p, at: s(p.at) };
  }
};

export function solidPrims(
  spec: SolidSpec,
  n: (v: string | number) => number,
  L: (s: string | undefined) => string | undefined,
  names = true,
): Prim[] {
  const round = ROUND.has(spec.shape);
  const view = round || spec.inner ? 'front' : (spec.view ?? 'oblique');
  const [qa, qb] = view === 'front' ? [0, 0.35] : [0.5 * Math.SQRT1_2, 0.5 * Math.SQRT1_2];
  const P = (v: V3): Pt => [v[0] + qa * v[1], v[2] + qb * v[1]];
  /** Points towards the viewer: the projection direction reversed. */
  const eye: V3 = [qa, -1, qb];

  let body: Body;
  if (spec.shape === 'axes') {
    const o = new Map<string, V3>([[spec.vertices?.[0] ?? 'O', [0, 0, 0]]]);
    body = { pts: o, faces: [], edges: [], shown: [...o.keys()] };
  } else body = round ? roundBody(spec, n) : polyhedron(spec, n);
  const { pts } = body;
  if (!names) body.shown = [];

  // The inner body: drawn on its own, shifted up; its named vertices join the outer ones.
  let innerPrims: Prim[] = [];
  if (spec.inner) {
    if (spec.shape === 'axes') throw new FigureError('axes take no inner body');
    const i = spec.inner;
    const dz = i.z !== undefined ? n(i.z) : zCentre(spec, n) - zCentre(i, n);
    const full = innerSpec(i);
    innerPrims = solidPrims(full, n, L, !!i.vertices).map((p) => shiftPrim(p, dz));
    if (i.vertices) {
      const ib = ROUND.has(i.shape) ? roundBody(full, n) : polyhedron(full, n);
      for (const [k, v] of ib.pts) {
        // Unprinted default names of a round body (O, A of a ball) give way to the inner ones.
        if (pts.has(k) && body.shown.includes(k)) throw new FigureError(`duplicate point ${k}`);
        pts.set(k, [v[0], v[1], v[2] + dz]);
      }
    }
  }

  // Extra points, in order: each may refer to the ones before it.
  const extra: string[] = [];
  const drops: V3[] = [];
  const get = (name: string) => {
    const p = pts.get(name);
    if (!p) throw new FigureError(`unknown point ${name}`);
    return p;
  };
  for (const p of spec.points) {
    if (pts.has(p.name)) throw new FigureError(`duplicate point ${p.name}`);
    let v: V3;
    if ('at' in p) {
      if (spec.shape !== 'axes') throw new FigureError('coordinates need shape axes');
      const [x, y, z] = p.at.map((c) => n(c)) as V3;
      v = [y, -x, z];
      if (p.drop) drops.push(v);
    } else if ('on' in p) v = lerp3(get(p.on[0]), get(p.on[1]), n(p.t));
    else v = mean3(p.of.map(get));
    pts.set(p.name, v);
    extra.push(p.name);
  }

  // Face visibility and which faces hold a point.
  const faceInfo = body.faces.map((f) => {
    const c = mean3(f);
    let nn = cross(sub3(f[1]!, f[0]!), sub3(f[2]!, f[0]!));
    const inner = mean3(body.faces.flat());
    if (dot3(nn, sub3(c, inner)) < 0) nn = mul3(nn, -1);
    const len = Math.hypot(...nn) || 1;
    return { f, c, nn: mul3(nn, 1 / len), visible: dot3(nn, eye) > 1e-9 };
  });
  const all = [...pts.values()];
  const extent = Math.max(
    1e-9,
    ...all.map((p) => Math.hypot(...P(p))),
    ...body.faces.flat().map((p) => Math.hypot(...P(p))),
  );
  const eps = extent * 1e-6;
  const onFace = (p: V3, i: number) =>
    Math.abs(dot3(faceInfo[i]!.nn, sub3(p, faceInfo[i]!.c))) < eps;
  const hidden = (a: V3, b: V3) => {
    if (spec.shape === 'axes') return false;
    // A chord or a radius of a ball runs inside it.
    if (spec.shape === 'sphere') return true;
    const common = faceInfo.map((_, i) => i).filter((i) => onFace(a, i) && onFace(b, i));
    if (!common.length) return true;
    return !common.some((i) => faceInfo[i]!.visible);
  };

  const out: Prim[] = [];
  const g = extent * 0.08;
  const centre2 = (() => {
    const ps = (body.faces.length ? body.faces.flat() : all).map(P);
    return [
      ps.reduce((s, p) => s + p[0], 0) / ps.length,
      ps.reduce((s, p) => s + p[1], 0) / ps.length,
    ] as Pt;
  })();
  const away = (p: Pt, d: number): Pt => {
    const v: Pt = [p[0] - centre2[0], p[1] - centre2[1]];
    const l = Math.hypot(...v);
    if (l < extent * 0.05) return [p[0] + d * 0.7, p[1] - d * 0.7];
    return [p[0] + (v[0] / l) * d, p[1] + (v[1] / l) * d];
  };

  // Section first, so edges are drawn over its fill.
  if (spec.section) {
    const sec = spec.section.map(get);
    out.push({ t: 'poly', pts: sec.map(P), closed: true, fill: 'liquid' });
    sec.forEach((p, i) => {
      const q = sec[(i + 1) % sec.length]!;
      out.push({ t: 'line', a: P(p), b: P(q), tone: 'accent', dash: hidden(p, q) });
    });
  }

  if (round) out.push(...roundOutline(spec, n, L, P));
  else if (spec.shape === 'axes') {
    const coords = [...pts.values()];
    const size =
      spec.size !== undefined
        ? positive(n(spec.size), 'size')
        : Math.max(3, ...coords.flatMap((p) => p.map(Math.abs))) + 1.5;
    const tips: [V3, string][] = [
      [[0, -size, 0], 'x'],
      [[size, 0, 0], 'y'],
      [[0, 0, size], 'z'],
    ];
    const shift: Record<string, Pt> = { x: [-0.3, -0.3], y: [0.1, -0.4], z: [0.35, 0] };
    for (const [tip, s] of tips) {
      out.push({ t: 'arrow', a: P(mul3(tip, -0.15)), b: P(tip), tone: 'ink' });
      out.push({ t: 'text', at: add2(P(tip), shift[s]!), s });
    }
    for (const v of drops) {
      const foot: V3 = [v[0], v[1], 0];
      out.push({ t: 'line', a: P(v), b: P(foot), dash: true, tone: 'muted', width: 1.2 });
      out.push({
        t: 'line',
        a: P(foot),
        b: P([v[0], 0, 0]),
        dash: true,
        tone: 'muted',
        width: 1.2,
      });
      out.push({
        t: 'line',
        a: P(foot),
        b: P([0, v[1], 0]),
        dash: true,
        tone: 'muted',
        width: 1.2,
      });
    }
  } else {
    // Each polyhedron edge is visible when one of its faces is.
    for (const [s, e] of body.edges) {
      const a = get(s);
      const b = get(e);
      const vis = faceInfo.some((fi, i) => fi.visible && onFace(a, i) && onFace(b, i));
      out.push({
        t: 'line',
        a: P(a),
        b: P(b),
        dash: !vis,
        tone: vis ? 'ink' : 'muted',
        width: vis ? 2 : 1.4,
      });
    }
  }

  out.push(...innerPrims);
  for (const s of spec.segments) {
    const a = get(s.from);
    const b = get(s.to);
    out.push({ t: 'line', a: P(a), b: P(b), tone: 'accent', dash: s.dash ?? hidden(a, b) });
    if (s.label)
      out.push({ t: 'text', at: away(mid2(P(a), P(b)), g * 0.8), s: L(s.label)!, tone: 'accent' });
  }
  for (const e of spec.edges) {
    const m = mid2(P(get(e.from)), P(get(e.to)));
    out.push({ t: 'text', at: away(m, g), s: L(e.s)! });
  }
  for (const an of spec.angles) {
    out.push(...arc2(P(get(an.at)), P(get(an.from)), P(get(an.to)), g * 1.2, L(an.s)));
  }
  for (const name of extra) out.push({ t: 'dot', at: P(get(name)), tone: 'ink' });
  for (const name of [...body.shown, ...extra]) {
    const at = P(get(name));
    const origin = spec.shape === 'axes' && name === body.shown[0];
    out.push({ t: 'text', at: origin ? add2(at, [-0.35, 0.35]) : away(at, g), s: name });
  }
  return out;
}

const add2 = (p: Pt, q: Pt): Pt => [p[0] + q[0], p[1] + q[1]];
const mid2 = (p: Pt, q: Pt): Pt => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];

function arc2(v: Pt, p: Pt, q: Pt, r: number, s?: string): Prim[] {
  let a0 = Math.atan2(p[1] - v[1], p[0] - v[0]);
  const a1 = Math.atan2(q[1] - v[1], q[0] - v[0]);
  let d = a1 - a0;
  while (d <= -Math.PI) d += 2 * Math.PI;
  while (d > Math.PI) d -= 2 * Math.PI;
  if (d < 0) a0 = a1;
  const span = Math.abs(d);
  const out: Prim[] = [{ t: 'arc', c: v, r, a0, a1: a0 + span, tone: 'accent' }];
  const m = a0 + span / 2;
  if (s)
    out.push({
      t: 'text',
      at: [v[0] + r * 1.9 * Math.cos(m), v[1] + r * 1.9 * Math.sin(m)],
      s,
      tone: 'accent',
    });
  return out;
}

/** Outline of a round body: ellipses with the far half dashed, silhouettes, dimension labels. */
function roundOutline(
  spec: SolidSpec,
  n: (v: string | number) => number,
  L: (s: string | undefined) => string | undefined,
  P: (v: V3) => Pt,
): Prim[] {
  const out: Prim[] = [];
  const r = n(spec.r!);
  const q = 0.35;
  const arc = (rr: number, z: number, t0: number, t1: number, dash: boolean) => {
    const k = 40;
    const pts: Pt[] = [];
    for (let i = 0; i <= k; i++) {
      const t = t0 + ((t1 - t0) * i) / k;
      pts.push(P([rr * Math.cos(t), rr * Math.sin(t), z]));
    }
    out.push({ t: 'poly', pts, dash, tone: dash ? 'muted' : 'ink' });
  };
  const labels = Object.fromEntries(
    Object.entries(spec.dims).map(([k, v]) => [k, L(v)]),
  ) as SolidSpec['dims'];
  if (spec.shape === 'sphere') {
    out.push({ t: 'circle', c: [0, 0], r, tone: 'ink' });
    arc(r, 0, Math.PI, 2 * Math.PI, false);
    arc(r, 0, 0, Math.PI, true);
    out.push({ t: 'dot', at: [0, 0], tone: 'ink' });
    if (labels.r) {
      out.push({ t: 'line', a: [0, 0], b: [r, 0], tone: 'accent', dash: true });
      out.push({ t: 'text', at: [r / 2, 0.12 * r], s: L(labels.r)!, tone: 'accent' });
    }
    return out;
  }
  const h = n(spec.h!);
  if (spec.shape === 'cone') {
    const s = Math.min(1, (q * r) / h);
    const ts = Math.asin(s);
    // Front arc from the left tangent point round the near side to the right one.
    arc(r, 0, Math.PI - ts, 2 * Math.PI + ts, false);
    arc(r, 0, ts, Math.PI - ts, true);
    if (s < 1) {
      out.push({ t: 'line', a: P([r * Math.cos(ts), r * s, 0]), b: P([0, 0, h]) });
      out.push({ t: 'line', a: P([-r * Math.cos(ts), r * s, 0]), b: P([0, 0, h]) });
    }
    if (labels.h) {
      out.push({ t: 'line', a: P([0, 0, 0]), b: P([0, 0, h]), tone: 'accent', dash: true });
      out.push({ t: 'text', at: [-0.1 * r, h / 2], s: labels.h, anchor: 'end', tone: 'accent' });
    }
    if (labels.l)
      out.push({
        t: 'text',
        at: [r / 2 + 0.15 * r, h / 2 + 0.05 * h],
        s: labels.l,
        anchor: 'start',
      });
  } else {
    const r2 = spec.shape === 'cylinder' ? r : n(spec.r2!);
    arc(r, 0, Math.PI, 2 * Math.PI, false);
    arc(r, 0, 0, Math.PI, true);
    arc(r2, h, 0, 2 * Math.PI, false);
    out.push({ t: 'line', a: P([r, 0, 0]), b: P([r2, 0, h]) });
    out.push({ t: 'line', a: P([-r, 0, 0]), b: P([-r2, 0, h]) });
    if (labels.h) {
      out.push({ t: 'line', a: P([0, 0, 0]), b: P([0, 0, h]), tone: 'accent', dash: true });
      out.push({ t: 'text', at: [0.08 * r, h / 2], s: labels.h, anchor: 'start', tone: 'accent' });
    }
    if (labels.l)
      out.push({ t: 'text', at: [(r + r2) / 2 + 0.12 * r, h / 2], s: labels.l, anchor: 'start' });
  }
  if (labels.r) {
    out.push({ t: 'line', a: P([0, 0, 0]), b: P([r, 0, 0]), tone: 'accent', dash: true });
    out.push({ t: 'text', at: [r / 2, -0.12 * r], s: labels.r, tone: 'accent' });
  }
  return out;
}
