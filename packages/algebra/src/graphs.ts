import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';
import { tryParseFormula, type RealFn } from './formula.ts';

/**
 * М-01 «Графики функций и преобразования» (lab specification, ADR-0017, ADR-0019).
 *
 * Up to five curves. Each is a function from the library (or the student's own formula)
 * transformed as y = k·f(m(x − a)) + b, then optionally |y| or f(|x|). The model reads the
 * first curve on the segment [from; to]: the value at x₀, zeros, vertices (extrema), the least
 * and greatest values, the domain, the solutions of f(x) = c, the inverse function, and the
 * intersections with the second curve (or with the inverse function).
 * Everything is found numerically and then cleaned (2,9999999999 → 3); the readouts show exact
 * forms where they are short.
 */
export const GRAPH_FAMS = [
  'lin',
  'quad',
  'cubic',
  'hyper',
  'sqrt',
  'abs',
  'sin',
  'cos',
  'tg',
  'exp',
  'log',
  'poly',
  'expr',
] as const;
export const GRAPH_MODS = ['none', 'absOut', 'absIn'] as const;
export type GraphFam = (typeof GRAPH_FAMS)[number];
export type GraphMod = (typeof GRAPH_MODS)[number];

export const GRAPH_MAX_CURVES = 5;
export const GRAPH_X_MAX = 1000;
const P = 100;

export const curveSchema = z.object({
  fam: z.enum(GRAPH_FAMS).default('quad'),
  /** y = k·f(m(x − a)) + b */
  k: z.number().min(-P).max(P).default(1),
  m: z.number().min(-P).max(P).default(1),
  a: z.number().min(-P).max(P).default(0),
  b: z.number().min(-P).max(P).default(0),
  /** Base of aˣ and logₐx. */
  base: z.number().min(-P).max(P).default(2),
  /** poly: c3·x³ + c2·x² + c1·x + c0. */
  c0: z.number().min(-1000).max(1000).default(0),
  c1: z.number().min(-1000).max(1000).default(0),
  c2: z.number().min(-1000).max(1000).default(1),
  c3: z.number().min(-1000).max(1000).default(0),
  expr: z.string().max(120).default(''),
  mod: z.enum(GRAPH_MODS).default('none'),
  on: z.boolean().default(true),
});
export type Curve = z.infer<typeof curveSchema>;

export const graphsStateSchema = z.object({
  curves: z.array(curveSchema).min(1).max(GRAPH_MAX_CURVES),
  from: z.number().min(-GRAPH_X_MAX).max(GRAPH_X_MAX).default(-10),
  to: z.number().min(-GRAPH_X_MAX).max(GRAPH_X_MAX).default(10),
  /** The point on the graph. */
  x0: z.number().min(-GRAPH_X_MAX).max(GRAPH_X_MAX).default(1),
  /** The level of f(x) = c. */
  c: z.number().min(-GRAPH_X_MAX).max(GRAPH_X_MAX).default(0),
  /** The argument of the inverse function f⁻¹(yq). */
  yq: z.number().min(-GRAPH_X_MAX).max(GRAPH_X_MAX).default(0),
  /** Draw the inverse function of the first curve (reflection in y = x). */
  inverse: z.boolean().default(false),
  /** Hide the formulas: the task is «read it from the picture». */
  hideFormula: z.boolean().default(false),
});
export type GraphsState = z.infer<typeof graphsStateSchema>;

const EPS = 1e-9;
/** Rounds away float noise: 2,9999999997 → 3. */
export const clean = (x: number) => {
  const r = Math.round(x * 1e9) / 1e9;
  return Object.is(r, -0) ? 0 : r;
};

// ---------- functions

const BASE: Record<Exclude<GraphFam, 'poly' | 'expr' | 'exp' | 'log'>, RealFn> = {
  lin: (x) => x,
  quad: (x) => x * x,
  cubic: (x) => x * x * x,
  hyper: (x) => (x === 0 ? NaN : 1 / x),
  sqrt: (x) => (x < 0 ? NaN : Math.sqrt(x)),
  abs: Math.abs,
  sin: Math.sin,
  cos: Math.cos,
  tg: (x) => {
    const v = Math.tan(x);
    return Math.abs(Math.cos(x)) < 1e-12 ? NaN : v;
  },
};

/** Why a curve cannot be built: a bad formula or base. */
export function curveProblem(c: Curve): 'formula' | 'base' | null {
  if (c.fam === 'expr') return 'error' in tryParseFormula(c.expr) ? 'formula' : null;
  if ((c.fam === 'exp' || c.fam === 'log') && (c.base <= 0 || Math.abs(c.base - 1) < EPS))
    return 'base';
  return null;
}

/** The function of a curve: a number, or NaN where it is not defined. */
export function curveFn(c: Curve): RealFn {
  let f: RealFn;
  if (c.fam === 'expr') {
    const r = tryParseFormula(c.expr);
    f = 'fn' in r ? r.fn : () => NaN;
  } else if (c.fam === 'poly') f = (x) => ((c.c3 * x + c.c2) * x + c.c1) * x + c.c0;
  else if (c.fam === 'exp') f = (x) => Math.pow(c.base, x);
  else if (c.fam === 'log')
    f = (x) => (x <= 0 || c.base <= 0 || c.base === 1 ? NaN : Math.log(x) / Math.log(c.base));
  else f = BASE[c.fam];
  const g: RealFn = (x) => c.k * f(c.m * (x - c.a)) + c.b;
  const h: RealFn =
    c.mod === 'absOut' ? (x) => Math.abs(g(x)) : c.mod === 'absIn' ? (x) => g(Math.abs(x)) : g;
  return (x) => {
    const v = h(x);
    return Number.isFinite(v) && Math.abs(v) < 1e12 ? v : NaN;
  };
}

const ok = (v: number) => Number.isFinite(v);

// ---------- numerical analysis

const N = 2400;

function bisect(f: RealFn, l: number, r: number, fl = f(l)): number {
  for (let i = 0; i < 80; i++) {
    const m = (l + r) / 2;
    const fm = f(m);
    if (!ok(fm)) return m;
    if (fm === 0) return m;
    if (Math.sign(fm) === Math.sign(fl)) {
      l = m;
      fl = fm;
    } else r = m;
    if (r - l < 1e-13 * Math.max(1, Math.abs(l))) break;
  }
  return (l + r) / 2;
}

/** Edge of the domain between a defined l and an undefined r (or the other way round). */
function edge(f: RealFn, defined: number, undefinedAt: number): number {
  let d = defined;
  let u = undefinedAt;
  for (let i = 0; i < 80; i++) {
    const m = (d + u) / 2;
    if (ok(f(m))) d = m;
    else u = m;
  }
  return d;
}

/** Golden-section search for a minimum of f on [l, r]. */
function goldenMin(f: RealFn, l: number, r: number): number {
  const g = (Math.sqrt(5) - 1) / 2;
  let a = l;
  let b = r;
  let c = b - g * (b - a);
  let d = a + g * (b - a);
  let fc = f(c);
  let fd = f(d);
  for (let i = 0; i < 120 && b - a > 1e-13 * Math.max(1, Math.abs(a)); i++) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - g * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + g * (b - a);
      fd = f(d);
    }
  }
  return (a + b) / 2;
}

/**
 * Minimum of f on [l, r] to 1e-12: the derivative changes sign there (smooth vertex), or it is a
 * corner (|x|) — the golden section finds a corner exactly, the derivative finds a smooth vertex
 * exactly; the better of the two wins.
 */
function refineVertex(f: RealFn, l: number, r: number): number {
  const corner = goldenMin(f, l, r);
  const h = 1e-6 * Math.max(1, Math.abs(l), Math.abs(r));
  const d = (x: number) => f(x + h) - f(x - h);
  let a = l;
  let b = r;
  if (!(d(a) < 0 && d(b) > 0)) return corner;
  for (let i = 0; i < 100 && b - a > 1e-14 * Math.max(1, Math.abs(a)); i++) {
    const m = (a + b) / 2;
    if (d(m) < 0) a = m;
    else b = m;
  }
  const smooth = (a + b) / 2;
  return f(smooth) <= f(corner) + 1e-14 * Math.max(1, Math.abs(f(corner))) ? smooth : corner;
}

const grid = (from: number, to: number) => {
  const xs: number[] = [];
  for (let i = 0; i <= N; i++) xs.push(from + ((to - from) * i) / N);
  return xs;
};

const uniq = (xs: number[], tol = 1e-6) => {
  xs.sort((p, q) => p - q);
  return xs.filter((x, i) => i === 0 || x - xs[i - 1]! > tol * Math.max(1, Math.abs(x)));
};

/** Magnitude above which a sample is treated as a pole («the graph goes off to infinity»). */
const HUGE = 1e6;

/** Zeros of f on [from; to]: sign changes and touching zeros (x² at 0). */
export function zerosOf(f: RealFn, from: number, to: number): number[] {
  const xs = grid(from, to);
  const ys = xs.map(f);
  const out: number[] = [];
  const scale = Math.max(1, ...ys.filter(ok).map((y) => Math.min(Math.abs(y), HUGE)));
  const tiny = 1e-9 * scale;
  for (let i = 0; i < xs.length; i++) {
    const y = ys[i]!;
    if (ok(y) && Math.abs(y) <= tiny) out.push(xs[i]!);
  }
  for (let i = 0; i + 1 < xs.length; i++) {
    const y0 = ys[i]!;
    const y1 = ys[i + 1]!;
    if (!ok(y0) || !ok(y1)) continue;
    if (y0 !== 0 && y1 !== 0 && Math.sign(y0) !== Math.sign(y1)) {
      const r = bisect(f, xs[i]!, xs[i + 1]!, y0);
      const v = f(r);
      // A pole also changes the sign (1/x): there the value is not small.
      if (ok(v) && Math.abs(v) <= 1e-6 * Math.max(1, Math.abs(y0), Math.abs(y1)) && Math.abs(v) < 1)
        out.push(r);
    }
  }
  // Touching zeros: a local minimum of |f| that reaches 0 between samples.
  for (let i = 1; i + 1 < xs.length; i++) {
    const [a, b, c] = [ys[i - 1]!, ys[i]!, ys[i + 1]!];
    if (!ok(a) || !ok(b) || !ok(c)) continue;
    if (Math.sign(a) !== Math.sign(c) || a === 0 || c === 0) continue;
    if (Math.abs(b) <= Math.abs(a) && Math.abs(b) <= Math.abs(c) && Math.abs(b) < 1e-2 * scale) {
      const x = goldenMin((t) => Math.abs(f(t)), xs[i - 1]!, xs[i + 1]!);
      if (Math.abs(f(x)) <= tiny) out.push(x);
    }
  }
  return uniq(out.filter((x) => x >= from - EPS && x <= to + EPS)).map(clean);
}

export interface Extremum {
  x: number;
  y: number;
  kind: 'min' | 'max';
}

/** Local extrema inside (from; to): turns of the graph, including corners (|x|). */
export function extremaOf(f: RealFn, from: number, to: number): Extremum[] {
  const xs = grid(from, to);
  const ys = xs.map(f);
  const out: Extremum[] = [];
  for (let i = 1; i + 1 < xs.length; i++) {
    const [a, b, c] = [ys[i - 1]!, ys[i]!, ys[i + 1]!];
    if (!ok(a) || !ok(b) || !ok(c)) continue;
    if (Math.abs(b) > HUGE) continue;
    const isMin = b <= a && b <= c && (b < a || b < c);
    const isMax = b >= a && b >= c && (b > a || b > c);
    if (!isMin && !isMax) continue;
    const g: RealFn = isMin ? f : (t) => -f(t);
    const x = refineVertex((t) => (ok(g(t)) ? g(t) : Infinity), xs[i - 1]!, xs[i + 1]!);
    const y = f(x);
    if (!ok(y) || Math.abs(y) > HUGE) continue;
    // A flat stretch (constant) is not a vertex.
    if (Math.abs(a - b) < 1e-12 && Math.abs(c - b) < 1e-12) continue;
    out.push({ x: clean(x), y: clean(y), kind: isMin ? 'min' : 'max' });
  }
  const seen: Extremum[] = [];
  for (const e of out) if (!seen.some((s) => Math.abs(s.x - e.x) < 1e-6)) seen.push(e);
  return seen;
}

/** Intervals of the segment where f is defined (ends found to 1e-12). */
export function domainOf(f: RealFn, from: number, to: number): [number, number][] {
  const xs = grid(from, to);
  const out: [number, number][] = [];
  let start: number | null = null;
  for (let i = 0; i < xs.length; i++) {
    const def = ok(f(xs[i]!));
    if (def && start === null) start = i === 0 ? xs[0]! : clean(edge(f, xs[i]!, xs[i - 1]!));
    if (!def && start !== null) {
      out.push([start, clean(edge(f, xs[i - 1]!, xs[i]!))]);
      start = null;
    }
  }
  if (start !== null) out.push([start, xs[xs.length - 1]!]);
  // A single missing point (1/x at 0) that the grid hit is a cut, not a gap.
  return out;
}

/** Points where the graph goes off to infinity (poles) inside the segment. */
export function polesOf(f: RealFn, from: number, to: number): number[] {
  const xs = grid(from, to);
  const ys = xs.map(f);
  const out: number[] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const [y0, y1] = [ys[i]!, ys[i + 1]!];
    const exact = !ok(y1) && ok(y0) && ok(ys[i + 2] ?? NaN);
    if (exact) {
      out.push(xs[i + 1]!);
      continue;
    }
    if (!ok(y0) || !ok(y1)) continue;
    const big = Math.max(Math.abs(y0), Math.abs(y1));
    if (Math.sign(y0) !== Math.sign(y1) && big > 50) {
      const r = bisect(f, xs[i]!, xs[i + 1]!, y0);
      const v = f(r);
      if (!ok(v) || Math.abs(v) > 1e3) out.push(r);
    }
  }
  return uniq(out).map(clean);
}

/** Solutions of f(x) = c on the segment. */
export const levelOf = (f: RealFn, c: number, from: number, to: number) =>
  zerosOf((x) => f(x) - c, from, to);

/** Intersections of two graphs on the segment: x where both are defined and equal. */
export function intersectionsOf(f: RealFn, g: RealFn, from: number, to: number) {
  return zerosOf((x) => f(x) - g(x), from, to).map((x) => ({ x, y: clean(f(x)) }));
}

/** Least and greatest values on the segment (undefined when the graph is unbounded there). */
export function rangeOf(f: RealFn, from: number, to: number) {
  const xs = grid(from, to);
  const cands: number[] = [];
  for (const x of xs) {
    const y = f(x);
    if (ok(y)) cands.push(y);
  }
  for (const e of extremaOf(f, from, to)) cands.push(e.y);
  for (const [l, r] of domainOf(f, from, to)) {
    const yl = f(l);
    const yr = f(r);
    if (ok(yl)) cands.push(yl);
    if (ok(yr)) cands.push(yr);
  }
  if (!cands.length) return null;
  const unbounded = polesOf(f, from, to).length > 0 || cands.some((y) => Math.abs(y) > HUGE);
  if (unbounded) return null;
  return { min: clean(Math.min(...cands)), max: clean(Math.max(...cands)) };
}

/** Is the function even / odd on the symmetric part of the segment. */
export function parityOf(f: RealFn, from: number, to: number): 'even' | 'odd' | 'none' {
  const R = Math.min(Math.abs(from), Math.abs(to));
  if (from > 0 || to < 0 || R < EPS) return 'none';
  let even = true;
  let odd = true;
  let n = 0;
  for (let i = 1; i <= 200; i++) {
    const x = (R * i) / 200;
    const [p, q] = [f(x), f(-x)];
    if (ok(p) !== ok(q)) return 'none';
    if (!ok(p)) continue;
    n++;
    const tol = 1e-9 * Math.max(1, Math.abs(p));
    if (Math.abs(p - q) > tol) even = false;
    if (Math.abs(p + q) > tol) odd = false;
  }
  if (!n) return 'none';
  return even && !odd ? 'even' : odd && !even ? 'odd' : 'none';
}

export interface Monotone {
  from: number;
  to: number;
  dir: 'up' | 'down' | 'flat';
}

/** Intervals of increase and decrease, cut at vertices, poles and domain gaps. */
export function monotonyOf(f: RealFn, from: number, to: number): Monotone[] {
  const out: Monotone[] = [];
  const cuts = (pieces: [number, number][]) => {
    const inner = [...extremaOf(f, from, to).map((e) => e.x), ...polesOf(f, from, to)];
    const res: [number, number][] = [];
    for (const [l, r] of pieces) {
      const pts = uniq([l, ...inner.filter((x) => x > l + 1e-9 && x < r - 1e-9), r]);
      for (let i = 0; i + 1 < pts.length; i++) res.push([pts[i]!, pts[i + 1]!]);
    }
    return res;
  };
  for (const [l, r] of cuts(domainOf(f, from, to))) {
    if (r - l < 1e-9) continue;
    const a = l + (r - l) * 0.25;
    const b = l + (r - l) * 0.75;
    const [fa, fb] = [f(a), f(b)];
    if (!ok(fa) || !ok(fb)) continue;
    const d = fb - fa;
    const dir = Math.abs(d) < 1e-12 * Math.max(1, Math.abs(fa)) ? 'flat' : d > 0 ? 'up' : 'down';
    const last = out[out.length - 1];
    if (last && last.dir === dir && Math.abs(last.to - l) < 1e-9 && ok(f(l))) last.to = clean(r);
    else out.push({ from: clean(l), to: clean(r), dir });
  }
  return out;
}

/**
 * Intersections of the graph with the graph of its inverse: points (x, f(x)) such that
 * (f(x), x) is on the graph too, that is f(f(x)) = x.
 */
export function inverseIntersections(f: RealFn, from: number, to: number) {
  const g: RealFn = (x) => {
    const y = f(x);
    if (!ok(y) || y < from - EPS || y > to + EPS) return NaN;
    return f(y) - x;
  };
  return zerosOf(g, from, to).map((x) => ({ x, y: clean(f(x)) }));
}

// ---------- TeX of a curve

const fmt = (x: number) => {
  const r = Number(x.toFixed(3));
  return String(Object.is(r, -0) ? 0 : r).replace('.', '{,}');
};
const coef = (k: number, rest: string) =>
  k === 1 ? rest : k === -1 ? `-${rest}` : `${fmt(k)}${rest}`;
const shifted = (m: number, a: number) => {
  const inner = a === 0 ? 'x' : `x ${a > 0 ? '-' : '+'} ${fmt(Math.abs(a))}`;
  if (m === 1) return { s: inner, bare: a === 0 };
  const head = m === -1 ? '-' : fmt(m);
  return { s: a === 0 ? `${head}x` : `${head}(${inner})`, bare: false };
};

/** The student's own formula with no shift, stretch or modulus: shown as typed. */
export const exprPlain = (c: Curve) =>
  c.k === 1 && c.m === 1 && c.a === 0 && c.b === 0 && c.mod === 'none';

/** y = 2(x − 1)² + 3 — the formula as the student would write it; f(x − 1) − 2 for an own formula. */
export function curveTex(c: Curve): string {
  if (c.fam === 'expr' && exprPlain(c)) return c.expr.trim() || '…';
  const { s, bare } = shifted(c.m, c.a);
  const paren = bare ? s : `(${s})`;
  let core: string;
  switch (c.fam) {
    case 'expr':
      // Shifts and stretches of the student's own formula: y = k·f(m(x − a)) + b, f shown apart.
      core = `f(${s})`;
      break;
    case 'lin':
      core = paren === 'x' ? 'x' : s;
      break;
    case 'quad':
      core = `${paren}^2`;
      break;
    case 'cubic':
      core = `${paren}^3`;
      break;
    case 'hyper':
      core = `\\frac{1}{${s}}`;
      break;
    case 'sqrt':
      core = `\\sqrt{${s}}`;
      break;
    case 'abs':
      core = `|${s}|`;
      break;
    case 'sin':
      core = `\\sin ${paren}`;
      break;
    case 'cos':
      core = `\\cos ${paren}`;
      break;
    case 'tg':
      core = `\\operatorname{tg} ${paren}`;
      break;
    case 'exp':
      core = `${fmt(c.base)}^{${s}}`;
      break;
    case 'log':
      core = `\\log_{${fmt(c.base)}} ${paren}`;
      break;
    default: {
      const terms: string[] = [];
      const pw = [
        [c.c3, `${paren}^3`],
        [c.c2, `${paren}^2`],
        [c.c1, paren],
      ] as const;
      for (const [k, t] of pw) if (k) terms.push(coef(k, t));
      if (c.c0 || !terms.length) terms.push(fmt(c.c0));
      core = terms.join(' + ').replace(/\+ -/g, '- ');
      if (c.k !== 1 && terms.length > 1) core = `(${core})`;
    }
  }
  let y = c.k === 1 ? core : c.k === -1 ? `-${core}` : `${fmt(c.k)}${core}`;
  if (c.fam === 'hyper' && c.k !== 1) y = `\\frac{${fmt(c.k)}}{${s}}`;
  if (c.b) y = `${y} ${c.b > 0 ? '+' : '-'} ${fmt(Math.abs(c.b))}`;
  if (c.mod === 'absOut') y = `\\left|${y}\\right|`;
  if (c.mod === 'absIn') y = `${y}\\ \\text{при}\\ x \\to |x|`;
  return y;
}

// ---------- the lab

const ask = (symbol: string, digits = 3): AskSpec => ({ symbol, unit: '1', digits });

export const GRAPH_ASKS: Record<string, AskSpec> = {
  y: ask('f(x₀)'),
  y0: ask('f(0)'),
  nZeros: ask('n', 0),
  z1: ask('x₁'),
  zN: ask('xₙ'),
  xv: ask('x_в'),
  yv: ask('y_в'),
  yMin: ask('y_min'),
  yMax: ask('y_max'),
  nLevel: ask('n', 0),
  xl1: ask('x₁'),
  xlN: ask('xₙ'),
  inv: ask('f⁻¹(y)'),
  nInter: ask('n', 0),
  xi1: ask('x'),
  yi1: ask('y'),
  xiN: ask('xₙ'),
  domMin: ask('x_min'),
  domMax: ask('x_max'),
  domLen: ask('ℓ'),
  domInts: ask('N', 0),
};

/** Ask groups: what a task hides from the picture so the student finds it. */
export const GRAPH_ASK_GROUPS: Record<string, readonly string[]> = {
  point: ['y', 'y0', 'inv'],
  zeros: ['nZeros', 'z1', 'zN'],
  vertex: ['xv', 'yv', 'yMin', 'yMax'],
  level: ['nLevel', 'xl1', 'xlN'],
  inter: ['nInter', 'xi1', 'yi1', 'xiN'],
  domain: ['domMin', 'domMax', 'domLen', 'domInts'],
};

const pick = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  list.includes(v as T) ? (v as T) : undefined;

const CURVE_KEYS = ['k', 'm', 'a', 'b', 'base'] as const;
const POLY_KEYS = ['c0', 'c1', 'c2', 'c3'] as const;

/** Second curve of a task: k2, a2…, poly coefficients e0…e3. */
function presetCurve(v: Record<string, number>, o: Record<string, unknown>, second: boolean) {
  const sfx = second ? '2' : '';
  const raw: Record<string, unknown> = {};
  const fam = pick(GRAPH_FAMS, o[`fam${sfx}`]);
  if (fam && fam !== 'expr') raw.fam = fam;
  const mod = pick(GRAPH_MODS, o[`mod${sfx}`]);
  if (mod) raw.mod = mod;
  for (const k of CURVE_KEYS) if (v[`${k}${sfx}`] !== undefined) raw[k] = v[`${k}${sfx}`];
  POLY_KEYS.forEach((k, i) => {
    const key = second ? `e${i}` : k;
    if (v[key] !== undefined) raw[k] = v[key];
  });
  if (raw.fam === 'poly' && v[second ? 'e2' : 'c2'] === undefined) raw.c2 = 0;
  return curveSchema.parse(raw);
}

export function solveGraphs(s: GraphsState) {
  const issues: Issue[] = [];
  const explain: string[] = [];
  const values: Record<string, number> = {};
  if (s.from >= s.to - EPS)
    issues.push(issue('impossible', 'graphSegment', { from: s.from, to: s.to }));
  s.curves.forEach((c, i) => {
    const p = curveProblem(c);
    if (p === 'formula') issues.push(issue('impossible', 'graphFormula', { n: i + 1 }));
    if (p === 'base') issues.push(issue('impossible', 'graphBase', { n: i + 1, base: c.base }));
  });
  if (isBlocked(issues)) return { values, issues, explain };

  const c1 = s.curves[0]!;
  const f = curveFn(c1);
  const { from, to } = s;
  explain.push(`f(x) = ${curveTex(c1)},\\quad x \\in [${fmt(from)};\\ ${fmt(to)}]`);

  // Value at the point.
  const y = f(s.x0);
  if (ok(y)) {
    values.y = clean(y);
    explain.push(`f(${fmt(s.x0)}) = ${fmt(y)}`);
  } else issues.push(issue('note', 'graphUndefined', { x: s.x0 }));
  const y0 = f(0);
  if (ok(y0)) values.y0 = clean(y0);

  // Zeros.
  const zs = zerosOf(f, from, to);
  values.nZeros = zs.length;
  if (zs.length) {
    values.z1 = zs[0]!;
    values.zN = zs[zs.length - 1]!;
  }
  explain.push(
    zs.length
      ? `f(x) = 0:\\ x = ${zs.slice(0, 8).map(fmt).join(';\\ ')}`
      : `f(x) = 0:\\ \\varnothing`,
  );

  // Vertex and the range on the segment.
  const ex = extremaOf(f, from, to);
  if (ex.length) {
    values.xv = ex[0]!.x;
    values.yv = ex[0]!.y;
    explain.push(
      ex
        .slice(0, 6)
        .map((e) => `${e.kind === 'min' ? '\\min' : '\\max'}\\ (${fmt(e.x)};\\ ${fmt(e.y)})`)
        .join(',\\quad '),
    );
  }
  const range = rangeOf(f, from, to);
  if (range) {
    values.yMin = range.min;
    values.yMax = range.max;
    explain.push(`E(f) = [${fmt(range.min)};\\ ${fmt(range.max)}]\\ \\text{на отрезке}`);
  }

  // Domain on the segment.
  const dom = domainOf(f, from, to);
  if (dom.length) {
    values.domMin = dom[0]![0];
    values.domMax = dom[dom.length - 1]![1];
    values.domLen = clean(dom.reduce((t, [l, r]) => t + r - l, 0));
    let ints = 0;
    for (let n = Math.ceil(from - EPS); n <= Math.floor(to + EPS); n++) if (ok(f(n))) ints++;
    values.domInts = ints;
    explain.push(`D(f) = ${dom.map(([l, r]) => `[${fmt(l)};\\ ${fmt(r)}]`).join(' \\cup ')}`);
  }

  // f(x) = c.
  const lv = levelOf(f, s.c, from, to);
  values.nLevel = lv.length;
  if (lv.length) {
    values.xl1 = lv[0]!;
    values.xlN = lv[lv.length - 1]!;
  }
  explain.push(
    `f(x) = ${fmt(s.c)}:\\ ${lv.length ? `x = ${lv.slice(0, 8).map(fmt).join(';\\ ')}` : '\\varnothing'}`,
  );

  // The inverse function: f⁻¹(yq) exists when f(x) = yq has exactly one solution.
  const pre = levelOf(f, s.yq, from, to);
  if (pre.length === 1) {
    values.inv = pre[0]!;
    explain.push(`f^{-1}(${fmt(s.yq)}) = x:\\ f(x) = ${fmt(s.yq)},\\ x = ${fmt(pre[0]!)}`);
  } else if (pre.length > 1 && s.inverse)
    issues.push(issue('note', 'graphNotInvertible', { y: s.yq, n: pre.length }));

  // Intersections: with the second curve, or with the inverse function.
  const second = s.curves[1];
  const inter =
    second && second.on
      ? intersectionsOf(f, curveFn(second), from, to)
      : s.inverse
        ? inverseIntersections(f, from, to)
        : null;
  if (inter) {
    values.nInter = inter.length;
    if (inter.length) {
      values.xi1 = inter[0]!.x;
      values.yi1 = inter[0]!.y;
      values.xiN = inter[inter.length - 1]!.x;
    }
    explain.push(
      inter.length
        ? `\\text{пересечения:}\\ ${inter
            .slice(0, 6)
            .map((p) => `(${fmt(p.x)};\\ ${fmt(p.y)})`)
            .join(',\\ ')}`
        : `\\text{пересечений нет}`,
    );
  }
  if (
    s.inverse &&
    pre.length <= 1 &&
    monotonyOf(f, from, to).length > 1 &&
    !polesOf(f, from, to).length
  )
    issues.push(issue('note', 'graphNotInvertible', { y: s.yq, n: 2 }));
  return { values, issues, explain };
}

export const graphs: KitLab<GraphsState> = {
  code: 'graphs',
  specId: 'М-01',
  stateSchema: graphsStateSchema as z.ZodType<GraphsState>,
  limits: {},
  defaultState: () =>
    graphsStateSchema.parse({
      curves: [
        { fam: 'quad', a: 1, b: -2 },
        { fam: 'lin', k: 1, b: 1, on: false },
      ],
    }),
  fromPreset({ values: v, options: o }) {
    const curves = [presetCurve(v, o, false)];
    if (o.fam2) curves.push(presetCurve(v, o, true));
    const raw: Record<string, unknown> = { curves };
    for (const key of ['from', 'to', 'x0', 'c', 'yq'] as const)
      if (v[key] !== undefined) raw[key] = v[key];
    if (o.inverse === 'on' || o.inverse === true) raw.inverse = true;
    if (o.formula === 'hide') raw.hideFormula = true;
    const parsed = graphsStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : graphs.defaultState();
  },
  solve: solveGraphs,
  asks: GRAPH_ASKS,
  mistake(s, askKey, answer) {
    const sol = solveGraphs(s);
    if (isBlocked(sol.issues)) return null;
    const v = sol.values;
    const exp = v[askKey];
    if (exp === undefined) return null;
    const eq = (x: number | undefined, y: number) =>
      x !== undefined && Number.isFinite(x) && Math.abs(x - y) <= 1e-3 * Math.max(1, Math.abs(y));
    if (eq(answer, exp)) return null;
    const c1 = s.curves[0]!;
    const with1 = (patch: Partial<Curve>) =>
      solveGraphs({ ...s, curves: [{ ...c1, ...patch }, ...s.curves.slice(1)] }).values[askKey];
    // y = f(x − a): the graph moves right by a; the sign is the classic slip.
    if (c1.a !== 0 && eq(with1({ a: -c1.a }), answer)) return 'graphShiftSign';
    // y = f(kx) squeezes by k; taking it as a stretch.
    if (c1.m !== 1 && c1.m !== 0 && eq(with1({ m: 1 / c1.m }), answer)) return 'graphStretch';
    if (askKey === 'y' && eq(curveFn(c1)(-s.x0), answer)) return 'graphSignX';
    if (askKey === 'inv' && eq(curveFn(c1)(s.yq), answer)) return 'graphInverseValue';
    if ((askKey === 'yv' || askKey === 'yMin' || askKey === 'yMax') && eq(v.xv, answer))
      return 'graphXY';
    if (askKey === 'xv' && eq(v.yv, answer)) return 'graphXY';
    if (
      (askKey === 'nZeros' || askKey === 'nLevel' || askKey === 'nInter') &&
      answer === 1 &&
      exp > 1
    )
      return 'graphOneRoot';
    if ((askKey === 'z1' || askKey === 'zN') && v.nZeros! > 1) {
      const zs = zerosOf(curveFn(c1), s.from, s.to);
      if (zs.some((z) => eq(z, answer))) return 'graphOneRoot';
    }
    return null;
  },
  assumptions: ['labs.kit.assumptions.graphNumeric', 'labs.kit.assumptions.graphRadians'],
};
