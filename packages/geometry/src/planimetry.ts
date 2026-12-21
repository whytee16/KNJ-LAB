import { isBlocked, type AskSpec, type KitLab, type Preset } from '@knj/lab-kit';
import { geometryLab, GEOMETRY_ASKS, type GeometryState } from './lab.ts';
import { solvePlane, type Object2D, type PlaneState } from './plane.ts';

/**
 * М-08 «Планиметрия и построения»: ready-made scenes of the constructor М-16 (ADR-0017). Each
 * scene is a plane document with free points: the student drags a vertex and every construction
 * (compass arcs, midpoints, centres, circles) is rebuilt, so the property stays visible. The
 * engine is the same `solvePlane`; this file only builds scenes and names the measures a task asks.
 */
export const PLANI_SCENES = [
  'midpoint',
  'bisector',
  'perpendicular',
  'sss',
  'centers',
  'circles',
  'parallelogram',
  'trapezoid',
  'midline',
  'inscribed',
  'thales',
] as const;
export type PlaniScene = (typeof PLANI_SCENES)[number];

type V = Preset['values'];
const r3 = (x: number) => (Math.abs(x) < 1e-12 ? 0 : x);
const pt = (name: string, x: number, y: number) => ({ name, x: r3(x), y: r3(y) });
const rad = (d: number) => (d * Math.PI) / 180;
const num = (v: V, k: string, def: number, min = 1e-6, max = 1e6) => {
  const x = v[k];
  return typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : def;
};
const seg = (id: string, a: string, b: string): Object2D => ({ id, t: 'seg', p: [a, b] });
const len = (id: string, a: string, b: string): Object2D => ({
  id,
  t: 'measure',
  kind: 'length',
  p: [a, b],
});
const ang = (id: string, a: string, v: string, b: string): Object2D => ({
  id,
  t: 'measure',
  kind: 'angle',
  p: [a, v, b],
});
const inter = (name: string, a: string, b: string, k: 0 | 1 = 0): Object2D => ({
  id: `x${name}`,
  t: 'inter',
  name,
  a,
  b,
  k,
});

/** Third vertex of a triangle AB = c on the x-axis with BC = a, CA = b (law of cosines). */
function third(a: number, b: number, c: number): [number, number] | null {
  const x = (b * b + c * c - a * a) / (2 * c);
  const y2 = b * b - x * x;
  return y2 > 1e-12 ? [x, Math.sqrt(y2)] : null;
}

function plane(points: PlaneState['points'], objects: Object2D[]): PlaneState {
  return { figure: null, free: {}, variant: 0, points, objects };
}

/** A scene with the task's numbers (sides, angles); out-of-range numbers fall back to defaults. */
export function planiScene(kind: PlaniScene, v: V = {}): PlaneState {
  switch (kind) {
    case 'midpoint': {
      const d = num(v, 'd', 6);
      return plane(
        [pt('A', 0, 0), pt('B', d, 0)],
        [
          seg('ab', 'A', 'B'),
          { id: 'ca', t: 'circle', kind: 'through', p: ['A', 'B'] },
          { id: 'cb', t: 'circle', kind: 'through', p: ['B', 'A'] },
          inter('P', 'ca', 'cb', 0),
          inter('Q', 'ca', 'cb', 1),
          { id: 'pq', t: 'line', p: ['P', 'Q'] },
          inter('M', 'pq', 'ab'),
          len('am', 'A', 'M'),
          len('mb', 'M', 'B'),
          ang('pmb', 'P', 'M', 'B'),
        ],
      );
    }
    case 'bisector': {
      const a = num(v, 'angle', 70, 1, 179);
      const r = num(v, 'r', 3);
      const L = Math.max(6, 2 * r);
      return plane(
        [pt('O', 0, 0), pt('A', L, 0), pt('B', L * Math.cos(rad(a)), L * Math.sin(rad(a)))],
        [
          { id: 'oa', t: 'ray', p: ['O', 'A'] },
          { id: 'ob', t: 'ray', p: ['O', 'B'] },
          { id: 'co', t: 'circle', kind: 'radius', p: ['O'], r },
          inter('E', 'co', 'oa'),
          inter('F', 'co', 'ob'),
          { id: 'ce', t: 'circle', kind: 'through', p: ['E', 'F'] },
          { id: 'cf', t: 'circle', kind: 'through', p: ['F', 'E'] },
          inter('K', 'ce', 'cf', 1),
          { id: 'ok', t: 'ray', p: ['O', 'K'] },
          ang('aok', 'A', 'O', 'K'),
          ang('kob', 'K', 'O', 'B'),
          ang('aob', 'A', 'O', 'B'),
        ],
      );
    }
    case 'perpendicular': {
      const h = num(v, 'h', 3);
      const r = num(v, 'r', Math.max(5, h * 1.5));
      const W = Math.max(10, 3 * r);
      return plane(
        [pt('A', 0, 0), pt('B', W, 0), pt('C', W * 0.4, h)],
        [
          { id: 'ab', t: 'line', p: ['A', 'B'] },
          { id: 'cc', t: 'circle', kind: 'radius', p: ['C'], r },
          inter('E', 'ab', 'cc', 0),
          inter('F', 'ab', 'cc', 1),
          { id: 'ce', t: 'circle', kind: 'through', p: ['E', 'F'] },
          { id: 'cf', t: 'circle', kind: 'through', p: ['F', 'E'] },
          inter('K', 'ce', 'cf', 1),
          { id: 'ck', t: 'seg', p: ['C', 'K'] },
          inter('H', 'ck', 'ab'),
          ang('chb', 'C', 'H', 'B'),
          len('ch', 'C', 'H'),
        ],
      );
    }
    case 'sss': {
      const a = num(v, 'a', 5);
      const b = num(v, 'b', 4);
      const c = num(v, 'c', 6);
      return plane(
        [pt('A', 0, 0), pt('B', c, 0)],
        [
          seg('ab', 'A', 'B'),
          { id: 'ca', t: 'circle', kind: 'radius', p: ['A'], r: b },
          { id: 'cb', t: 'circle', kind: 'radius', p: ['B'], r: a },
          inter('C', 'ca', 'cb', 0),
          seg('ac', 'A', 'C'),
          seg('bc', 'B', 'C'),
          ang('angA', 'B', 'A', 'C'),
          ang('angB', 'A', 'B', 'C'),
          ang('angC', 'A', 'C', 'B'),
          { id: 'sArea', t: 'measure', kind: 'area', p: ['A', 'B', 'C'] },
        ],
      );
    }
    case 'centers':
      return plane(
        [pt('A', 0, 0), pt('B', 8, 0), pt('C', 2.5, 5.5)],
        [
          { id: 'abc', t: 'poly', p: ['A', 'B', 'C'] },
          { id: 'mid1', t: 'mid', name: 'M', p: ['B', 'C'] },
          { id: 'mid2', t: 'mid', name: 'N', p: ['A', 'C'] },
          seg('am', 'A', 'M'),
          seg('bn', 'B', 'N'),
          { id: 'cg', t: 'center', kind: 'centroid', name: 'G', p: ['A', 'B', 'C'] },
          { id: 'co', t: 'center', kind: 'circum', name: 'O', p: ['A', 'B', 'C'] },
          { id: 'ch', t: 'center', kind: 'ortho', name: 'H', p: ['A', 'B', 'C'] },
          { id: 'euler', t: 'line', p: ['O', 'H'] },
          len('ag', 'A', 'G'),
          len('gm', 'G', 'M'),
          len('og', 'O', 'G'),
          len('gh', 'G', 'H'),
        ],
      );
    case 'circles': {
      const a = num(v, 'a', 0);
      const b = num(v, 'b', 0);
      const c = num(v, 'c', 0);
      const C = a && b && c ? third(a, b, c) : null;
      const [cx, cy] = C ?? [2, 5];
      const cc = C ? c : 7;
      return plane(
        [pt('A', 0, 0), pt('B', cc, 0), pt('C', cx, cy)],
        [
          { id: 'abc', t: 'poly', p: ['A', 'B', 'C'] },
          { id: 'co', t: 'center', kind: 'circum', name: 'O', p: ['A', 'B', 'C'] },
          { id: 'ci', t: 'center', kind: 'in', name: 'I', p: ['A', 'B', 'C'] },
          { id: 'R', t: 'circle', kind: 'circum', p: ['A', 'B', 'C'] },
          { id: 'r', t: 'circle', kind: 'in', p: ['A', 'B', 'C'] },
          len('oa', 'O', 'A'),
          len('ob', 'O', 'B'),
          len('oc', 'O', 'C'),
        ],
      );
    }
    case 'parallelogram': {
      const a = num(v, 'a', 6);
      const b = num(v, 'b', 4);
      const g = num(v, 'angle', 60, 1, 179);
      return plane(
        [pt('A', 0, 0), pt('D', a, 0), pt('B', b * Math.cos(rad(g)), b * Math.sin(rad(g)))],
        [
          seg('ad', 'A', 'D'),
          seg('ab', 'A', 'B'),
          { id: 'pb', t: 'par', from: 'B', p: ['A', 'D'] },
          { id: 'pd', t: 'par', from: 'D', p: ['A', 'B'] },
          inter('C', 'pb', 'pd'),
          seg('bc', 'B', 'C'),
          seg('cd', 'C', 'D'),
          seg('ac', 'A', 'C'),
          seg('bd', 'B', 'D'),
          inter('O', 'ac', 'bd'),
          len('ao', 'A', 'O'),
          len('oc', 'O', 'C'),
          len('bo', 'B', 'O'),
          len('od', 'O', 'D'),
          ang('angA', 'D', 'A', 'B'),
          ang('angC', 'B', 'C', 'D'),
        ],
      );
    }
    case 'trapezoid': {
      const a = num(v, 'a', 10);
      const b = num(v, 'b', 4);
      const h = num(v, 'h', 4);
      const c = v.c !== undefined ? num(v, 'c', 5) : undefined;
      const d = v.d !== undefined ? num(v, 'd', 5) : undefined;
      return {
        figure: {
          kind: 'trapezoid',
          a,
          b,
          ...(c !== undefined && d !== undefined ? { c, d } : c !== undefined ? { c } : { h }),
        },
        free: {},
        variant: 0,
        points: [],
        objects: [
          { id: 'mm', t: 'mid', name: 'M', p: ['A', 'B'] },
          { id: 'mn', t: 'mid', name: 'N', p: ['C', 'D'] },
          seg('mnSeg', 'M', 'N'),
          len('mnLen', 'M', 'N'),
        ],
      };
    }
    case 'midline': {
      const a = num(v, 'a', 6);
      const b = num(v, 'b', 5);
      const c = num(v, 'c', 7);
      const C = third(a, b, c) ?? third(6, 5, 7)!;
      const cc = third(a, b, c) ? c : 7;
      return plane(
        [pt('A', 0, 0), pt('B', cc, 0), pt('C', C[0], C[1])],
        [
          { id: 'abc', t: 'poly', p: ['A', 'B', 'C'] },
          { id: 'mm', t: 'mid', name: 'M', p: ['A', 'B'] },
          { id: 'mn', t: 'mid', name: 'N', p: ['A', 'C'] },
          seg('mnSeg', 'M', 'N'),
          len('mnLen', 'M', 'N'),
          len('bc', 'B', 'C'),
          ang('amn', 'A', 'M', 'N'),
          ang('abc2', 'A', 'B', 'C'),
        ],
      );
    }
    case 'inscribed': {
      const R = num(v, 'R', 4);
      const cen =
        v.cen !== undefined
          ? num(v, 'cen', 100, 1, 179.9)
          : v.ins !== undefined
            ? 2 * num(v, 'ins', 50, 0.5, 89.95)
            : 100;
      const shift = typeof v.shift === 'number' && Number.isFinite(v.shift) ? v.shift : 0;
      const o = R + 1;
      const on = (d: number) => [o + R * Math.cos(rad(d)), o + R * Math.sin(rad(d))] as const;
      return plane(
        [
          pt('O', o, o),
          pt('B', ...on(270 - cen / 2)),
          pt('C', ...on(270 + cen / 2)),
          pt('A', ...on(90 + shift)),
        ],
        [
          { id: 'circ', t: 'circle', kind: 'through', p: ['O', 'B'] },
          seg('ab', 'A', 'B'),
          seg('ac', 'A', 'C'),
          seg('ob', 'O', 'B'),
          seg('oc', 'O', 'C'),
          ang('ins', 'B', 'A', 'C'),
          ang('cen', 'B', 'O', 'C'),
        ],
      );
    }
    case 'thales': {
      const g = num(v, 'angle', 40, 5, 150);
      const p = num(v, 'p', 3);
      const q = num(v, 'q', 4);
      const s = num(v, 's', 2.5);
      return plane(
        [
          pt('O', 0, 0),
          pt('A', p, 0),
          pt('A2', p + q, 0),
          pt('B', s * Math.cos(rad(g)), s * Math.sin(rad(g))),
        ],
        [
          { id: 'ra', t: 'ray', p: ['O', 'A2'] },
          { id: 'rb', t: 'ray', p: ['O', 'B'] },
          seg('ab', 'A', 'B'),
          { id: 'pa', t: 'par', from: 'A2', p: ['A', 'B'] },
          inter('B2', 'pa', 'rb'),
          seg('a2b2', 'A2', 'B2'),
          len('oa1', 'O', 'A'),
          len('a1a2', 'A', 'A2'),
          len('ob1', 'O', 'B'),
          len('b1b2', 'B', 'B2'),
        ],
      );
    }
  }
}

const L: AskSpec = { unit: '1', symbol: '', digits: 3 };
const lenAsk = (symbol: string): AskSpec => ({ ...L, symbol });
const angAsk = (symbol: string): AskSpec => ({ ...L, symbol, unit: 'deg' });

/** Measures of the scenes a task can ask (ids of `measure` objects and circles). */
export const PLANI_ASKS: Record<string, AskSpec> = {
  am: lenAsk('AM'),
  mb: lenAsk('MB'),
  aok: angAsk('∠AOK'),
  kob: angAsk('∠KOB'),
  ch: lenAsk('CH'),
  chb: angAsk('∠CHB'),
  angA: angAsk('∠A'),
  angB: angAsk('∠B'),
  angC: angAsk('∠C'),
  sArea: lenAsk('S'),
  ag: lenAsk('AG'),
  gm: lenAsk('GM'),
  og: lenAsk('OG'),
  gh: lenAsk('GH'),
  ao: lenAsk('AO'),
  oc: lenAsk('OC'),
  bo: lenAsk('BO'),
  od: lenAsk('OD'),
  mnLen: lenAsk('MN'),
  bc: lenAsk('BC'),
  ins: angAsk('∠BAC'),
  cen: angAsk('∠BOC'),
  oa1: lenAsk('OA'),
  a1a2: lenAsk('AA₂'),
  ob1: lenAsk('OB'),
  b1b2: lenAsk('BB₂'),
};

const ASKS = { ...GEOMETRY_ASKS, ...PLANI_ASKS };

const shape = (s: PlaneState) =>
  [
    s.figure?.kind ?? '-',
    ...s.objects.map((o) => `${o.id}:${o.t}:${'kind' in o ? o.kind : ''}`),
  ].join();
const SHAPES = new Map(PLANI_SCENES.map((k) => [shape(planiScene(k)), k]));

/** Which ready-made scene the state is (its constructions, whatever the numbers or drags). */
export function planiSceneOf(state: GeometryState): PlaniScene | null {
  return SHAPES.get(shape(state.plane as PlaneState)) ?? null;
}

export const planimetry: KitLab<GeometryState> = {
  code: 'planimetry',
  specId: 'М-08',
  stateSchema: geometryLab.stateSchema,
  limits: geometryLab.limits,
  defaultState() {
    const s = geometryLab.defaultState();
    s.plane = planiScene('centers');
    return s;
  },
  fromPreset(preset) {
    const scene = String(preset.options.scene ?? '');
    if ((PLANI_SCENES as readonly string[]).includes(scene)) {
      const s = geometryLab.defaultState();
      s.plane = planiScene(scene as PlaniScene, preset.values);
      return s;
    }
    const s = geometryLab.fromPreset(preset);
    // The lab is plane only: a solid falls back to the default scene.
    return s.space === '2d' ? s : planimetry.defaultState();
  },
  solve(state) {
    const s = geometryLab.solve({ ...state, space: '2d' });
    const m = solvePlane(state.plane as PlaneState).measures;
    const values = { ...s.values };
    for (const [id, x] of Object.entries(m)) if (ASKS[id] && !(id in values)) values[id] = x;
    return { ...s, values };
  },
  asks: ASKS,
  mistake(state, ask, answer) {
    const base = geometryLab.mistake?.({ ...state, space: '2d' }, ask, answer);
    if (base) return base;
    const sol = planimetry.solve(state);
    if (isBlocked(sol.issues)) return null;
    const right = sol.values[ask];
    if (right === undefined) return null;
    const v = sol.values;
    const near = (x: number | undefined) =>
      x !== undefined && Math.abs(answer - x) <= 0.005 * Math.max(Math.abs(x), 1e-9);
    if (near(right)) return null;
    if (ask === 'ins' && near(v.cen)) return 'inscribedAsCentral';
    if (ask === 'cen' && near(v.ins)) return 'centralAsInscribed';
    if (ask === 'ins' && near(180 - right)) return 'inscribedOtherArc';
    if (ask === 'mnLen' && near(2 * right)) return 'midlineHalf';
    if ((ask === 'ag' && near(v.gm)) || (ask === 'gm' && near(v.ag))) return 'centroidRatio';
    if (ASKS[ask]?.unit === 'deg' && near((right * Math.PI) / 180)) return 'radiansNotDegrees';
    return null;
  },
  assumptions: [...geometryLab.assumptions, 'labs.kit.assumptions.planiLive'],
};
