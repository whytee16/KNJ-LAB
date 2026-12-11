import { isBlocked, overLimits, type AskSpec, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';
import {
  figure2dSchema,
  planeSchema,
  PLANE_LIMIT,
  solvePlane,
  type Figure2D,
  type PlaneState,
} from './plane.ts';
import {
  baseSchema,
  solidSchema,
  solveSpace,
  spaceSchema,
  SPACE_LIMIT,
  type BaseSpec,
  type SolidSpec,
  type SpaceState,
} from './solid.ts';

/** М-16 «Геометрический конструктор»: one engine for plane and space geometry (ADR-0017). */
export const geometryStateSchema = z.object({
  space: z.enum(['2d', '3d']),
  grid: z.boolean().default(true),
  axes: z.boolean().default(false),
  plane: planeSchema,
  solid: spaceSchema,
});
export type GeometryState = z.infer<typeof geometryStateSchema>;

const L: AskSpec = { unit: '1', symbol: '', digits: 3 };
const ask = (symbol: string, unit: AskSpec['unit'] = '1'): AskSpec => ({ ...L, symbol, unit });

/** Quantities a task can ask; the units are the task's own (the model is unit-free). */
export const GEOMETRY_ASKS: Record<string, AskSpec> = {
  a: ask('a'),
  b: ask('b'),
  c: ask('c'),
  A: ask('∠A', 'deg'),
  B: ask('∠B', 'deg'),
  C: ask('∠C', 'deg'),
  angle: ask('α', 'deg'),
  area: ask('S'),
  perimeter: ask('P'),
  R: ask('R'),
  r: ask('r'),
  hA: ask('h_a'),
  hB: ask('h_b'),
  hC: ask('h_c'),
  mA: ask('m_a'),
  mB: ask('m_b'),
  mC: ask('m_c'),
  lA: ask('l_a'),
  lB: ask('l_b'),
  lC: ask('l_c'),
  h: ask('h'),
  d1: ask('d₁'),
  d2: ask('d₂'),
  midline: ask('m'),
  length: ask('C'),
  volume: ask('V'),
  surface: ask('S_полн'),
  lateral: ask('S_бок'),
  baseArea: ask('S_осн'),
  height: ask('H'),
  edge: ask('l'),
  apothem: ask('h_a'),
  diagonal: ask('d'),
  slant: ask('l'),
  axial: ask('S_сеч'),
  sphereR: ask('R_ш'),
  inR: ask('r_ш'),
  angleEdgeBase: ask('φ', 'deg'),
  angleFaceBase: ask('ψ', 'deg'),
  dihedral: ask('φ', 'deg'),
  sectionArea: ask('S_сеч'),
};

const FIG2D = [
  'triangle',
  'parallelogram',
  'rectangle',
  'square',
  'rhombus',
  'trapezoid',
  'regular',
  'circle',
];

function fig2d(v: Preset['values'], o: Preset['options']): Figure2D | null {
  const kind = String(o.figure ?? 'triangle');
  const pick = (keys: string[]) =>
    Object.fromEntries(keys.filter((k) => v[k] !== undefined).map((k) => [k, v[k]]));
  const raw: Record<string, unknown> =
    kind === 'triangle'
      ? {
          kind,
          given: pick(['a', 'b', 'c', 'A', 'B', 'C']),
          ...(o.right ? { right: String(o.right) } : {}),
        }
      : { kind, ...pick(['a', 'b', 'c', 'd', 'h', 'angle', 'd1', 'd2', 'n', 'R']) };
  const parsed = figure2dSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function base3d(v: Preset['values'], o: Preset['options']): BaseSpec | null {
  const type = String(o.base ?? 'regular');
  const raw =
    type === 'triangle'
      ? {
          type,
          given: Object.fromEntries(
            ['a', 'b', 'c', 'A', 'B', 'C'].filter((k) => v[k] !== undefined).map((k) => [k, v[k]]),
          ),
          ...(o.right ? { right: String(o.right) } : {}),
        }
      : { type, n: v.n ?? 4, a: v.a, b: v.b, angle: v.angle };
  const parsed = baseSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function solid3d(v: Preset['values'], o: Preset['options']): SolidSpec | null {
  const kind = String(o.figure ?? 'cube');
  const base = kind === 'prism' || kind === 'pyramid' ? base3d(v, o) : undefined;
  const raw: Record<string, unknown> = {
    kind,
    ...v,
    ...(base ? { base } : {}),
    ...(o.apex ? { apex: String(o.apex) } : {}),
    ...(v.shiftX !== undefined || v.shiftY !== undefined
      ? { shift: [v.shiftX ?? 0, v.shiftY ?? 0] }
      : {}),
  };
  const parsed = solidSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const NAME = /^[A-Z][0-9]?$/;

export const geometryLab: KitLab<GeometryState> = {
  code: 'geometry',
  specId: 'М-16',
  stateSchema: geometryStateSchema,
  limits: { plane: PLANE_LIMIT, space: SPACE_LIMIT },
  defaultState: () => ({
    space: '2d',
    grid: true,
    axes: false,
    plane: {
      figure: { kind: 'triangle', given: { a: 5, b: 4, c: 3 } },
      free: {},
      variant: 0,
      points: [],
      objects: [],
    },
    solid: {
      solid: { kind: 'pyramid', base: { type: 'regular', n: 4, a: 4 }, h: 3, apex: 'center' },
      objects: [],
    },
  }),
  fromPreset({ values, options }) {
    const space =
      options.space === '3d' || !FIG2D.includes(String(options.figure ?? 'triangle')) ? '3d' : '2d';
    const state = geometryLab.defaultState();
    state.space = space;
    if (space === '2d') {
      state.plane.figure = fig2d(values, options);
      state.solid.solid = null;
    } else {
      state.solid.solid = solid3d(values, options);
      state.plane.figure = null;
      // A section named in the task: «A1,B,D».
      const sec = String(options.section ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter((x) => NAME.test(x));
      if (sec.length === 3)
        state.solid.objects.push({ id: 's1', t: 'section', p: sec as [string, string, string] });
    }
    return state;
  },
  solve(state) {
    const limits = overLimits(
      state.space === '2d'
        ? { plane: state.plane.objects.length }
        : { space: state.solid.objects.length },
      geometryLab.limits,
    );
    if (state.space === '2d') {
      const s = solvePlane(state.plane as PlaneState);
      return { values: s.values, issues: [...limits, ...s.issues], explain: s.explain };
    }
    const s = solveSpace(state.solid as SpaceState);
    return { values: s.values, issues: [...limits, ...s.issues], explain: s.explain };
  },
  asks: GEOMETRY_ASKS,
  mistake(state, ask, answer) {
    const sol = geometryLab.solve(state);
    if (isBlocked(sol.issues)) return null;
    const right = sol.values[ask];
    if (right === undefined) return null;
    const near = (x: number) => Math.abs(answer - x) <= 0.005 * Math.max(Math.abs(x), 1e-9);
    const kind = state.space === '2d' ? state.plane.figure?.kind : state.solid.solid?.kind;
    if (ask === 'volume' && (kind === 'pyramid' || kind === 'cone') && near(3 * right))
      return 'volumeNoThird';
    if (ask === 'area' && kind === 'triangle' && near(2 * right)) return 'areaNoHalf';
    if (
      ask === 'area' &&
      kind === 'circle' &&
      sol.values.length !== undefined &&
      near(sol.values.length)
    )
      return 'lengthInsteadOfArea';
    if (ask === 'surface' && sol.values.lateral !== undefined && near(sol.values.lateral))
      return 'lateralInsteadOfSurface';
    if (geometryLab.asks[ask]?.unit === 'deg' && near((right * Math.PI) / 180))
      return 'radiansNotDegrees';
    return null;
  },
  assumptions: ['labs.kit.assumptions.geoExact', 'labs.kit.assumptions.geoEuclid'],
};
