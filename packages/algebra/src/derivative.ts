import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';
import { derivative, nodeTex, simplify } from './derive.ts';
import {
  compileNode,
  finiteFn,
  FormulaError,
  parseAst,
  type Node,
  type RealFn,
} from './formula.ts';
import {
  extremaOf,
  levelOf,
  monotonyOf,
  rangeOf,
  zerosOf,
  type Extremum,
  type Monotone,
} from './graphs.ts';

/**
 * М-06 «Производная и касательная» (lab specification, ADR-0017, ADR-0019).
 *
 * The student's own formula f(x) is differentiated symbolically (school rules, derive.ts) and the
 * result is checked numerically. At the point x₀: the value, f′(x₀) as the slope of the tangent,
 * the secant through x₀ and x₀ + Δx (it turns into the tangent as Δx → 0), the tangent line, its
 * angle. On the segment: stationary points, extrema, intervals of increase and decrease, the
 * greatest and least values, points where f′(x) = k. Motion mode reads x(t), v = x′, a = x″.
 * Where there is no derivative (a corner of |x|, a vertical tangent, a point outside the domain)
 * the lab says so instead of giving a number.
 */
export const DERIV_LIMIT = 1000;

const num = (min: number, max: number, def: number) => z.number().min(min).max(max).default(def);

export const derivStateSchema = z.object({
  expr: z.string().max(120).default('x^3 - 3x'),
  x0: num(-DERIV_LIMIT, DERIV_LIMIT, 2),
  /** Secant step Δx (may be negative, not zero). */
  dx: num(-100, 100, 1),
  from: num(-DERIV_LIMIT, DERIV_LIMIT, -3),
  to: num(-DERIV_LIMIT, DERIV_LIMIT, 3),
  /** The slope k for f′(x) = k (tangent parallel to y = kx + b). */
  slope: num(-DERIV_LIMIT, DERIV_LIMIT, 0),
  /** Motion: x(t), v = x′(t), a = x″(t). */
  motion: z.boolean().default(false),
  /** Draw the graph of f′ next to f. */
  showDeriv: z.boolean().default(true),
  hideFormula: z.boolean().default(false),
});
export type DerivState = z.infer<typeof derivStateSchema>;

const clean = (x: number) => {
  const r = Math.round(x * 1e9) / 1e9;
  return Object.is(r, -0) ? 0 : r;
};
const ok = (v: number) => Number.isFinite(v);
const fmt = (x: number) => {
  const r = Number(x.toFixed(3));
  return String(Object.is(r, -0) ? 0 : r).replace('.', '{,}');
};

/** What happens at x₀. */
export type PointKind = 'smooth' | 'kink' | 'vertical' | 'outside';

export interface DerivAnalysis {
  ast: Node;
  f: RealFn;
  /** f′ and f″ (symbolic, compiled; NaN where undefined). */
  d1: RealFn;
  d2: RealFn;
  d1Node: Node;
  d2Node: Node;
  fTex: string;
  d1Tex: string;
  d2Tex: string;
  point: PointKind;
  /** One-sided slopes at a corner. */
  left?: number;
  right?: number;
  y?: number;
  d?: number;
  dd?: number;
  /** Secant slope through x₀ and x₀ + Δx. */
  sec?: number;
  extrema: Extremum[];
  stationary: number[];
  monotony: Monotone[];
}

/** One-sided difference quotients at x. */
function sides(f: RealFn, x: number) {
  const y = f(x);
  const h = 1e-6 * Math.max(1, Math.abs(x));
  return { left: (y - f(x - h)) / h, right: (f(x + h) - y) / h };
}

/** Parses and differentiates; throws FormulaError on a bad formula. */
export function analyze(s: DerivState): DerivAnalysis {
  const ast = parseAst(s.expr);
  const d1Node = derivative(ast);
  const d2Node = derivative(d1Node);
  const f = finiteFn(compileNode(ast));
  const d1Raw = finiteFn(compileNode(d1Node));
  const d2 = finiteFn(compileNode(d2Node));
  // f′ only where f itself is defined (√x at −1: the formula of f′ may still compute).
  const d1: RealFn = (x) => (ok(f(x)) ? d1Raw(x) : NaN);
  const out: DerivAnalysis = {
    ast,
    f,
    d1,
    d2: (x) => (ok(f(x)) ? d2(x) : NaN),
    d1Node,
    d2Node,
    fTex: nodeTex(simplify(ast)),
    d1Tex: nodeTex(d1Node),
    d2Tex: nodeTex(d2Node),
    point: 'smooth',
    extrema: [],
    stationary: [],
    monotony: [],
  };
  const x0 = s.x0;
  const y = f(x0);
  if (!ok(y)) out.point = 'outside';
  else {
    out.y = clean(y);
    const d = d1(x0);
    const { left, right } = sides(f, x0);
    const big = 1e4;
    if (ok(d)) out.d = clean(d);
    else if (ok(left) && ok(right) && Math.abs(left) < big && Math.abs(right) < big) {
      if (Math.abs(left - right) > 1e-3 * Math.max(1, Math.abs(left), Math.abs(right))) {
        out.point = 'kink';
        out.left = clean(Number(left.toPrecision(6)));
        out.right = clean(Number(right.toPrecision(6)));
      } else out.d = clean(Number(((left + right) / 2).toPrecision(6)));
    } else out.point = 'vertical';
    if (out.d !== undefined) {
      // f″ symbolically; where its formula is 0/0 (x·|x| at 0) — a central difference of f′.
      const h = 1e-5 * Math.max(1, Math.abs(x0));
      const d2v = ok(d2(x0)) ? d2(x0) : (d1(x0 + h) - d1(x0 - h)) / (2 * h);
      if (ok(d2v)) out.dd = clean(Number(d2v.toPrecision(ok(d2(x0)) ? 12 : 6)));
    }
    const y2 = f(x0 + s.dx);
    if (s.dx !== 0 && ok(y2)) out.sec = clean((y2 - y) / s.dx);
  }
  if (s.from < s.to) {
    out.extrema = extremaOf(f, s.from, s.to);
    out.stationary = zerosOf(d1, s.from, s.to).filter((x) => x > s.from + 1e-9 && x < s.to - 1e-9);
    out.monotony = monotonyOf(f, s.from, s.to);
  }
  return out;
}

// ---------- the lab

const ask = (symbol: string, digits = 3): AskSpec => ({ symbol, unit: '1', digits });

export const DERIV_ASKS: Record<string, AskSpec> = {
  y: ask('f(x₀)'),
  d: ask('f′(x₀)'),
  d2: ask('f″(x₀)'),
  v: ask('v'),
  a: ask('a'),
  sec: ask('k_сек'),
  tb: ask('b'),
  tx0: ask('x'),
  angle: ask('α', 1),
  nStat: ask('n', 0),
  st1: ask('x'),
  stN: ask('xₙ'),
  xMax: ask('x_max'),
  xMin: ask('x_min'),
  fMax: ask('f_max'),
  fMin: ask('f_min'),
  nExt: ask('n', 0),
  segMax: ask('max'),
  segMin: ask('min'),
  incLen: ask('ℓ'),
  decLen: ask('ℓ'),
  nk: ask('n', 0),
  xk1: ask('x'),
};

/** Ask groups: what a task hides from the picture so the student finds it. */
export const DERIV_ASK_GROUPS: Record<string, readonly string[]> = {
  point: ['y', 'd', 'd2', 'v', 'a', 'sec', 'tb', 'tx0', 'angle'],
  analysis: ['nStat', 'st1', 'stN', 'xMax', 'xMin', 'fMax', 'fMin', 'nExt', 'incLen', 'decLen'],
  segment: ['segMax', 'segMin'],
  slope: ['nk', 'xk1'],
};

function formulaProblem(expr: string): string | null {
  try {
    derivative(parseAst(expr));
    return null;
  } catch (e) {
    return e instanceof FormulaError ? e.message : 'unknown';
  }
}

export function solveDeriv(s: DerivState) {
  const values: Record<string, number> = {};
  const issues: Issue[] = [];
  const explain: string[] = [];
  const problem = formulaProblem(s.expr);
  if (problem) issues.push(issue('impossible', 'derivFormula', { expr: s.expr }));
  if (s.from >= s.to) issues.push(issue('impossible', 'derivSegment', { from: s.from, to: s.to }));
  if (isBlocked(issues)) return { values, issues, explain };

  const A = analyze(s);
  const { f, d1 } = A;
  const x0 = s.x0;
  explain.push(`f(x) = ${A.fTex}`);
  explain.push(`f'(x) = ${A.d1Tex}`);

  // At the point.
  if (A.point === 'outside') issues.push(issue('note', 'derivOutside', { x: x0 }));
  if (A.y !== undefined) {
    values.y = A.y;
    explain.push(`f(${fmt(x0)}) = ${fmt(A.y)}`);
  }
  if (A.point === 'kink')
    issues.push(issue('note', 'derivKink', { x: x0, left: A.left!, right: A.right! }));
  if (A.point === 'vertical') issues.push(issue('note', 'derivVertical', { x: x0 }));
  if (A.d !== undefined && A.y !== undefined) {
    const d = A.d;
    values.d = d;
    values.v = d;
    const b = clean(A.y - d * x0);
    values.tb = b;
    values.angle = clean(Number(((Math.atan(d) * 180) / Math.PI).toFixed(6)));
    if (d !== 0) values.tx0 = clean(x0 - A.y / d);
    explain.push(`f'(${fmt(x0)}) = ${fmt(d)}`);
    explain.push(
      `y = f(x_0) + f'(x_0)(x - x_0):\\ y = ${fmt(d)}x ${b < 0 ? '-' : '+'} ${fmt(Math.abs(b))}`,
    );
    explain.push(
      `\\operatorname{tg}\\alpha = f'(x_0) = ${fmt(d)},\\ \\alpha = ${fmt(values.angle)}^\\circ`,
    );
  }
  if (A.dd !== undefined) {
    values.d2 = A.dd;
    values.a = A.dd;
    explain.push(`f''(x) = ${A.d2Tex},\\quad f''(${fmt(x0)}) = ${fmt(A.dd)}`);
  }
  if (A.sec !== undefined) {
    values.sec = A.sec;
    explain.push(
      `k_{\\text{сек}} = \\frac{f(x_0 + \\Delta x) - f(x_0)}{\\Delta x} = ${fmt(A.sec)}\\ (\\Delta x = ${fmt(s.dx)})`,
    );
  }

  // On the segment.
  const st = A.stationary;
  values.nStat = st.length;
  if (st.length) {
    values.st1 = st[0]!;
    values.stN = st[st.length - 1]!;
  }
  explain.push(
    st.length
      ? `f'(x) = 0:\\ x = ${st.slice(0, 8).map(fmt).join(';\\ ')}`
      : `f'(x) = 0:\\ \\varnothing`,
  );
  const ex = A.extrema;
  values.nExt = ex.length;
  const mx = ex.find((e) => e.kind === 'max');
  const mn = ex.find((e) => e.kind === 'min');
  if (mx) {
    values.xMax = mx.x;
    values.fMax = mx.y;
  }
  if (mn) {
    values.xMin = mn.x;
    values.fMin = mn.y;
  }
  if (ex.length)
    explain.push(
      ex
        .slice(0, 6)
        .map((e) => `x_{${e.kind === 'min' ? '\\min' : '\\max'}} = ${fmt(e.x)},\\ f = ${fmt(e.y)}`)
        .join(';\\quad '),
    );
  const mono = A.monotony;
  values.incLen = clean(mono.filter((m) => m.dir === 'up').reduce((t, m) => t + m.to - m.from, 0));
  values.decLen = clean(
    mono.filter((m) => m.dir === 'down').reduce((t, m) => t + m.to - m.from, 0),
  );
  if (mono.length)
    explain.push(
      mono
        .slice(0, 6)
        .map(
          (m) =>
            `[${fmt(m.from)};\\ ${fmt(m.to)}]\\ ${m.dir === 'up' ? '\\nearrow' : m.dir === 'down' ? '\\searrow' : '\\to'}`,
        )
        .join(',\\ '),
    );
  const range = rangeOf(f, s.from, s.to);
  if (range) {
    values.segMax = range.max;
    values.segMin = range.min;
    explain.push(
      `[${fmt(s.from)};\\ ${fmt(s.to)}]:\\ \\max f = ${fmt(range.max)},\\ \\min f = ${fmt(range.min)}`,
    );
  }

  // f′(x) = k.
  const ks = levelOf(d1, s.slope, s.from, s.to);
  values.nk = ks.length;
  if (ks.length) values.xk1 = ks[0]!;
  explain.push(
    `f'(x) = ${fmt(s.slope)}:\\ ${ks.length ? `x = ${ks.slice(0, 6).map(fmt).join(';\\ ')}` : '\\varnothing'}`,
  );
  return { values, issues, explain };
}

/** Names of state fields; other preset values are parameters substituted into options.f. */
const STATE_KEYS = ['x0', 'dx', 'from', 'to', 'slope'] as const;

/**
 * Substitutes task parameters into a formula template: «x^3 - k*x» with k = 12 →
 * «x^3 - (12)*x». Names are whole words (letters and digits), never x.
 */
export function fillTemplate(tpl: string, vars: Record<string, number>): string {
  return tpl.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (name) => {
    const v = vars[name];
    if (v === undefined || name === 'x') return name;
    return `(${String(v)})`;
  });
}

const eq = (x: number | undefined, y: number) =>
  x !== undefined && Number.isFinite(x) && Math.abs(x - y) <= 1e-3 * Math.max(1, Math.abs(y));

export const derivativeLab: KitLab<DerivState> = {
  code: 'derivative',
  specId: 'М-06',
  stateSchema: derivStateSchema as z.ZodType<DerivState>,
  limits: {},
  defaultState: () => derivStateSchema.parse({}),
  fromPreset({ values: v, options: o }) {
    const raw: Record<string, unknown> = {};
    const params: Record<string, number> = {};
    for (const [k, val] of Object.entries(v))
      if (!(STATE_KEYS as readonly string[]).includes(k)) params[k] = val;
    if (typeof o.f === 'string') raw.expr = fillTemplate(o.f, params);
    for (const key of STATE_KEYS) if (v[key] !== undefined) raw[key] = v[key];
    if (o.motion === 'on' || o.motion === true) raw.motion = true;
    if (o.formula === 'hide') raw.hideFormula = true;
    const parsed = derivStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : derivativeLab.defaultState();
  },
  solve: solveDeriv,
  asks: DERIV_ASKS,
  mistake(s, askKey, answer) {
    const sol = solveDeriv(s);
    if (isBlocked(sol.issues)) return null;
    const v = sol.values;
    const exp = v[askKey];
    if (exp === undefined || eq(answer, exp)) return null;
    const A = analyze(s);
    const x0 = s.x0;
    if (askKey === 'd' || askKey === 'v' || askKey === 'd2' || askKey === 'a') {
      const first = askKey === 'd' || askKey === 'v';
      if (first && eq(v.y, answer)) return 'derivValue';
      if (!first && eq(v.d, answer)) return 'derivOrder';
      if (first) {
        const y1 = A.f(x0 + 1);
        if (ok(y1) && A.y !== undefined && eq(y1 - A.y, answer)) return 'derivSecant';
        try {
          const noChain = finiteFn(compileNode(derivative(A.ast, false)))(x0);
          if (ok(noChain) && !eq(noChain, exp) && eq(noChain, answer)) return 'derivChain';
        } catch {
          /* no rule: nothing to compare */
        }
        if (eq(-exp, answer)) return 'derivSign';
      }
    }
    if (askKey === 'tb' && v.y !== undefined && v.d !== undefined) {
      if (eq(v.y + v.d * x0, answer)) return 'derivTangentSign';
      if (eq(v.y, answer) || eq(v.d, answer)) return 'derivTangentB';
    }
    if (askKey === 'angle' && v.d !== undefined && eq(Math.atan(v.d), answer))
      return 'derivRadians';
    if (askKey === 'xMax' && eq(v.xMin, answer)) return 'derivMaxMin';
    if (askKey === 'xMin' && eq(v.xMax, answer)) return 'derivMaxMin';
    if (askKey === 'fMax' && (eq(v.xMax, answer) || eq(v.fMin, answer)))
      return eq(v.xMax, answer) ? 'derivXY' : 'derivMaxMin';
    if (askKey === 'fMin' && (eq(v.xMin, answer) || eq(v.fMax, answer)))
      return eq(v.xMin, answer) ? 'derivXY' : 'derivMaxMin';
    if ((askKey === 'xMax' || askKey === 'xMin') && (eq(v.fMax, answer) || eq(v.fMin, answer)))
      return 'derivXY';
    if (askKey === 'segMax' || askKey === 'segMin') {
      // Only the extrema inside, the ends forgotten.
      const inner = A.extrema.map((e) => e.y);
      if (inner.length) {
        const w = askKey === 'segMax' ? Math.max(...inner) : Math.min(...inner);
        if (eq(w, answer)) return 'derivEnds';
      }
      const xs = A.extrema.map((e) => e.x);
      if (xs.some((x) => eq(x, answer))) return 'derivXY';
    }
    // Every stationary point taken for an extremum (x³ at 0).
    if (askKey === 'nExt' && answer > exp && v.nStat === answer) return 'derivStationary';
    return null;
  },
  assumptions: ['labs.kit.assumptions.derivSymbolic', 'labs.kit.assumptions.graphRadians'],
};
