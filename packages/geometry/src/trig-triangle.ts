import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';
import { solveTriangle, TRI_KEYS, type Tri, type TriKey } from './triangle.ts';
import { rad } from './vec.ts';

/**
 * М-09 «Треугольник и тригонометрия» (ADR-0017): a triangle by its elements — sides a = BC,
 * b = CA, c = AB and angles A, B, C — solved exactly by `solveTriangle` (М-16). A right triangle has
 * ∠C = 90°. The lab shows how the triangle is solved (Pythagoras and the ratios in a right
 * triangle, the laws of sines and cosines otherwise), the trigonometric values of every angle,
 * the area, the radii and the heights, and what cannot be: two angles of 180° or more, a side
 * longer than the other two together, sin > 1, a leg longer than the hypotenuse.
 */
const pos = z.number().finite().positive().max(1e6);

export const TRI_STORIES = ['tower', 'ladder', 'ships', 'river'] as const;
export type TriStory = (typeof TRI_STORIES)[number];

export const triStateSchema = z.object({
  /** ∠C = 90°. */
  right: z.boolean(),
  given: z.partialRecord(z.enum(['a', 'b', 'c', 'A', 'B', 'C']), pos).default({}),
  /** Which of two triangles (two sides and an angle not between them). */
  variant: z.number().int().min(0).max(1).default(0),
  circum: z.boolean().default(false),
  incircle: z.boolean().default(false),
  height: z.enum(['none', 'A', 'B', 'C']).default('none'),
  /** An applied setting: the same triangle with the words of the task (tower, ladder…). */
  story: z.enum(TRI_STORIES).nullable().default(null),
});
export type TriState = z.infer<typeof triStateSchema>;

const L: AskSpec = { unit: '1', symbol: '', digits: 3 };
const side = (symbol: string): AskSpec => ({ ...L, symbol });
const angle = (symbol: string): AskSpec => ({ ...L, symbol, unit: 'deg' });

export const TRI_ASKS: Record<string, AskSpec> = {
  a: side('a'),
  b: side('b'),
  c: side('c'),
  A: angle('∠A'),
  B: angle('∠B'),
  C: angle('∠C'),
  sinA: side('sin A'),
  cosA: side('cos A'),
  tgA: side('tg A'),
  sinB: side('sin B'),
  cosB: side('cos B'),
  tgB: side('tg B'),
  sinC: side('sin C'),
  cosC: side('cos C'),
  tgC: side('tg C'),
  area: side('S'),
  perimeter: side('P'),
  R: side('R'),
  r: side('r'),
  hA: side('h_a'),
  hB: side('h_b'),
  hC: side('h_c'),
};

/** Readouts of the solved triangle (everything but the given elements). */
export const TRI_READOUTS = Object.keys(TRI_ASKS);

const fmt = (x: number) => Math.round(x * 1000) / 1000;
const f = (x: number) => String(fmt(x)).replace('.', '{,}');

export interface TriSolved {
  tri: Tri | null;
  variants: Tri[];
  values: Record<string, number>;
  issues: Issue[];
  explain: string[];
  /** Elements the solver chose because the conditions did not fix them. */
  free: TriKey[];
}

function trigValues(t: Tri, out: Record<string, number>) {
  for (const V of ['A', 'B', 'C'] as const) {
    const x = rad(t[V]);
    out[`sin${V}`] = Math.sin(x);
    out[`cos${V}`] = Math.abs(t[V] - 90) < 1e-9 ? 0 : Math.cos(x);
    if (Math.abs(t[V] - 90) > 1e-9) out[`tg${V}`] = Math.tan(x);
  }
}

/** Steps of the solution with the task's numbers (KaTeX). */
function steps(t: Tri, right: boolean, used: TriKey[], two: boolean): string[] {
  const ex: string[] = [];
  const sides = used.filter((k) => k === 'a' || k === 'b' || k === 'c');
  const angles = used.filter((k) => k === 'A' || k === 'B' || k === 'C');
  if (right) {
    ex.push(`c^2 = a^2 + b^2:\\quad ${f(t.c)}^2 = ${f(t.a)}^2 + ${f(t.b)}^2`);
    ex.push(
      `\\sin A = \\dfrac{a}{c} = ${f(Math.sin(rad(t.A)))},\\quad \\cos A = \\dfrac{b}{c} = ${f(Math.cos(rad(t.A)))},\\quad \\operatorname{tg} A = \\dfrac{a}{b} = ${f(Math.tan(rad(t.A)))}`,
    );
    ex.push(`\\angle A + \\angle B = 90^\\circ:\\quad ${f(t.A)}^\\circ + ${f(t.B)}^\\circ`);
  } else if (sides.length === 3) {
    ex.push(
      `\\cos A = \\dfrac{b^2 + c^2 - a^2}{2bc} = \\dfrac{${f(t.b)}^2 + ${f(t.c)}^2 - ${f(t.a)}^2}{2 \\cdot ${f(t.b)} \\cdot ${f(t.c)}} = ${f(Math.cos(rad(t.A)))}`,
    );
  } else if (sides.length === 2) {
    const [p, q] = sides as ('a' | 'b' | 'c')[];
    const inc = (['a', 'b', 'c'] as const).find((x) => x !== p && x !== q)!;
    const Inc = inc.toUpperCase() as 'A' | 'B' | 'C';
    if (used.includes(Inc))
      ex.push(
        `${inc}^2 = ${p}^2 + ${q}^2 - 2${p}${q}\\cos ${Inc} = ${f(t[p!])}^2 + ${f(t[q!])}^2 - 2 \\cdot ${f(t[p!])} \\cdot ${f(t[q!])} \\cdot \\cos ${f(t[Inc])}^\\circ,\\quad ${inc} = ${f(t[inc])}`,
      );
    else {
      const opp = ([p, q] as const).find((s) => used.includes(s!.toUpperCase() as TriKey))!;
      const other = opp === p ? q! : p!;
      const O = opp.toUpperCase() as 'A' | 'B' | 'C';
      const Ot = other.toUpperCase() as 'A' | 'B' | 'C';
      ex.push(
        `\\sin ${Ot} = \\dfrac{${other} \\sin ${O}}{${opp}} = \\dfrac{${f(t[other])} \\cdot \\sin ${f(t[O])}^\\circ}{${f(t[opp])}} = ${f(Math.sin(rad(t[Ot])))}`,
      );
      if (two)
        ex.push(
          `\\angle ${Ot} = ${f(t[Ot])}^\\circ \\text{ или } 180^\\circ - ${f(t[Ot])}^\\circ`,
        );
    }
  } else if (angles.length >= 2 || sides.length === 1) {
    ex.push(`\\angle A + \\angle B + \\angle C = 180^\\circ`);
    ex.push(
      `\\dfrac{a}{\\sin A} = \\dfrac{b}{\\sin B} = \\dfrac{c}{\\sin C} = 2R = ${f(t.a / Math.sin(rad(t.A)))}`,
    );
  }
  const S = 0.5 * t.a * t.b * Math.sin(rad(t.C));
  ex.push(
    `S = \\tfrac12 ab \\sin C = \\tfrac12 \\cdot ${f(t.a)} \\cdot ${f(t.b)} \\cdot \\sin ${f(t.C)}^\\circ = ${f(S)}`,
  );
  return ex;
}

export function solveTri(state: TriState): TriSolved {
  const given = { ...state.given };
  if (state.right) delete given.C;
  const s = solveTriangle(given, {}, state.right ? 'C' : undefined);
  const issues = s.issues.map((i) =>
    i.key === 'geo.underdetermined'
      ? issue('note', 'tri.underdetermined', {
          n: s.free.length,
          keys: s.free.join(', '),
        })
      : i,
  );
  const out: TriSolved = {
    tri: null,
    variants: s.variants,
    values: {},
    issues,
    explain: [],
    free: s.free,
  };
  if (isBlocked(issues) || !s.variants.length) return out;
  const t = s.variants[Math.min(state.variant, s.variants.length - 1)]!;
  out.tri = t;
  const v = out.values;
  for (const k of TRI_KEYS) v[k] = t[k];
  trigValues(t, v);
  const S = 0.5 * t.b * t.c * Math.sin(rad(t.A));
  const p = (t.a + t.b + t.c) / 2;
  v.area = S;
  v.perimeter = 2 * p;
  v.R = t.a / (2 * Math.sin(rad(t.A)));
  v.r = S / p;
  v.hA = (2 * S) / t.a;
  v.hB = (2 * S) / t.b;
  v.hC = (2 * S) / t.c;
  out.explain = steps(t, state.right, s.used, s.variants.length === 2);
  return out;
}

const near = (answer: number, x: number | undefined) =>
  x !== undefined && Number.isFinite(x) && Math.abs(answer - x) <= 0.005 * Math.max(Math.abs(x), 1e-9);

export const triangleLab: KitLab<TriState> = {
  code: 'triangle',
  specId: 'М-09',
  stateSchema: triStateSchema,
  limits: {},
  defaultState: () => ({
    right: false,
    given: { b: 6, c: 8, A: 60 },
    variant: 0,
    circum: false,
    incircle: false,
    height: 'none',
    story: null,
  }),
  fromPreset({ values, options }) {
    const given: TriState['given'] = {};
    for (const k of TRI_KEYS) {
      const x = values[k];
      if (typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 1e6) given[k] = x;
    }
    const story = TRI_STORIES.find((s) => s === options.story) ?? null;
    return {
      ...triangleLab.defaultState(),
      right: options.right === true || options.right === 'C',
      given,
      variant: values.variant === 1 ? 1 : 0,
      story,
    };
  },
  solve(state) {
    const s = solveTri(state);
    return { values: s.values, issues: s.issues, explain: s.explain };
  },
  asks: TRI_ASKS,
  mistake(state, ask, answer) {
    const s = solveTri(state);
    if (isBlocked(s.issues) || !s.tri) return null;
    const v = s.values;
    const right = v[ask];
    if (right === undefined || near(answer, right)) return null;
    const t = s.tri;
    // Two triangles: the answer belongs to the other one.
    const other = s.variants.find((x) => x !== t);
    if (other && (TRI_KEYS as string[]).includes(ask) && near(answer, other[ask as TriKey]))
      return 'triOtherTriangle';
    for (const V of ['A', 'B', 'C'] as const) {
      if (ask === `sin${V}` && near(answer, v[`cos${V}`])) return 'triSinCos';
      if (ask === `cos${V}` && near(answer, v[`sin${V}`])) return 'triSinCos';
      if (ask === `tg${V}` && near(answer, 1 / v[`tg${V}`]!)) return 'triTgInverted';
    }
    const isAngle = ask === 'A' || ask === 'B' || ask === 'C';
    if (isAngle && state.right && near(answer, 90 - right)) return 'triOtherAcute';
    if (isAngle && near(answer, 180 - right)) return 'triObtuse';
    if (isAngle && near(answer, (right * Math.PI) / 180)) return 'radiansNotDegrees';
    if (ask === 'area' && near(answer, 2 * right)) return 'areaNoHalf';
    if (ask === 'R' && near(answer, 2 * right)) return 'triDiameter';
    const isSide = ask === 'a' || ask === 'b' || ask === 'c';
    if (isSide && state.right) {
      // A ratio taken the wrong way: a given side times or divided by sin, cos, tg of A or B.
      for (const g of ['a', 'b', 'c'] as const) {
        if (g === ask || state.given[g] === undefined) continue;
        for (const V of ['A', 'B'] as const) {
          const x = rad(t[V]);
          for (const k of [Math.sin(x), Math.cos(x), Math.tan(x)])
            if (near(answer, t[g] * k) || near(answer, t[g] / k)) return 'triWrongRatio';
        }
      }
    }
    if (isSide && !state.right) {
      const [p, q] = (['a', 'b', 'c'] as const).filter((x) => x !== ask);
      const g = rad(t[ask.toUpperCase() as 'A' | 'B' | 'C']);
      const x = t[p!];
      const y = t[q!];
      if (near(answer, Math.sqrt(x * x + y * y + 2 * x * y * Math.cos(g)))) return 'triCosineSign';
      if (near(answer, x * x + y * y - 2 * x * y * Math.cos(g))) return 'triCosineNoRoot';
      if (near(answer, Math.sqrt(x * x + y * y))) return 'triCosineForgotten';
    }
    return null;
  },
  assumptions: ['labs.kit.assumptions.geoExact', 'labs.kit.assumptions.triNames'],
};
