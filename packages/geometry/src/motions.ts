import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';
import type { P3 } from './vec.ts';

/**
 * «Движения в пространстве»: a cube, a regular quadrilateral pyramid or a regular triangular prism
 * in coordinates, moved by a translation, a rotation about a coordinate axis, a symmetry (about the
 * origin, a coordinate axis or a coordinate plane) or scaled by a homothety with the centre at the
 * origin. The model gives the image of every vertex, what is preserved (lengths, angles,
 * orientation, volume) and the coordinate formula of the transformation.
 *
 * Coordinates are school ones: x to the right, y away from the viewer, z up (right-handed).
 */
export const MOTION_FIGURES = ['cube', 'pyramid', 'prism'] as const;
export type MotionFigure = (typeof MOTION_FIGURES)[number];
export const MOTION_KINDS = ['translate', 'rotate', 'reflect', 'scale'] as const;
export type MotionKind = (typeof MOTION_KINDS)[number];
export const MOTION_AXES = ['x', 'y', 'z'] as const;
export type MotionAxis = (typeof MOTION_AXES)[number];
/** Symmetry about the origin O, a coordinate axis, or a coordinate plane. */
export const MOTION_MIRRORS = ['O', 'x', 'y', 'z', 'xy', 'yz', 'xz'] as const;
export type MotionMirror = (typeof MOTION_MIRRORS)[number];

const coord = (def: number) => z.number().finite().min(-6).max(6).default(def);

export const motionStateSchema = z.object({
  figure: z.enum(MOTION_FIGURES).default('cube'),
  /** Edge of the cube, side of the base (pyramid, prism); the height equals it too. */
  a: z.number().finite().min(0.5).max(4).default(2),
  /** Vertex A of the figure. */
  ax: coord(1),
  ay: coord(1),
  az: coord(0),
  kind: z.enum(MOTION_KINDS).default('rotate'),
  /** Translation vector. */
  px: coord(3),
  py: coord(-2),
  pz: coord(1),
  axis: z.enum(MOTION_AXES).default('z'),
  /** Rotation angle, degrees, counterclockwise looking from the end of the axis. */
  angle: z.number().finite().min(-360).max(360).default(90),
  mirror: z.enum(MOTION_MIRRORS).default('xy'),
  /** Homothety coefficient (centre O). */
  k: z.number().finite().min(-3).max(3).default(2),
  /** The vertex whose coordinates are followed. */
  point: z.number().int().min(0).max(7).default(6),
});
export type MotionState = z.infer<typeof motionStateSchema>;

export interface MotionShape {
  /** Vertex names: «A», «B1» (index 1 is drawn as a subscript). */
  names: string[];
  vertices: P3[];
  edges: [number, number][];
  /** Faces as vertex loops, counterclockwise seen from outside. */
  faces: number[][];
  volume: number;
}

/** The figure in its place (before the transformation). */
export function motionShape(s: MotionState): MotionShape {
  const { a } = s;
  const A: P3 = [s.ax, s.ay, s.az];
  const at = (x: number, y: number, zz: number): P3 => [A[0] + x, A[1] + y, A[2] + zz];
  switch (s.figure) {
    case 'cube':
      return {
        names: ['A', 'B', 'C', 'D', 'A1', 'B1', 'C1', 'D1'],
        vertices: [
          at(0, 0, 0),
          at(a, 0, 0),
          at(a, a, 0),
          at(0, a, 0),
          at(0, 0, a),
          at(a, 0, a),
          at(a, a, a),
          at(0, a, a),
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 0],
          [4, 5],
          [5, 6],
          [6, 7],
          [7, 4],
          [0, 4],
          [1, 5],
          [2, 6],
          [3, 7],
        ],
        faces: [
          [0, 3, 2, 1],
          [4, 5, 6, 7],
          [0, 1, 5, 4],
          [1, 2, 6, 5],
          [2, 3, 7, 6],
          [3, 0, 4, 7],
        ],
        volume: a ** 3,
      };
    case 'pyramid':
      // Regular quadrilateral pyramid: square base ABCD, apex S over its centre at height a.
      return {
        names: ['A', 'B', 'C', 'D', 'S'],
        vertices: [at(0, 0, 0), at(a, 0, 0), at(a, a, 0), at(0, a, 0), at(a / 2, a / 2, a)],
        edges: [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 0],
          [0, 4],
          [1, 4],
          [2, 4],
          [3, 4],
        ],
        faces: [
          [0, 3, 2, 1],
          [0, 1, 4],
          [1, 2, 4],
          [2, 3, 4],
          [3, 0, 4],
        ],
        volume: a ** 3 / 3,
      };
    case 'prism': {
      // Regular triangular prism: equilateral ABC, lateral edges of length a.
      const h = (a * Math.sqrt(3)) / 2;
      return {
        names: ['A', 'B', 'C', 'A1', 'B1', 'C1'],
        vertices: [
          at(0, 0, 0),
          at(a, 0, 0),
          at(a / 2, h, 0),
          at(0, 0, a),
          at(a, 0, a),
          at(a / 2, h, a),
        ],
        edges: [
          [0, 1],
          [1, 2],
          [2, 0],
          [3, 4],
          [4, 5],
          [5, 3],
          [0, 3],
          [1, 4],
          [2, 5],
        ],
        faces: [
          [0, 2, 1],
          [3, 4, 5],
          [0, 1, 4, 3],
          [1, 2, 5, 4],
          [2, 0, 3, 5],
        ],
        volume: (Math.sqrt(3) / 4) * a * a * a,
      };
    }
  }
}

/** p′ = M·p + b. */
export interface Affine {
  m: [P3, P3, P3];
  b: P3;
}

const I: [P3, P3, P3] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const scaled = (k: number): [P3, P3, P3] => [
  [k, 0, 0],
  [0, k, 0],
  [0, 0, k],
];
const AXIS_INDEX: Record<MotionAxis, number> = { x: 0, y: 1, z: 2 };

/** Rotation by `deg` about a coordinate axis (right-hand rule). */
function rotation(axis: MotionAxis, deg: number): [P3, P3, P3] {
  const t = (deg * Math.PI) / 180;
  // Exact values for multiples of 90° (cos 90° is not exactly 0 in floating point).
  const r = (v: number) => (Math.abs(v - Math.round(v)) < 1e-12 ? Math.round(v) : v);
  const c = r(Math.cos(t));
  const sn = r(Math.sin(t));
  switch (axis) {
    case 'x':
      return [
        [1, 0, 0],
        [0, c, -sn],
        [0, sn, c],
      ];
    case 'y':
      return [
        [c, 0, sn],
        [0, 1, 0],
        [-sn, 0, c],
      ];
    case 'z':
      return [
        [c, -sn, 0],
        [sn, c, 0],
        [0, 0, 1],
      ];
  }
}

/**
 * The transformation, or its part `t` (0…1) for the animation: a translation by t·p, a rotation by
 * t·φ, a homothety with 1 + t(k − 1); a symmetry about a plane or O folds the figure through it,
 * a symmetry about an axis is the half-turn about it.
 */
export function motionAffine(s: MotionState, t = 1): Affine {
  switch (s.kind) {
    case 'translate':
      return { m: I, b: [s.px * t, s.py * t, s.pz * t] };
    case 'rotate':
      return { m: rotation(s.axis, s.angle * t), b: [0, 0, 0] };
    case 'scale':
      return { m: scaled(1 + t * (s.k - 1)), b: [0, 0, 0] };
    case 'reflect': {
      const f = 1 - 2 * t;
      if (s.mirror === 'O') return { m: scaled(f), b: [0, 0, 0] };
      if (s.mirror.length === 1)
        return { m: rotation(s.mirror as MotionAxis, 180 * t), b: [0, 0, 0] };
      // A plane: the coordinate that is not in its name changes sign.
      const n = ['x', 'y', 'z'].findIndex((c) => !s.mirror.includes(c));
      const m = I.map((row, i) => row.map((v) => (i === n ? v * f : v)) as unknown as P3) as [
        P3,
        P3,
        P3,
      ];
      return { m, b: [0, 0, 0] };
    }
  }
}

export function applyAffine(f: Affine, p: P3): P3 {
  const out = f.m.map((row, i) => row[0] * p[0] + row[1] * p[1] + row[2] * p[2] + f.b[i]!);
  // −0 and 1e-16 from the trigonometry are shown as 0.
  return out.map((v) => (Math.abs(v) < 1e-9 ? 0 : Number(v.toFixed(9)))) as unknown as P3;
}

export function det3(m: [P3, P3, P3]): number {
  return (
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  );
}

/** The image of the whole figure. */
export function motionImage(s: MotionState, t = 1): P3[] {
  const f = motionAffine(s, t);
  return motionShape(s).vertices.map((p) => applyAffine(f, p));
}

/** What stays fixed: the set of fixed points of the full transformation (i18n key suffix). */
export function motionFixed(s: MotionState): 'all' | 'none' | 'point' | 'line' | 'plane' {
  switch (s.kind) {
    case 'translate':
      return s.px === 0 && s.py === 0 && s.pz === 0 ? 'all' : 'none';
    case 'rotate':
      return s.angle % 360 === 0 ? 'all' : 'line';
    case 'scale':
      return s.k === 1 ? 'all' : 'point';
    case 'reflect':
      return s.mirror === 'O' ? 'point' : s.mirror.length === 1 ? 'line' : 'plane';
  }
}

/** The coordinate formula (x; y; z) → (…) in TeX, with the parameters substituted. */
export function motionFormulaTex(s: MotionState): string {
  const num = (v: number) => fmt(v);
  const sgn = (v: number) => (v < 0 ? `- ${num(-v)}` : `+ ${num(v)}`);
  switch (s.kind) {
    case 'translate':
      return `(x;\\ y;\\ z) \\to (x ${sgn(s.px)};\\ y ${sgn(s.py)};\\ z ${sgn(s.pz)})`;
    case 'scale':
      return `(x;\\ y;\\ z) \\to (${num(s.k)}x;\\ ${num(s.k)}y;\\ ${num(s.k)}z)`;
    case 'rotate': {
      const [u, v] = s.axis === 'x' ? ['y', 'z'] : s.axis === 'y' ? ['z', 'x'] : ['x', 'y'];
      const phi = `${num(s.angle)}^\\circ`;
      const rot = `${u}' = ${u}\\cos ${phi} - ${v}\\sin ${phi},\\ ${v}' = ${u}\\sin ${phi} + ${v}\\cos ${phi}`;
      return `${rot},\\ ${s.axis}' = ${s.axis}`;
    }
    case 'reflect': {
      const neg = (c: string) =>
        s.mirror === 'O' || (s.mirror.length === 1 ? s.mirror !== c : !s.mirror.includes(c));
      return `(x;\\ y;\\ z) \\to (${['x', 'y', 'z'].map((c) => (neg(c) ? `-${c}` : c)).join(';\\ ')})`;
    }
  }
}

const fmt = (x: number, d = 3) => String(Number(x.toFixed(d))).replace('.', '{,}');

const ASKS: Record<string, AskSpec> = {
  x: { unit: '1', symbol: "x'", digits: 2 },
  y: { unit: '1', symbol: "y'", digits: 2 },
  z: { unit: '1', symbol: "z'", digits: 2 },
  dist: { unit: '1', symbol: "PP'", digits: 2 },
  edge: { unit: '1', symbol: "a'", digits: 2 },
  vRatio: { unit: '1', symbol: "V'/V", digits: 3 },
};

export const spaceMotions: KitLab<MotionState> = {
  code: 'space-motions',
  // Not in the 56-lab specification: built from the owner's reference images of 17.12.2026
  // («Geometry Explorer»), for the topic «Движения и подобие в пространстве».
  specId: '—',
  stateSchema: motionStateSchema as z.ZodType<MotionState>,
  limits: {},
  defaultState: () => motionStateSchema.parse({}),
  fromPreset({ values: v, options: o }) {
    const raw: Record<string, unknown> = { ...motionStateSchema.parse({}) };
    for (const key of ['a', 'ax', 'ay', 'az', 'px', 'py', 'pz', 'angle', 'k', 'point'] as const)
      if (v[key] !== undefined) raw[key] = v[key];
    if (MOTION_FIGURES.includes(o.figure as MotionFigure)) raw.figure = o.figure;
    if (MOTION_KINDS.includes(o.kind as MotionKind)) raw.kind = o.kind;
    if (MOTION_AXES.includes(o.axis as MotionAxis)) raw.axis = o.axis;
    if (MOTION_MIRRORS.includes(o.mirror as MotionMirror)) raw.mirror = o.mirror;
    const parsed = motionStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : motionStateSchema.parse({});
  },
  solve(s) {
    const issues: Issue[] = [];
    const explain: string[] = [];
    const values: Record<string, number> = {};
    if (s.kind === 'scale' && s.k === 0) issues.push(issue('impossible', 'motionKZero'));
    if (isBlocked(issues)) return { values, issues, explain };
    const shape = motionShape(s);
    const i = Math.min(s.point, shape.vertices.length - 1);
    const P = shape.vertices[i]!;
    const f = motionAffine(s);
    const Q = applyAffine(f, P);
    const det = det3(f.m);
    const ratio = Math.abs(det) ** (1 / 3);
    values.x = Q[0];
    values.y = Q[1];
    values.z = Q[2];
    values.dist = Math.hypot(Q[0] - P[0], Q[1] - P[1], Q[2] - P[2]);
    values.edge = s.a * ratio;
    values.vRatio = Math.abs(det);
    values.volume = shape.volume;
    values.volumeImage = shape.volume * Math.abs(det);
    values.orientation = Math.sign(det);
    values.isMotion = Math.abs(Math.abs(det) - 1) < 1e-9 ? 1 : 0;
    if (motionFixed(s) === 'all') issues.push(issue('note', 'motionIdentity'));
    const name = shape.names[i]!.replace(/1$/, '_1');
    explain.push(motionFormulaTex(s));
    explain.push(
      `${name}(${P.map((c) => fmt(c)).join(';\\ ')}) \\to ${name}'(${Q.map((c) => fmt(c)).join(';\\ ')})`,
    );
    explain.push(`${name}${name}' = ${fmt(values.dist)}`);
    if (s.kind === 'scale')
      explain.push(
        `a' = |k| \\cdot a = ${fmt(Math.abs(s.k))} \\cdot ${fmt(s.a)} = ${fmt(values.edge)},\\quad \\dfrac{V'}{V} = |k|^3 = ${fmt(values.vRatio)}`,
      );
    return { values, issues, explain };
  },
  asks: ASKS,
  mistake(s, ask, answer) {
    const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;
    if (
      ask === 'vRatio' &&
      s.kind === 'scale' &&
      close(answer, s.k * s.k) &&
      !close(s.k * s.k, Math.abs(s.k) ** 3)
    )
      return 'squareNotCube';
    if (
      (ask === 'x' || ask === 'y' || ask === 'z') &&
      s.kind === 'reflect' &&
      s.mirror.length === 2
    ) {
      // The sign changed in another coordinate: the plane was taken for another one.
      const P = motionShape(s).vertices[Math.min(s.point, motionShape(s).vertices.length - 1)]!;
      const c = AXIS_INDEX[ask];
      const right = applyAffine(motionAffine(s), P)[c]!;
      if (close(answer, -right) && !close(answer, right)) return 'wrongMirrorCoordinate';
    }
    return null;
  },
  assumptions: ['labs.kit.assumptions.motionCoords', 'labs.kit.assumptions.motionCentreO'],
};
