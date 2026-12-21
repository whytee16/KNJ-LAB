import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * М-02 «Линейная функция и системы уравнений» (lab specification, ADR-0017, ADR-0019).
 *
 * Two lines, each given as y = kx + b, as ax + by = c or through two points. The system is solved
 * exactly by Cramer's rule in rational numbers (decimals of the input become fractions), so the
 * answer is «x = 7/3», not 2,333. Parallel lines give «no solutions», coincident lines «infinitely
 * many». With a sign instead of «=» each line becomes a half-plane and the system of inequalities a
 * region on the plane; a test point Q shows whether it lies in it.
 */
export const LIN_LIMIT = 1_000_000;

const num = (min: number, max: number, def: number) => z.number().min(min).max(max).default(def);
const n = (def: number) => num(-LIN_LIMIT, LIN_LIMIT, def);

export const LIN_RELS = ['=', '<', '<=', '>', '>='] as const;
export type LinRel = (typeof LIN_RELS)[number];
export const LIN_MODES = ['slope', 'general', 'points'] as const;
export type LinMode = (typeof LIN_MODES)[number];

const lineSchema = (k: number, b: number) =>
  z
    .object({
      mode: z.enum(LIN_MODES).default('slope'),
      /** y = kx + b */
      k: n(k),
      b: n(b),
      /** ax + by = c (the field names say which coefficient: A, B, C). */
      A: n(-k),
      B: n(1),
      C: n(b),
      /** Through (x1; y1) and (x2; y2). */
      x1: n(0),
      y1: n(b),
      x2: n(1),
      y2: n(k + b),
      rel: z.enum(LIN_RELS).default('='),
    })
    .prefault({});

export const linStateSchema = z.object({
  l1: lineSchema(2, -1),
  l2: lineSchema(-1, 5),
  /** Point for y(x₀) on line 1. */
  x0: n(3),
  /** Test point Q for the system of inequalities. */
  qx: n(0),
  qy: n(0),
  hideFormula: z.boolean().default(false),
});
export type LinState = z.infer<typeof linStateSchema>;
export type LinLine = LinState['l1'];

// ---------- exact rationals (bigint), decimals of the input become fractions

export interface Q {
  n: bigint;
  d: bigint;
}
const bgcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
};
export const q = (nn: bigint, d: bigint = 1n): Q => {
  if (d === 0n) throw new Error('zero denominator');
  if (d < 0n) [nn, d] = [-nn, -d];
  const g = bgcd(nn, d) || 1n;
  return { n: nn / g, d: d / g };
};
/** 0,125 → 1/8 (input has at most 6 decimals). */
export const toQ = (x: number): Q => q(BigInt(Math.round(x * 1e6)), 1000000n);
const add = (a: Q, b: Q) => q(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Q, b: Q) => q(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Q, b: Q) => q(a.n * b.n, a.d * b.d);
const div = (a: Q, b: Q) => q(a.n * b.d, a.d * b.n);
const neg = (a: Q) => q(-a.n, a.d);
const isZero = (a: Q) => a.n === 0n;
export const qNum = (a: Q) => Number(a.n) / Number(a.d);

/** «3», «-\frac{7}{3}». */
export function qTex(a: Q): string {
  if (a.d === 1n) return String(a.n);
  const abs = a.n < 0n ? -a.n : a.n;
  return `${a.n < 0n ? '-' : ''}\\frac{${abs}}{${a.d}}`;
}
/** «3», «−7/3» for plain text. */
export function qText(a: Q): string {
  const s = a.d === 1n ? String(a.n) : `${a.n}/${a.d}`;
  return s.replace('-', '−');
}

// ---------- a line as ax + by = c

export interface LinGeneral {
  A: Q;
  B: Q;
  C: Q;
}

/**
 * The line as A·x + B·y (rel) C. For slope and points forms the orientation keeps the meaning
 * «y above the line» for > (B > 0, or A > 0 for a vertical line).
 */
export function lineGeneral(l: LinLine): LinGeneral | null {
  if (l.mode === 'slope') return { A: neg(toQ(l.k)), B: q(1n), C: toQ(l.b) };
  if (l.mode === 'general') return { A: toQ(l.A), B: toQ(l.B), C: toQ(l.C) };
  const [x1, y1, x2, y2] = [toQ(l.x1), toQ(l.y1), toQ(l.x2), toQ(l.y2)];
  let A = sub(y2, y1);
  let B = sub(x1, x2);
  if (isZero(A) && isZero(B)) return null;
  if (B.n < 0n || (isZero(B) && A.n < 0n)) [A, B] = [neg(A), neg(B)];
  return { A, B, C: add(mul(A, x1), mul(B, y1)) };
}

/** y = kx + b of a non-vertical line, else null. */
export function slopeOf(g: LinGeneral): { k: Q; b: Q } | null {
  if (isZero(g.B)) return null;
  return { k: neg(div(g.A, g.B)), b: div(g.C, g.B) };
}

const coef = (k: Q, body: string, first: boolean) => {
  if (isZero(k)) return '';
  const negative = k.n < 0n;
  const abs = negative ? neg(k) : k;
  const c = body && abs.n === 1n && abs.d === 1n ? '' : qTex(abs);
  const sign = negative ? '-' : first ? '' : '+';
  return `${first ? sign : ` ${sign} `}${c}${body}`;
};

const REL_TEX: Record<LinRel, string> = {
  '=': '=',
  '<': '<',
  '<=': '\\le',
  '>': '>',
  '>=': '\\ge',
};
const flip: Record<LinRel, LinRel> = { '=': '=', '<': '>', '<=': '>=', '>': '<', '>=': '<=' };

/** The line in school form: y = 2x − 1, x = 3, or (general mode) 2x + 3y = 6. */
export function lineTex(l: LinLine, g: LinGeneral, asEntered = true): string {
  if (asEntered && l.mode === 'general') {
    let s = coef(g.A, 'x', true);
    s += coef(g.B, 'y', !s);
    return `${s || '0'} ${REL_TEX[l.rel]} ${qTex(g.C)}`;
  }
  const sl = slopeOf(g);
  if (!sl) {
    // A·x rel C → x rel C/A (A > 0 after orientation for points; flip if A < 0).
    const rel = g.A.n < 0n ? flip[l.rel] : l.rel;
    return `x ${REL_TEX[rel]} ${qTex(div(g.C, g.A))}`;
  }
  // B·y rel C − A·x: dividing by B < 0 flips the sign.
  const rel = g.B.n < 0n ? flip[l.rel] : l.rel;
  let s = coef(sl.k, 'x', true);
  s += coef(sl.b, '', !s);
  return `y ${REL_TEX[rel]} ${s || '0'}`;
}

/** Does (x; y) satisfy A·x + B·y (rel) C? Equality with a small tolerance (exact input). */
export function satisfies(g: LinGeneral, rel: LinRel, x: number, y: number): boolean {
  const lhs = qNum(g.A) * x + qNum(g.B) * y;
  const c = qNum(g.C);
  const eps = 1e-9 * Math.max(1, Math.abs(c));
  switch (rel) {
    case '=':
      return Math.abs(lhs - c) <= eps;
    case '<':
      return lhs < c - eps;
    case '<=':
      return lhs <= c + eps;
    case '>':
      return lhs > c + eps;
    case '>=':
      return lhs >= c - eps;
  }
}

// ---------- the lab

const ask = (symbol: string, digits = 3): AskSpec => ({ symbol, unit: '1', digits });

export const LIN_ASKS: Record<string, AskSpec> = {
  y0: ask('y(x₀)'),
  zero1: ask('x₀'),
  k1: ask('k'),
  b1: ask('b'),
  k2: ask('k₂'),
  b2: ask('b₂'),
  x: ask('x'),
  y: ask('y'),
  sum: ask('x + y'),
  prod: ask('x·y'),
  det: ask('Δ'),
  nSol: ask('n', 0),
  aPar: ask('a'),
  cInf: ask('c'),
  inQ: ask('Q', 0),
};

/** Which readouts and marks a hidden ask conceals (the view hides the whole group). */
export const LIN_ASK_GROUPS: Record<string, string[]> = {
  line1: ['y0', 'zero1', 'k1', 'b1'],
  line2: ['k2', 'b2'],
  solution: ['x', 'y', 'sum', 'prod', 'det', 'nSol'],
  param: ['aPar', 'cInf'],
  region: ['inQ'],
};

export type LinRelation = 'one' | 'parallel' | 'same';

export interface LinSolved {
  g1: LinGeneral | null;
  g2: LinGeneral | null;
  relation: LinRelation | null;
  /** Exact solution of the system (both relations read as «=»). */
  x?: Q;
  y?: Q;
  /** The system of inequalities has points (only when some sign is not «=»). */
  regionEmpty?: boolean;
}

/** t = n·p for both lines on a common normal: the set of allowed t is an interval. */
function regionEmptyParallel(g1: LinGeneral, r1: LinRel, g2: LinGeneral, r2: LinRel): boolean {
  // g2 = λ·g1 (normal): λ from the non-zero coefficient.
  const lam = isZero(g1.A) ? div(g2.B, g1.B) : div(g2.A, g1.A);
  const c2 = div(g2.C, lam);
  const rel2 = lam.n < 0n ? flip[r2] : r2;
  let lo = -Infinity;
  let hi = Infinity;
  let loStrict = false;
  let hiStrict = false;
  for (const [c, r] of [
    [qNum(g1.C), r1],
    [qNum(c2), rel2],
  ] as const) {
    if (r === '=' || r === '<' || r === '<=')
      if (c < hi || (c === hi && r === '<')) [hi, hiStrict] = [c, r === '<'];
    if (r === '=' || r === '>' || r === '>=')
      if (c > lo || (c === lo && r === '>')) [lo, loStrict] = [c, r === '>'];
  }
  return lo > hi + 1e-12 || (Math.abs(lo - hi) <= 1e-12 && (loStrict || hiStrict));
}

export function analyseLines(s: LinState): LinSolved {
  const g1 = lineGeneral(s.l1);
  const g2 = lineGeneral(s.l2);
  if (!g1 || !g2) return { g1, g2, relation: null };
  const det = sub(mul(g1.A, g2.B), mul(g2.A, g1.B));
  const dx = sub(mul(g1.C, g2.B), mul(g2.C, g1.B));
  const dy = sub(mul(g1.A, g2.C), mul(g2.A, g1.C));
  const out: LinSolved = { g1, g2, relation: null };
  if (!isZero(det)) {
    out.relation = 'one';
    out.x = div(dx, det);
    out.y = div(dy, det);
  } else out.relation = isZero(dx) && isZero(dy) ? 'same' : 'parallel';
  if (s.l1.rel !== '=' || s.l2.rel !== '=')
    out.regionEmpty =
      out.relation === 'one' ? false : regionEmptyParallel(g1, s.l1.rel, g2, s.l2.rel);
  return out;
}

const degenerate = (l: LinLine) => (l.mode === 'general' ? l.A === 0 && l.B === 0 : false);
const samePoints = (l: LinLine) => l.mode === 'points' && l.x1 === l.x2 && l.y1 === l.y2;

export function solveLinear(s: LinState) {
  const values: Record<string, number> = {};
  const issues: Issue[] = [];
  const explain: string[] = [];
  ([1, 2] as const).forEach((i) => {
    const l = i === 1 ? s.l1 : s.l2;
    if (degenerate(l)) issues.push(issue('impossible', 'linDegenerate', { n: i, c: l.C }));
    if (samePoints(l)) issues.push(issue('impossible', 'linSamePoints', { n: i }));
  });
  if (isBlocked(issues)) return { values, issues, explain };

  const sol = analyseLines(s);
  const g1 = sol.g1!;
  const g2 = sol.g2!;
  explain.push(`(1)\\ ${lineTex(s.l1, g1)},\\quad (2)\\ ${lineTex(s.l2, g2)}`);

  // Line 1: through two points, slope, intercept, zero and y(x₀).
  const s1 = slopeOf(g1);
  if (s.l1.mode === 'points') {
    const dy = sub(toQ(s.l1.y2), toQ(s.l1.y1));
    const dxx = sub(toQ(s.l1.x2), toQ(s.l1.x1));
    if (s1)
      explain.push(
        `k = \\frac{y_2 - y_1}{x_2 - x_1} = \\frac{${qTex(dy)}}{${qTex(dxx)}} = ${qTex(s1.k)},\\quad b = y_1 - k x_1 = ${qTex(s1.b)}`,
      );
  }
  if (s1) {
    values.k1 = qNum(s1.k);
    values.b1 = qNum(s1.b);
    values.y0 = qNum(add(mul(s1.k, toQ(s.x0)), s1.b));
    explain.push(
      `y(${qTex(toQ(s.x0))}) = ${qTex(s1.k)} \\cdot ${qTex(toQ(s.x0))} ${s1.b.n < 0n ? '-' : '+'} ${qTex(s1.b.n < 0n ? neg(s1.b) : s1.b)} = ${qTex(add(mul(s1.k, toQ(s.x0)), s1.b))}`,
    );
    if (!isZero(s1.k)) {
      const z0 = neg(div(s1.b, s1.k));
      values.zero1 = qNum(z0);
      explain.push(`y = 0:\\ x = -\\frac{b}{k} = ${qTex(z0)}`);
    }
  } else issues.push(issue('note', 'linVertical', { n: 1, c: qNum(div(g1.C, g1.A)) }));
  const s2 = slopeOf(g2);
  if (s2) {
    values.k2 = qNum(s2.k);
    values.b2 = qNum(s2.b);
  } else issues.push(issue('note', 'linVertical', { n: 2, c: qNum(div(g2.C, g2.A)) }));

  // The system by Cramer's rule.
  const det = sub(mul(g1.A, g2.B), mul(g2.A, g1.B));
  const dx = sub(mul(g1.C, g2.B), mul(g2.C, g1.B));
  const dy = sub(mul(g1.A, g2.C), mul(g2.A, g1.C));
  values.det = qNum(det);
  explain.push(
    `\\Delta = a_1 b_2 - a_2 b_1 = ${qTex(det)},\\quad \\Delta_x = c_1 b_2 - c_2 b_1 = ${qTex(dx)},\\quad \\Delta_y = a_1 c_2 - a_2 c_1 = ${qTex(dy)}`,
  );
  if (sol.relation === 'one') {
    const [x, y] = [sol.x!, sol.y!];
    Object.assign(values, {
      x: qNum(x),
      y: qNum(y),
      sum: qNum(add(x, y)),
      prod: qNum(mul(x, y)),
      nSol: 1,
    });
    explain.push(
      `x = \\frac{\\Delta_x}{\\Delta} = ${qTex(x)},\\quad y = \\frac{\\Delta_y}{\\Delta} = ${qTex(y)}`,
    );
  } else if (sol.relation === 'parallel') {
    values.nSol = 0;
    issues.push(issue('note', 'linParallel'));
    explain.push(`\\Delta = 0,\\ \\Delta_x \\ne 0 \\text{ или } \\Delta_y \\ne 0:\\ \\varnothing`);
  } else {
    issues.push(issue('note', 'linSame'));
    explain.push(`\\Delta = \\Delta_x = \\Delta_y = 0:\\ \\text{решений бесконечно много}`);
  }

  // Parameter of line 2: its first coefficient making the lines parallel, and c for «same».
  if (s.l2.mode === 'slope' && s1) values.aPar = values.k1!;
  if (s.l2.mode === 'general' && !isZero(g1.B)) {
    values.aPar = qNum(div(mul(g1.A, g2.B), g1.B));
    values.cInf = qNum(div(mul(g1.C, g2.B), g1.B));
    explain.push(
      `\\frac{a}{${qTex(g1.A)}} = \\frac{${qTex(g2.B)}}{${qTex(g1.B)}}:\\ a = ${qTex(div(mul(g1.A, g2.B), g1.B))},\\quad c = ${qTex(div(mul(g1.C, g2.B), g1.B))}`,
    );
  }

  // The system of inequalities.
  if (sol.regionEmpty !== undefined) {
    const inside =
      satisfies(g1, s.l1.rel, s.qx, s.qy) && satisfies(g2, s.l2.rel, s.qx, s.qy) ? 1 : 0;
    values.inQ = inside;
    if (sol.regionEmpty) issues.push(issue('note', 'linRegionEmpty'));
    explain.push(
      `Q(${qTex(toQ(s.qx))};\\ ${qTex(toQ(s.qy))}):\\ ${inside ? '\\text{подходит обоим неравенствам}' : '\\text{не подходит}'}`,
    );
  }
  return { values, issues, explain };
}

const eq = (x: number | undefined, y: number) =>
  x !== undefined && Number.isFinite(x) && Math.abs(x - y) <= 1e-3 * Math.max(1, Math.abs(y));

const pick = (v: Record<string, number>, key: string) => v[key];

export const linear: KitLab<LinState> = {
  code: 'linear',
  specId: 'М-02',
  stateSchema: linStateSchema as z.ZodType<LinState>,
  limits: {},
  defaultState: () => linStateSchema.parse({}),
  fromPreset({ values: v, options: o }) {
    const line = (i: 1 | 2) => {
      const raw: Record<string, unknown> = {};
      const key = (name: string) => pick(v, `${name}${i}`);
      if (key('A') !== undefined || key('B') !== undefined || key('C') !== undefined) {
        raw.mode = 'general';
        raw.A = key('A') ?? 0;
        raw.B = key('B') ?? 0;
        raw.C = key('C') ?? 0;
      } else if (i === 1 && v.x1 !== undefined && v.x2 !== undefined) {
        raw.mode = 'points';
        Object.assign(raw, { x1: v.x1, y1: v.y1 ?? 0, x2: v.x2, y2: v.y2 ?? 0 });
      } else {
        raw.mode = 'slope';
        raw.k = key('k') ?? (i === 1 ? 1 : -1);
        raw.b = key('b') ?? 0;
      }
      const rel = o[`rel${i}`];
      if (typeof rel === 'string' && (LIN_RELS as readonly string[]).includes(rel)) raw.rel = rel;
      return raw;
    };
    const raw: Record<string, unknown> = { l1: line(1), l2: line(2) };
    for (const key of ['x0', 'qx', 'qy'] as const) if (v[key] !== undefined) raw[key] = v[key];
    if (o.formula === 'hide') raw.hideFormula = true;
    const parsed = linStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : linear.defaultState();
  },
  solve: solveLinear,
  asks: LIN_ASKS,
  mistake(s, askKey, answer) {
    const sol = solveLinear(s);
    if (isBlocked(sol.issues)) return null;
    const v = sol.values;
    const exp = v[askKey];
    if (exp === undefined || eq(answer, exp)) return null;
    if (askKey === 'nSol' && answer === 2) return 'linTwoSolutions';
    if (askKey === 'k1' && s.l1.mode === 'points') {
      const dy = s.l1.y2 - s.l1.y1;
      const dx = s.l1.x2 - s.l1.x1;
      if (dy !== 0 && eq(answer, dx / dy)) return 'linSlopeInverse';
      if (eq(answer, -exp)) return 'linSlopeSign';
    }
    if (
      askKey === 'k1' &&
      s.l1.mode === 'general' &&
      (eq(answer, s.l1.A) || eq(answer, s.l1.A / s.l1.B))
    )
      return 'linGeneralK';
    if ((askKey === 'b1' || askKey === 'b2') && eq(answer, -exp)) return 'linInterceptSign';
    if (askKey === 'k1' && v.b1 !== undefined && eq(answer, v.b1)) return 'linKB';
    if (askKey === 'b1' && v.k1 !== undefined && eq(answer, v.k1)) return 'linKB';
    if (askKey === 'zero1') {
      if (eq(answer, -exp)) return 'linZeroSign';
      if (v.b1 !== undefined && eq(answer, v.b1)) return 'linZeroIntercept';
    }
    if (askKey === 'x' && v.y !== undefined && eq(answer, v.y)) return 'linSwapXY';
    if (askKey === 'y' && v.x !== undefined && eq(answer, v.x)) return 'linSwapXY';
    if ((askKey === 'x' || askKey === 'y') && exp !== 0 && v.det !== undefined) {
      const top = exp * v.det;
      if (top !== 0 && eq(answer, v.det / top)) return 'linCramerInverse';
    }
    if (askKey === 'y0' && v.k1 !== undefined && v.k1 !== 0 && v.b1 !== undefined) {
      if (eq(answer, (s.x0 - v.b1) / v.k1)) return 'linValueInverse';
      if (eq(answer, v.k1 * s.x0 - v.b1)) return 'linInterceptSign';
    }
    return null;
  },
  assumptions: ['labs.kit.assumptions.linExact'],
};
