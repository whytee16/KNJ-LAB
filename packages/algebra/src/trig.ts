import { exactForm } from '@knj/geometry';
import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * М-04 «Тригонометрическая окружность» (lab specification, ADR-0017, ADR-0019).
 *
 * One state holds three things a student works with on the unit circle:
 * - a point P at the angle α (sin, cos, tg, ctg, the quarter, the reference angle);
 * - an equation or inequality f(kx) ∨ a on a segment of x (all roots, how many, their sum, the
 *   length of the solution set, integer solutions when x is in radians);
 * - a Ferris wheel: the height of a cabin h(t) = H − R·cos(2πt/T) is the same cosine.
 * Angles are kept in degrees; «rad» only changes what the student sees and how integers are read.
 */
export const TRIG_FNS = ['sin', 'cos', 'tg', 'ctg'] as const;
export const TRIG_OPS = ['eq', 'gt', 'ge', 'lt', 'le'] as const;
/** Segment ends: [a; b], (a; b), (a; b], [a; b). */
export const TRIG_ENDS = ['closed', 'open', 'leftOpen', 'rightOpen'] as const;
export const TRIG_SCENES = ['circle', 'wheel'] as const;
export type TrigFn = (typeof TRIG_FNS)[number];
export type TrigOp = (typeof TRIG_OPS)[number];
export type TrigEnds = (typeof TRIG_ENDS)[number];

export const TRIG_ANGLE_MAX = 1440;
export const TRIG_A_MAX = 10;
export const TRIG_K_MAX = 6;

export const trigStateSchema = z.object({
  angle: z.number().min(-TRIG_ANGLE_MAX).max(TRIG_ANGLE_MAX).default(30),
  unit: z.enum(['deg', 'rad']).default('deg'),
  fn: z.enum(TRIG_FNS).default('sin'),
  op: z.enum(TRIG_OPS).default('eq'),
  a: z.number().min(-TRIG_A_MAX).max(TRIG_A_MAX).default(0.5),
  k: z.number().int().min(1).max(TRIG_K_MAX).default(1),
  from: z.number().min(-TRIG_ANGLE_MAX).max(TRIG_ANGLE_MAX).default(0),
  to: z.number().min(-TRIG_ANGLE_MAX).max(TRIG_ANGLE_MAX).default(360),
  ends: z.enum(TRIG_ENDS).default('closed'),
  scene: z.enum(TRIG_SCENES).default('circle'),
  /** Ferris wheel: radius, height of the hub, period, the moment and the height asked about. */
  R: z.number().min(1).max(100).default(20),
  H: z.number().min(0).max(200).default(22),
  T: z.number().min(5).max(3600).default(60),
  t: z.number().min(0).max(36000).default(0),
  level: z.number().min(0).max(300).default(30),
});
export type TrigState = z.infer<typeof trigStateSchema>;

const EPS = 1e-9;
const RAD = Math.PI / 180;
/** Rounds away float noise: sin 180° is 0, sin 30° is 0,5. */
const clean = (x: number) => {
  const r = Math.round(x * 1e12) / 1e12;
  return Object.is(r, -0) ? 0 : r;
};
const mod = (x: number, m: number) => ((x % m) + m) % m;
const onMultiple = (x: number, m: number) => {
  const r = mod(x, m);
  return r < 1e-9 || m - r < 1e-9;
};

export function sinDeg(d: number): number {
  return onMultiple(d, 180) ? 0 : clean(Math.sin(d * RAD));
}
export function cosDeg(d: number): number {
  return onMultiple(d - 90, 180) ? 0 : clean(Math.cos(d * RAD));
}
/** tg and ctg; undefined where the cosine (sine) is zero. */
export function trigAt(fn: TrigFn, d: number): number | undefined {
  const s = sinDeg(d);
  const c = cosDeg(d);
  if (fn === 'sin') return s;
  if (fn === 'cos') return c;
  if (fn === 'tg') return c === 0 ? undefined : clean(s / c);
  return s === 0 ? undefined : clean(c / s);
}

/** The principal value (arcsin, arccos, arctg, arcctg) in degrees, if a is in the range. */
export function principal(fn: TrigFn, a: number): number | undefined {
  if ((fn === 'sin' || fn === 'cos') && Math.abs(a) > 1 + EPS) return undefined;
  const c = Math.max(-1, Math.min(1, a));
  if (fn === 'sin') return clean(Math.asin(c) / RAD);
  if (fn === 'cos') return clean(Math.acos(c) / RAD);
  if (fn === 'tg') return clean(Math.atan(a) / RAD);
  return clean(90 - Math.atan(a) / RAD);
}

/** Period of f in degrees. */
const periodOf = (fn: TrigFn) => (fn === 'sin' || fn === 'cos' ? 360 : 180);

/** Base solutions θ of f(θ) = a in one period (the series are θ + period·n). */
export function seriesBases(fn: TrigFn, a: number): number[] {
  const p = principal(fn, a);
  if (p === undefined) return [];
  if (fn === 'sin') return Math.abs(Math.abs(a) - 1) < EPS ? [p] : [p, clean(180 - p)];
  if (fn === 'cos') return Math.abs(Math.abs(a) - 1) < EPS ? [p] : [p, clean(-p)];
  return [p];
}

const inSegment = (x: number, from: number, to: number, ends: TrigEnds) => {
  const leftIn = ends === 'closed' || ends === 'rightOpen';
  const rightIn = ends === 'closed' || ends === 'leftOpen';
  const l = leftIn ? x >= from - 1e-7 : x > from + 1e-7;
  const r = rightIn ? x <= to + 1e-7 : x < to - 1e-7;
  return l && r;
};

/** All x on the segment with f(kx) = a, ascending. */
export function rootsOn(
  fn: TrigFn,
  a: number,
  k: number,
  from: number,
  to: number,
  ends: TrigEnds = 'closed',
): number[] {
  const per = periodOf(fn);
  const out: number[] = [];
  for (const b of seriesBases(fn, a)) {
    const n0 = Math.floor((k * from - b) / per) - 1;
    const n1 = Math.ceil((k * to - b) / per) + 1;
    for (let n = n0; n <= n1; n++) {
      const x = clean((b + per * n) / k);
      if (inSegment(x, from, to, ends)) out.push(x);
    }
  }
  out.sort((p, q) => p - q);
  return out.filter((x, i) => i === 0 || x - out[i - 1]! > 1e-7);
}

/** Points of the segment where f(kx) is undefined (tg, ctg). */
function polesOn(fn: TrigFn, k: number, from: number, to: number): number[] {
  if (fn === 'sin' || fn === 'cos') return [];
  const b = fn === 'tg' ? 90 : 0;
  const out: number[] = [];
  for (let n = Math.floor((k * from - b) / 180) - 1; n <= Math.ceil((k * to - b) / 180) + 1; n++) {
    const x = clean((b + 180 * n) / k);
    if (x >= from - 1e-7 && x <= to + 1e-7) out.push(x);
  }
  return out;
}

const holds = (v: number, op: TrigOp, a: number) =>
  op === 'gt'
    ? v > a + EPS
    : op === 'ge'
      ? v >= a - EPS
      : op === 'lt'
        ? v < a - EPS
        : op === 'le'
          ? v <= a + EPS
          : Math.abs(v - a) <= EPS;

export interface TrigSet {
  /** Intervals [x1, x2] where the inequality holds (ends not marked: lengths do not need them). */
  intervals: [number, number][];
  /** Isolated solutions (sin x ≥ 1 is a set of points). */
  points: number[];
}

/** Solution set of f(kx) ∨ a on the segment (for «eq» the roots are the points). */
export function solveOn(s: TrigState): TrigSet {
  const { fn, op, a, k, from, to, ends } = s;
  const roots = rootsOn(fn, a, k, from, to, 'closed');
  if (op === 'eq') return { intervals: [], points: rootsOn(fn, a, k, from, to, ends) };
  const cuts = [from, to, ...roots, ...polesOn(fn, k, from, to)]
    .filter((x) => x >= from - 1e-7 && x <= to + 1e-7)
    .sort((p, q) => p - q)
    .filter((x, i, arr) => i === 0 || x - arr[i - 1]! > 1e-7);
  const intervals: [number, number][] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const l = cuts[i]!;
    const r = cuts[i + 1]!;
    const v = trigAt(fn, (k * (l + r)) / 2);
    if (v === undefined || !holds(v, op, a)) continue;
    const last = intervals[intervals.length - 1];
    if (last && Math.abs(last[1] - l) < 1e-7 && trigAt(fn, k * l) !== undefined) last[1] = r;
    else intervals.push([l, r]);
  }
  // Non-strict inequalities hold at roots that are not inside an interval: sin x ≥ 1.
  const points =
    op === 'ge' || op === 'le'
      ? roots.filter(
          (x) =>
            inSegment(x, from, to, ends) &&
            !intervals.some(([l, r]) => x >= l - 1e-7 && x <= r + 1e-7),
        )
      : [];
  return { intervals, points };
}

/** Integers x (radians) on the segment that satisfy the relation. */
export function integerSolutions(s: TrigState): number[] {
  const lo = Math.ceil(s.from * RAD - 1e-9);
  const hi = Math.floor(s.to * RAD + 1e-9);
  const out: number[] = [];
  for (let n = lo; n <= hi && out.length < 1000; n++) {
    if (!inSegment(n / RAD, s.from, s.to, s.ends)) continue;
    const v = trigAt(s.fn, (s.k * n) / RAD);
    if (v !== undefined && holds(v, s.op, s.a)) out.push(n);
  }
  return out;
}

/** Quarter of the angle: 1…4, or 0 on an axis. */
export function quarterOf(d: number): number {
  const r = mod(d, 360);
  return onMultiple(r, 90) ? 0 : Math.floor(r / 90) + 1;
}
/** Reference angle: the acute angle to the x axis. */
export function baseAngle(d: number): number {
  const r = mod(d, 180);
  return clean(r <= 90 ? r : 180 - r);
}

/** Height of the cabin: at t = 0 it is at the bottom, the wheel turns at a constant rate. */
export function wheelHeight(s: Pick<TrigState, 'R' | 'H' | 'T'>, t: number): number {
  return clean(s.H - s.R * Math.cos((2 * Math.PI * t) / s.T));
}

// ---------- TeX helpers

const num = (x: number, d = 3) => {
  const r = Number(x.toFixed(d));
  return String(Object.is(r, -0) ? 0 : r).replace('.', '{,}');
};
/** Exact value when it is short (√3/2, −1), else a decimal. */
export function exactTex(x: number): string {
  const e = exactForm(x);
  return e && !e.tex.includes('\\pi') ? e.tex : num(x);
}
const deg = (x: number) => `${num(x, 2)}^\\circ`;
/** α as a multiple of π: π/6, 7π/6, −π/2. */
export function piTex(degrees: number): string {
  if (Math.abs(degrees) < EPS) return '0';
  const e = exactForm(degrees / 180);
  if (!e || e.tex.includes('\\sqrt') || e.tex.includes('\\pi')) return `${num(degrees * RAD)}`;
  const m = /^(-?)(?:\\frac\{(\d+)\}\{(\d+)\}|(\d+))$/.exec(e.tex);
  if (!m) return `${num(degrees * RAD)}`;
  const [, sign, p, q, whole] = m;
  if (whole !== undefined) return `${sign}${whole === '1' ? '' : whole}\\pi`;
  return `${sign}\\frac{${p === '1' ? '' : p}\\pi}{${q}}`;
}
const FN_TEX: Record<TrigFn, string> = {
  sin: '\\sin',
  cos: '\\cos',
  tg: '\\operatorname{tg}',
  ctg: '\\operatorname{ctg}',
};
const ARC_TEX: Record<TrigFn, string> = {
  sin: '\\arcsin',
  cos: '\\arccos',
  tg: '\\operatorname{arctg}',
  ctg: '\\operatorname{arcctg}',
};
const OP_TEX: Record<TrigOp, string> = { eq: '=', gt: '>', ge: '\\ge', lt: '<', le: '\\le' };
const BR: Record<TrigEnds, [string, string]> = {
  closed: ['[', ']'],
  open: ['(', ')'],
  leftOpen: ['(', ']'],
  rightOpen: ['[', ')'],
};

// ---------- the lab

const ask = (symbol: string, unit: AskSpec['unit'] = '1', digits = 3): AskSpec => ({
  symbol,
  unit,
  digits,
});

export const TRIG_ASKS: Record<string, AskSpec> = {
  sin: ask('sin α'),
  cos: ask('cos α'),
  tg: ask('tg α'),
  ctg: ask('ctg α'),
  rad: ask('α', 'rad'),
  radPi: ask('α/π'),
  quarter: ask('№', '1', 0),
  base: ask('α₀', 'deg', 2),
  arc: ask('arc a', 'deg', 2),
  nRoots: ask('n', '1', 0),
  x1: ask('x₁', 'deg', 2),
  xN: ask('xₙ', 'deg', 2),
  sumRoots: ask('Σx', 'deg', 2),
  length: ask('ℓ', 'deg', 2),
  lengthPi: ask('ℓ/π'),
  points: ask('n', '1', 0),
  ints: ask('N', '1', 0),
  h: ask('h', 'm', 2),
  hMax: ask('h_max', 'm', 2),
  hMin: ask('h_min', 'm', 2),
  tAbove: ask('t', 's', 2),
  v: ask('v', 'm/s', 3),
};

const pick = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  list.includes(v as T) ? (v as T) : undefined;

export const trig: KitLab<TrigState> = {
  code: 'trig',
  specId: 'М-04',
  stateSchema: trigStateSchema as z.ZodType<TrigState>,
  limits: {},
  defaultState: () => trigStateSchema.parse({}),
  fromPreset({ values: v, options: o }) {
    const raw: Record<string, unknown> = { ...trigStateSchema.parse({}) };
    for (const key of ['angle', 'a', 'k', 'from', 'to', 'R', 'H', 'T', 't', 'level'] as const)
      if (v[key] !== undefined) raw[key] = v[key];
    // Angles given as multiples of π: 7π/6 → anglePi = 7/6.
    if (v.anglePi !== undefined) raw.angle = v.anglePi * 180;
    if (v.fromPi !== undefined) raw.from = v.fromPi * 180;
    if (v.toPi !== undefined) raw.to = v.toPi * 180;
    if (pick(TRIG_FNS, o.fn)) raw.fn = o.fn;
    if (pick(TRIG_OPS, o.op)) raw.op = o.op;
    if (pick(TRIG_ENDS, o.ends)) raw.ends = o.ends;
    if (pick(TRIG_SCENES, o.scene)) raw.scene = o.scene;
    if (o.unit === 'rad' || o.unit === 'deg') raw.unit = o.unit;
    // A task about a point on the circle places it; an equation task starts at 0.
    if (v.angle === undefined && v.anglePi === undefined) raw.angle = 0;
    const parsed = trigStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : trigStateSchema.parse({});
  },
  solve(s) {
    const issues: Issue[] = [];
    const explain: string[] = [];
    const values: Record<string, number> = {};
    if (s.from > s.to + EPS)
      issues.push(issue('impossible', 'trigSegment', { from: s.from, to: s.to }));
    if (s.scene === 'wheel' && s.H < s.R - EPS)
      issues.push(issue('impossible', 'wheelUnderground', { R: s.R, H: s.H }));
    if (isBlocked(issues)) return { values, issues, explain };

    // The point P.
    const al = s.angle;
    const sin = sinDeg(al);
    const cos = cosDeg(al);
    const tg = trigAt('tg', al);
    const ctg = trigAt('ctg', al);
    Object.assign(values, {
      sin,
      cos,
      rad: clean(al * RAD),
      radPi: clean(al / 180),
      quarter: quarterOf(al),
      base: baseAngle(al),
    });
    if (tg !== undefined) values.tg = tg;
    if (ctg !== undefined) values.ctg = ctg;
    if (tg === undefined) issues.push(issue('note', 'trigUndefined', { fn: 'tg', angle: al }));
    if (ctg === undefined) issues.push(issue('note', 'trigUndefined', { fn: 'ctg', angle: al }));
    explain.push(`\\alpha = ${deg(al)} = ${piTex(al)}`);
    explain.push(`P(\\cos\\alpha;\\ \\sin\\alpha) = (${exactTex(cos)};\\ ${exactTex(sin)})`);
    explain.push(
      tg === undefined
        ? `\\operatorname{tg}\\alpha = \\frac{\\sin\\alpha}{\\cos\\alpha},\\ \\cos\\alpha = 0`
        : `\\operatorname{tg}\\alpha = \\frac{\\sin\\alpha}{\\cos\\alpha} = ${exactTex(tg)}`,
    );
    if (ctg !== undefined)
      explain.push(
        `\\operatorname{ctg}\\alpha = \\frac{1}{\\operatorname{tg}\\alpha} = ${exactTex(ctg)}`,
      );

    // The equation or inequality.
    const { fn, op, a, k } = s;
    const kx = k === 1 ? 'x' : `${k}x`;
    const p = principal(fn, a);
    if (p === undefined) issues.push(issue('note', 'trigBeyond', { fn, a }));
    else values.arc = p;
    const [lb, rb] = BR[s.ends];
    const seg = `x \\in ${lb}${deg(s.from)};\\ ${deg(s.to)}${rb}`;
    explain.push(`${FN_TEX[fn]} ${kx} ${OP_TEX[op]} ${exactTex(a)},\\quad ${seg}`);
    if (p !== undefined) {
      const per = periodOf(fn);
      const series = seriesBases(fn, a)
        .map((b) => `${kx} = ${deg(b)} + ${per}^\\circ n`)
        .join(',\\quad ');
      explain.push(`${ARC_TEX[fn]} ${exactTex(a)} = ${deg(p)};\\quad ${series}`);
    }
    const set = solveOn(s);
    if (op === 'eq') {
      const r = set.points;
      values.nRoots = r.length;
      if (r.length) {
        values.x1 = r[0]!;
        values.xN = r[r.length - 1]!;
        values.sumRoots = clean(r.reduce((x, y) => x + y, 0));
      }
      explain.push(
        r.length
          ? `x = ${r.slice(0, 12).map(deg).join(';\\ ')}${r.length > 12 ? ';\\ \\ldots' : ''};\\quad n = ${r.length}`
          : `n = 0`,
      );
    } else {
      const len = clean(set.intervals.reduce((x, [l, r]) => x + r - l, 0));
      values.length = len;
      values.lengthPi = clean(len / 180);
      values.points = set.points.length;
      explain.push(
        set.intervals.length
          ? `${set.intervals.map(([l, r]) => `[${deg(l)};\\ ${deg(r)}]`).join(' \\cup ')},\\quad \\ell = ${deg(len)} = ${piTex(len)}`
          : `\\ell = 0`,
      );
    }
    if (s.unit === 'rad') {
      const ints = integerSolutions(s);
      values.ints = ints.length;
      explain.push(`x \\in \\mathbb{Z}:\\ ${ints.length ? ints.join(';\\ ') : '\\varnothing'}`);
    }

    // The Ferris wheel.
    if (s.scene === 'wheel') {
      const c = (s.H - s.level) / s.R;
      const frac = c >= 1 ? 1 : c <= -1 ? 0 : 1 - Math.acos(c) / Math.PI;
      Object.assign(values, {
        h: wheelHeight(s, s.t),
        hMax: clean(s.H + s.R),
        hMin: clean(s.H - s.R),
        tAbove: clean(s.T * frac),
        v: clean((2 * Math.PI * s.R) / s.T),
      });
      explain.push(
        `h = H - R\\cos\\frac{2\\pi t}{T} = ${num(s.H)} - ${num(s.R)}\\cos\\frac{2\\pi\\cdot ${num(s.t)}}{${num(s.T)}} = ${num(values.h!)}`,
      );
      explain.push(
        `h > ${num(s.level)}:\\ \\cos\\varphi < ${num(c)},\\quad t = ${num(values.tAbove!)}`,
      );
    }
    return { values, issues, explain };
  },
  asks: TRIG_ASKS,
  mistake(s, askKey, answer) {
    const sol = trig.solve(s);
    if (isBlocked(sol.issues)) return null;
    const v = sol.values;
    const exp = v[askKey];
    if (exp === undefined) return null;
    const eq = (x: number | undefined, y: number) =>
      x !== undefined && Math.abs(x - y) <= 1e-3 * Math.max(1, Math.abs(y));
    if (eq(answer, exp)) return null;
    const other: Record<string, string> = { sin: 'cos', cos: 'sin', tg: 'ctg', ctg: 'tg' };
    if (other[askKey]) {
      if (eq(v[other[askKey]!], answer))
        return askKey === 'sin' || askKey === 'cos' ? 'trigSinCos' : 'trigTgCtg';
      if (eq(-exp, answer)) return 'trigSign';
      // Degrees typed into a calculator set to radians.
      const r = s.angle;
      const slip = { sin: Math.sin(r), cos: Math.cos(r), tg: Math.tan(r), ctg: 1 / Math.tan(r) }[
        askKey as TrigFn
      ];
      if (eq(slip, answer)) return 'trigDegRad';
      return null;
    }
    if (askKey === 'radPi' && eq(v.rad, answer)) return 'trigPiCoef';
    if (askKey === 'nRoots') {
      if (answer === 1 && exp > 1) return 'trigOnlyPrincipal';
      const closed = rootsOn(s.fn, s.a, s.k, s.from, s.to, 'closed').length;
      if (eq(closed, answer)) return 'trigEnds';
      const onePeriod = rootsOn(
        s.fn,
        s.a,
        s.k,
        s.from,
        s.from + periodOf(s.fn),
        'rightOpen',
      ).length;
      if (eq(onePeriod, answer)) return 'trigOnePeriod';
      return null;
    }
    if ((askKey === 'x1' || askKey === 'xN' || askKey === 'sumRoots') && eq(v.arc, answer))
      return 'trigBranch';
    if (askKey === 'length' && eq(s.to - s.from - exp, answer)) return 'trigComplement';
    if (askKey === 'lengthPi' && eq((s.to - s.from) / 180 - exp, answer)) return 'trigComplement';
    return null;
  },
  assumptions: ['labs.kit.assumptions.trigUnit', 'labs.kit.assumptions.wheelUniform'],
};
