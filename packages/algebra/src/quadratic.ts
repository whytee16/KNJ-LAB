import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * М-03 «Квадратичная функция и квадратные уравнения» (lab specification, ADR-0017, ADR-0019).
 *
 * The parabola y = ax² + bx + c and the equation ax² + bx + c = 0 in three forms at once:
 * general, vertex a(x − m)² + n and factored a(x − x₁)(x − x₂). Everything is found by formulas
 * (not numerically): the discriminant, the roots (exact, with square roots, when a, b, c are
 * integers), Vieta, the vertex, the least or greatest value (also on a segment), f(x) = k, the
 * roots against a point p, and the parameter values where the roots merge.
 */
export const QUAD_LIMIT = 1000;

const num = (min: number, max: number, def: number) => z.number().min(min).max(max).default(def);

export const quadStateSchema = z.object({
  a: num(-100, 100, 1),
  b: num(-QUAD_LIMIT, QUAD_LIMIT, -2),
  c: num(-QUAD_LIMIT, QUAD_LIMIT, -3),
  /** Point for f(x₀). */
  x0: num(-QUAD_LIMIT, QUAD_LIMIT, 2),
  /** Level line y = k: the equation ax² + bx + c = k. */
  k: num(-QUAD_LIMIT, QUAD_LIMIT, 0),
  /** Point p: where the roots lie against it. */
  p: num(-QUAD_LIMIT, QUAD_LIMIT, 1),
  /** Segment for the least and greatest values. */
  from: num(-QUAD_LIMIT, QUAD_LIMIT, -5),
  to: num(-QUAD_LIMIT, QUAD_LIMIT, 5),
  hideFormula: z.boolean().default(false),
});
export type QuadState = z.infer<typeof quadStateSchema>;

/** 2,9999999999 → 3; −0 → 0. */
const clean = (x: number) => {
  const r = Number(x.toPrecision(12));
  return Object.is(r, -0) ? 0 : r;
};

// ---------- exact forms (TeX), for integer coefficients

const gcd = (x: number, y: number): number => (y === 0 ? Math.abs(x) : gcd(y, x % y));
const isInt = (x: number) => Number.isInteger(x) && Math.abs(x) < 1e9;

/** p/q reduced: «3», «-\frac{3}{2}». */
export function fracTex(p: number, q: number): string {
  if (q < 0) [p, q] = [-p, -q];
  const g = gcd(p, q) || 1;
  const [n, d] = [p / g, q / g];
  if (d === 1) return String(n);
  return `${n < 0 ? '-' : ''}\\frac{${Math.abs(n)}}{${d}}`;
}

/** n = s²·d with d square-free. */
function splitSquare(n: number): [number, number] {
  let s = 1;
  let d = n;
  for (let f = 2; f * f <= d; f++) {
    while (d % (f * f) === 0) {
      d /= f * f;
      s *= f;
    }
  }
  return [s, d];
}

/**
 * Exact roots of ax² + bx + c = 0 for integer a, b, c: [smaller, larger] TeX, one entry for
 * D = 0, none for D < 0; null when the coefficients are not integers.
 */
export function exactRoots(a: number, b: number, c: number): string[] | null {
  if (!isInt(a) || !isInt(b) || !isInt(c) || a === 0) return null;
  const D = b * b - 4 * a * c;
  if (D < 0) return [];
  if (D === 0) return [fracTex(-b, 2 * a)];
  const [s, d] = splitSquare(D);
  if (d === 1) {
    const r = [fracTex(-b - s, 2 * a), fracTex(-b + s, 2 * a)];
    return a > 0 ? r : [r[1]!, r[0]!];
  }
  let g = gcd(gcd(Math.abs(b), s), Math.abs(2 * a)) || 1;
  if (a < 0) g = -g;
  const [bb, ss, q] = [b / g, s / g, (2 * a) / g];
  const rad = `${ss === 1 ? '' : ss}\\sqrt{${d}}`;
  const one = (sign: '-' | '+') => {
    if (bb === 0) {
      const body = q === 1 ? rad : `\\frac{${rad}}{${q}}`;
      return sign === '-' ? `-${body}` : body;
    }
    const numer = `${-bb} ${sign} ${rad}`;
    return q === 1 ? numer : `\\frac{${numer}}{${q}}`;
  };
  return [one('-'), one('+')];
}

const fmt = (x: number) => {
  const r = clean(Number(x.toFixed(3)));
  return String(r).replace('.', '{,}');
};
/** A number for a formula: exact fraction when it is a ratio of small integers. */
const exactNum = (p: number, q: number) => (isInt(p) && isInt(q) ? fracTex(p, q) : fmt(p / q));

const term = (k: number, body: string, first: boolean) => {
  if (k === 0) return '';
  const sign = k < 0 ? '-' : first ? '' : '+';
  const abs = Math.abs(k);
  const coef = body && abs === 1 ? '' : fmt(abs);
  return `${first ? sign : ` ${sign} `}${coef}${body}`;
};

/** ax² + bx + c in TeX. */
export function generalTex(a: number, b: number, c: number): string {
  let s = term(a, 'x^2', true);
  s += term(b, 'x', !s);
  s += term(c, '', !s);
  return s || '0';
}

const lead = (a: number) => (a === 1 ? '' : a === -1 ? '-' : fmt(a));
const minus = (r: string) =>
  r.startsWith('-') ? `x + ${r.slice(1)}` : r === '0' ? 'x' : `x - ${r}`;
const paren = (r: string) => (r === '0' ? 'x' : `(${minus(r)})`);

/** a(x − m)² + n in TeX. */
export function vertexTex(a: number, b: number, c: number): string {
  const m = exactNum(-b, 2 * a);
  const nNum = 4 * a * c - b * b;
  const n = exactNum(nNum, 4 * a);
  const sq = m === '0' ? 'x^2' : `${paren(m)}^2`;
  let s = `${lead(a)}${sq}`;
  if (n !== '0') s += n.startsWith('-') ? ` - ${n.slice(1)}` : ` + ${n}`;
  return s;
}

/** a(x − x₁)(x − x₂) in TeX; null without real roots. x − x₁ is written as x + (−x₁). */
export function factoredTex(a: number, b: number, c: number): string | null {
  const D = b * b - 4 * a * c;
  if (D < 0) return null;
  // −x₁, −x₂ are the roots of ax² − bx + c = 0 (larger first after negation).
  const neg = exactRoots(a, -b, c)?.slice().reverse() ?? rootsOf(a, b, c).map((r) => fmt(-r));
  const factor = (t: string) =>
    t === '0' ? 'x' : t.startsWith('-') ? `(x - ${t.slice(1)})` : `(x + ${t})`;
  if (neg.length === 1) return `${lead(a)}${factor(neg[0]!)}^2`;
  return `${lead(a)}${factor(neg[0]!)}${factor(neg[1]!)}`;
}

// ---------- the lab

const ask = (symbol: string, digits = 3): AskSpec => ({ symbol, unit: '1', digits });

export const QUAD_ASKS: Record<string, AskSpec> = {
  y: ask('f(x₀)'),
  y0: ask('f(0)'),
  fp: ask('f(p)'),
  D: ask('D'),
  nRoots: ask('n', 0),
  x1: ask('x₁'),
  x2: ask('x₂'),
  sum: ask('x₁ + x₂'),
  prod: ask('x₁·x₂'),
  sumSq: ask('x₁² + x₂²'),
  invSum: ask('1/x₁ + 1/x₂'),
  diff: ask('|x₁ − x₂|'),
  cubes: ask('x₁³ + x₂³'),
  nLess: ask('n', 0),
  xv: ask('x_в'),
  yv: ask('y_в'),
  yMin: ask('y_min'),
  yMax: ask('y_max'),
  segMin: ask('min'),
  segMax: ask('max'),
  nLevel: ask('n', 0),
  xl1: ask('x₁'),
  xl2: ask('x₂'),
  cOne: ask('c'),
  bOne: ask('b'),
  cNone: ask('c', 0),
};

/** Which readouts and marks a hidden ask conceals (the view hides the whole group). */
export const QUAD_ASK_GROUPS: Record<string, string[]> = {
  point: ['y', 'y0', 'fp'],
  roots: ['D', 'nRoots', 'x1', 'x2', 'sum', 'prod', 'sumSq', 'invSum', 'diff', 'cubes', 'nLess'],
  vertex: ['xv', 'yv', 'yMin', 'yMax', 'segMin', 'segMax'],
  level: ['nLevel', 'xl1', 'xl2'],
  param: ['cOne', 'bOne', 'cNone'],
};

/** Real roots, smaller first (one for D = 0). */
export function rootsOf(a: number, b: number, c: number): number[] {
  if (a === 0) return [];
  const D = b * b - 4 * a * c;
  if (D < 0) return [];
  if (D === 0) return [clean(-b / (2 * a))];
  const sq = Math.sqrt(D);
  // The stable form: no cancellation when b² ≫ 4ac.
  const q = -(b + Math.sign(b || 1) * sq) / 2;
  const r = [q / a, c / q].map(clean).sort((x, y) => x - y);
  return r;
}

export function solveQuad(s: QuadState) {
  const values: Record<string, number> = {};
  const issues: Issue[] = [];
  const explain: string[] = [];
  const { a, b, c } = s;
  if (a === 0) issues.push(issue('impossible', 'quadLinear', { b, c }));
  if (s.from >= s.to) issues.push(issue('impossible', 'quadSegment', { from: s.from, to: s.to }));
  if (isBlocked(issues)) return { values, issues, explain };

  const f = (x: number) => clean(a * x * x + b * x + c);
  explain.push(`f(x) = ${generalTex(a, b, c)}`);
  values.y = f(s.x0);
  values.y0 = clean(c);
  values.fp = f(s.p);
  explain.push(`f(${fmt(s.x0)}) = ${fmt(values.y)}`);

  // Discriminant and roots.
  const D = clean(b * b - 4 * a * c);
  values.D = D;
  explain.push(`D = b^2 - 4ac = ${fmt(b)}^2 - 4 \\cdot ${fmt(a)} \\cdot ${fmt(c)} = ${fmt(D)}`);
  const roots = rootsOf(a, b, c);
  values.nRoots = roots.length;
  if (roots.length) {
    const [x1, x2] = [roots[0]!, roots[roots.length - 1]!];
    Object.assign(values, {
      x1,
      x2,
      sum: clean(-b / a),
      prod: clean(c / a),
      sumSq: clean(x1 * x1 + x2 * x2),
      diff: clean(Math.abs(x2 - x1)),
      cubes: clean(x1 ** 3 + x2 ** 3),
    });
    if (c !== 0) values.invSum = clean(-b / c);
    values.nLess = roots.filter((r) => r < s.p).length;
    const ex = exactRoots(a, b, c);
    explain.push(
      roots.length === 1
        ? `x = -\\frac{b}{2a} = ${ex?.[0] ?? fmt(x1)}`
        : `x_{1,2} = \\frac{-b \\pm \\sqrt{D}}{2a}:\\ x_1 = ${ex?.[0] ?? fmt(x1)},\\ x_2 = ${ex?.[1] ?? fmt(x2)}`,
    );
    explain.push(
      `x_1 + x_2 = -\\frac{b}{a} = ${fmt(-b / a)},\\quad x_1 x_2 = \\frac{c}{a} = ${fmt(c / a)}`,
    );
  } else {
    values.nLess = 0;
    issues.push(issue('note', 'quadNoRoots', { D }));
    explain.push(`D < 0:\\ \\text{корней нет}`);
  }

  // Vertex, least or greatest value.
  const xv = clean(-b / (2 * a));
  const yv = clean(c - (b * b) / (4 * a));
  values.xv = xv;
  values.yv = yv;
  if (a > 0) values.yMin = yv;
  else values.yMax = yv;
  explain.push(`x_в = -\\frac{b}{2a} = ${fmt(xv)},\\quad y_в = f(x_в) = ${fmt(yv)}`);
  const cand = [s.from, s.to, ...(xv > s.from && xv < s.to ? [xv] : [])].map(f);
  values.segMin = Math.min(...cand);
  values.segMax = Math.max(...cand);
  explain.push(
    `[${fmt(s.from)};\\ ${fmt(s.to)}]:\\ \\min = ${fmt(values.segMin)},\\ \\max = ${fmt(values.segMax)}`,
  );

  // f(x) = k.
  const lv = rootsOf(a, b, c - s.k);
  values.nLevel = lv.length;
  if (lv.length) {
    values.xl1 = lv[0]!;
    values.xl2 = lv[lv.length - 1]!;
  }
  explain.push(
    `f(x) = ${fmt(s.k)}:\\ ${lv.length ? `x = ${lv.map(fmt).join(';\\ ')}` : '\\varnothing'}`,
  );

  // Parameters where the roots merge (D = 0).
  values.cOne = clean((b * b) / (4 * a));
  if (a * c > 0) values.bOne = clean(2 * Math.sqrt(a * c));
  if (a > 0) values.cNone = Math.floor(values.cOne + 1e-9) + 1;
  explain.push(
    `D = 0 \\iff c = \\frac{b^2}{4a} = ${fmt(values.cOne)}${
      values.bOne !== undefined ? `,\\ b = \\pm 2\\sqrt{ac} = \\pm ${fmt(values.bOne)}` : ''
    }`,
  );
  return { values, issues, explain };
}

const eq = (x: number | undefined, y: number) =>
  x !== undefined && Number.isFinite(x) && Math.abs(x - y) <= 1e-3 * Math.max(1, Math.abs(y));

export const quadratic: KitLab<QuadState> = {
  code: 'quadratic',
  specId: 'М-03',
  stateSchema: quadStateSchema as z.ZodType<QuadState>,
  limits: {},
  defaultState: () => quadStateSchema.parse({}),
  fromPreset({ values: v, options: o }) {
    const raw: Record<string, unknown> = {};
    const a = v.a ?? 1;
    raw.a = a;
    if (v.m !== undefined || v.n !== undefined) {
      // Vertex form a(x − m)² + n.
      const m = v.m ?? 0;
      const n = v.n ?? 0;
      raw.b = clean(-2 * a * m);
      raw.c = clean(a * m * m + n);
    } else if (v.r1 !== undefined && v.r2 !== undefined) {
      // Factored form a(x − r₁)(x − r₂).
      raw.b = clean(-a * (v.r1 + v.r2));
      raw.c = clean(a * v.r1 * v.r2);
    } else {
      raw.b = v.b ?? 0;
      raw.c = v.c ?? 0;
    }
    for (const key of ['x0', 'k', 'p', 'from', 'to'] as const)
      if (v[key] !== undefined) raw[key] = v[key];
    if (o.formula === 'hide') raw.hideFormula = true;
    const parsed = quadStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : quadratic.defaultState();
  },
  solve: solveQuad,
  asks: QUAD_ASKS,
  mistake(s, askKey, answer) {
    const sol = solveQuad(s);
    if (isBlocked(sol.issues)) return null;
    const v = sol.values;
    const exp = v[askKey];
    if (exp === undefined || eq(answer, exp)) return null;
    const { a, b, c } = s;
    const D = v.D!;
    if (
      askKey === 'D' &&
      [b * b + 4 * a * c, b * b - a * c, b - 4 * a * c].some((w) => eq(answer, w))
    )
      return 'quadDiscriminant';
    if (askKey === 'x1' || askKey === 'x2') {
      const other = askKey === 'x1' ? v.x2 : v.x1;
      if (eq(other, answer)) return 'quadWhichRoot';
      const sq = Math.sqrt(Math.max(0, D));
      if ([(-b - sq) / a, (-b + sq) / a].some((w) => eq(answer, w))) return 'quadRootTwo';
      if ([(b - sq) / (2 * a), (b + sq) / (2 * a)].some((w) => eq(answer, w)))
        return 'quadRootSign';
    }
    if (askKey === 'sum' && eq(answer, b / a)) return 'quadVietaSign';
    if (askKey === 'prod' && eq(answer, -c / a)) return 'quadVietaSign';
    if (a !== 1 && askKey === 'sum' && eq(answer, -b)) return 'quadVietaA';
    if (a !== 1 && askKey === 'prod' && eq(answer, c)) return 'quadVietaA';
    if (askKey === 'xv' && eq(answer, b / (2 * a))) return 'quadVertexSign';
    if (askKey === 'xv' && eq(answer, -b / a)) return 'quadVertexTwo';
    if (['yv', 'yMin', 'yMax'].includes(askKey) && eq(answer, v.xv!)) return 'quadXY';
    if (askKey === 'xv' && eq(answer, v.yv!)) return 'quadXY';
    if (askKey === 'nRoots' && D === 0 && answer === 2) return 'quadDoubleRoot';
    if ((askKey === 'nRoots' || askKey === 'nLevel') && answer === 1 && exp === 2)
      return 'quadOneRoot';
    if (askKey === 'y' && s.x0 < 0 && eq(answer, -a * s.x0 * s.x0 + b * s.x0 + c))
      return 'quadSquareNeg';
    return null;
  },
  assumptions: ['labs.kit.assumptions.quadReal'],
};
