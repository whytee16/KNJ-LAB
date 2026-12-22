import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * М-14 «Текстовые задачи» (ADR-0017, ADR-0019): the situation of a word problem as a model the
 * student can watch. Four scenes:
 * - motion: towards each other, apart, a chase, a boat on a river (a road and x(t));
 * - work: two pipes or teams, filling and draining, one starts alone (a tank and the done part);
 * - mixture: two solutions or alloys, evaporation, how much water or pure substance gives a target;
 * - percent: successive changes, a deposit (simple or compound), the price before a change.
 * Only forward quantities are computed: the task gives the numbers, the lab shows what follows.
 */
export const WORD_LIMIT = 1_000_000;
const n = (def: number, min = 0, max = WORD_LIMIT) => z.number().min(min).max(max).default(def);

export const WORD_SCENES = ['motion', 'work', 'mixture', 'percent'] as const;
export type WordScene = (typeof WORD_SCENES)[number];
export const MOTION_MODES = ['towards', 'apart', 'chase', 'river'] as const;
export type MotionMode = (typeof MOTION_MODES)[number];

export const wordStateSchema = z.object({
  scene: z.enum(WORD_SCENES).default('motion'),
  motion: z
    .object({
      mode: z.enum(MOTION_MODES).default('towards'),
      /** Distance AB (towards, apart, river) or the head start of the first (chase), km. */
      s: n(240),
      /** Speeds, km/h; on a river v1 is the boat's own speed. */
      v1: n(60),
      v2: n(80),
      /** The second starts this many hours after the first. */
      delay: n(0),
      /** Speed of the current, km/h. */
      u: n(3),
      /** Moment shown on the road, h. */
      t: n(1),
    })
    .prefault({}),
  work: z
    .object({
      /** times: each alone does the whole job in a and b hours; rates: a and b units per hour. */
      mode: z.enum(['times', 'rates']).default('times'),
      a: n(6),
      b: n(3),
      /** The second pipe drains instead of filling. */
      drain: z.boolean().default(false),
      /** The first works alone for this many hours before the second joins. */
      head: n(0),
      /** Size of the job in rates mode (units). */
      job: n(60),
      t: n(1),
    })
    .prefault({}),
  mixture: z
    .object({
      m1: n(4),
      p1: n(30, 0, 100),
      m2: n(1),
      p2: n(0, 0, 100),
      /** Water evaporated from the mixture. */
      evap: n(0),
      /** Target concentration, %, for «how much to add». */
      target: n(20, 0, 100),
    })
    .prefault({}),
  percent: z
    .object({
      mode: z.enum(['chain', 'deposit', 'reverse']).default('chain'),
      /** Starting amount (chain, deposit) or the amount after the change (reverse). */
      c: n(1000),
      /** Changes in %, signed: +20 — up by 20 %, −20 — down by 20 % (p2 = 0: one change). */
      p1: n(20, -100, 1000),
      p2: n(0, -100, 1000),
      years: z.number().int().min(1).max(50).default(1),
      compound: z.boolean().default(true),
    })
    .prefault({}),
});
export type WordState = z.infer<typeof wordStateSchema>;

const L: AskSpec = { unit: '1', symbol: '', digits: 3 };
const ask = (symbol: string, unit: AskSpec['unit'] = '1', digits = 3): AskSpec => ({
  ...L,
  symbol,
  unit,
  digits,
});

/** Quantities a task can ask (units are the task's own: km, h, kg, tg). */
export const WORD_ASKS: Record<string, AskSpec> = {
  tMeet: ask('t'),
  xMeet: ask('x'),
  vRel: ask('v'),
  dist: ask('d'),
  tCatch: ask('t'),
  xCatch: ask('x'),
  vDown: ask('v↓'),
  vUp: ask('v↑'),
  tDown: ask('t↓'),
  tUp: ask('t↑'),
  tRound: ask('t'),
  vAvg: ask('v_ср'),
  tJoint: ask('t'),
  tRest: ask('t'),
  tTotal: ask('t'),
  rJoint: ask('r'),
  part1: ask('%', '%'),
  done: ask('%', '%'),
  substance: ask('m_в'),
  mass: ask('m'),
  q: ask('%', '%'),
  addWater: ask('m_воды'),
  evapNeed: ask('m_воды'),
  addPure: ask('m_в'),
  c1: ask('c₁'),
  c2: ask('c₂'),
  total: ask('%', '%'),
  final: ask('S'),
  interest: ask('ΔS'),
  base: ask('c₀'),
};

/** Which readouts a hidden ask conceals: the whole scene's results. */
export const WORD_ASK_SCENE: Record<string, WordScene> = Object.fromEntries(
  Object.keys(WORD_ASKS).map((k) => [
    k,
    ['tJoint', 'tRest', 'tTotal', 'rJoint', 'part1', 'done'].includes(k)
      ? 'work'
      : ['substance', 'mass', 'q', 'addWater', 'evapNeed', 'addPure'].includes(k)
        ? 'mixture'
        : ['c1', 'c2', 'total', 'final', 'interest', 'base'].includes(k)
          ? 'percent'
          : 'motion',
  ]),
) as Record<string, WordScene>;

const fmt = (x: number) => Math.round(x * 1000) / 1000;
const f = (x: number) => String(fmt(x)).replace('.', '{,}');

export interface WordSolved {
  values: Record<string, number>;
  issues: Issue[];
  explain: string[];
  /** Positions of the two bodies at time t from A (motion), for the road and x(t). */
  pos?: (t: number) => [number, number];
  /** Last moment worth showing on the road / the tank timeline. */
  tEnd: number;
}

function motion(m: WordState['motion'], out: WordSolved) {
  const v = out.values;
  const ex = out.explain;
  const { s, v1, v2, delay: d, u } = m;
  const on2 = (t: number) => Math.max(0, t - d);
  if (m.mode === 'towards') {
    // First from A towards B, the second from B towards A starting d h later.
    v.vRel = v1 + v2;
    if (v1 + v2 <= 0) {
      out.issues.push(issue('impossible', 'word.standing'));
      return;
    }
    let t = (s + v2 * d) / (v1 + v2);
    if (t < d) t = v1 > 0 ? s / v1 : Infinity; // the first reaches B before the second leaves
    if (!Number.isFinite(t)) {
      out.issues.push(issue('impossible', 'word.standing'));
      return;
    }
    v.tMeet = t;
    v.xMeet = v1 * t;
    v.dist = Math.abs(s - v1 * m.t - v2 * on2(m.t));
    out.pos = (x) => [Math.min(s, v1 * x), Math.max(0, s - v2 * on2(x))];
    out.tEnd = t * 1.25;
    ex.push(`v_{\\text{сбл}} = v_1 + v_2 = ${f(v1)} + ${f(v2)} = ${f(v1 + v2)}`);
    ex.push(
      d > 0
        ? `t = \\dfrac{s + v_2 \\cdot ${f(d)}}{v_1 + v_2} = \\dfrac{${f(s)} + ${f(v2)} \\cdot ${f(d)}}{${f(v1 + v2)}} = ${f(t)}`
        : `t = \\dfrac{s}{v_1 + v_2} = \\dfrac{${f(s)}}{${f(v1 + v2)}} = ${f(t)}`,
    );
    ex.push(`x = v_1 t = ${f(v1)} \\cdot ${f(t)} = ${f(v.xMeet)}`);
  } else if (m.mode === 'apart') {
    v.vRel = v1 + v2;
    v.dist = s + v1 * m.t + v2 * on2(m.t);
    out.pos = (x) => [-v1 * x, s + v2 * on2(x)];
    out.tEnd = 5;
    ex.push(
      `d = s + v_1 t + v_2 t = ${f(s)} + ${f(v1)} \\cdot ${f(m.t)} + ${f(v2)} \\cdot ${f(on2(m.t))} = ${f(v.dist)}`,
    );
  } else if (m.mode === 'chase') {
    // The first is s ahead of A and moves at v1; the second leaves A d h later at v2.
    const gap = s + v1 * d;
    v.vRel = v2 - v1;
    v.dist = Math.abs(s + v1 * m.t - v2 * on2(m.t));
    out.pos = (x) => [s + v1 * x, v2 * on2(x)];
    if (v2 <= v1) {
      out.issues.push(
        issue('impossible', 'word.neverCatch', { v1: fmt(v1), v2: fmt(v2), gap: fmt(gap) }),
      );
      out.tEnd = d + 5;
      return;
    }
    const tc = gap / (v2 - v1);
    v.tCatch = tc;
    v.xCatch = v2 * tc;
    v.tMeet = d + tc;
    out.tEnd = (d + tc) * 1.25;
    ex.push(
      `\\text{отрыв} = s + v_1 \\cdot ${f(d)} = ${f(s)} + ${f(v1)} \\cdot ${f(d)} = ${f(gap)}`,
    );
    ex.push(`t = \\dfrac{${f(gap)}}{v_2 - v_1} = \\dfrac{${f(gap)}}{${f(v2 - v1)}} = ${f(tc)}`);
  } else {
    // A boat with own speed v1 on a river with current u: A → B downstream and back.
    v.vDown = v1 + u;
    v.vUp = v1 - u;
    ex.push(`v_{\\text{по}} = v + u = ${f(v1 + u)},\\quad v_{\\text{пр}} = v - u = ${f(v1 - u)}`);
    if (v1 + u <= 0) {
      out.issues.push(issue('impossible', 'word.standing'));
      return;
    }
    v.tDown = s / (v1 + u);
    out.tEnd = v.tDown * 1.25;
    out.pos = (x) => [Math.min(s, (v1 + u) * x), Math.min(s, u * x)];
    if (v1 <= u) {
      out.issues.push(issue('impossible', 'word.upstream', { v: fmt(v1), u: fmt(u) }));
      return;
    }
    v.tUp = s / (v1 - u);
    v.tRound = v.tDown + v.tUp;
    v.vAvg = (2 * s) / v.tRound;
    out.tEnd = v.tRound * 1.1;
    const tD = v.tDown;
    out.pos = (x) => [
      x <= tD ? (v1 + u) * x : Math.max(0, s - (v1 - u) * (x - tD)),
      Math.min(s, u * x),
    ];
    ex.push(
      `t = \\dfrac{s}{v + u} + \\dfrac{s}{v - u} = ${f(v.tDown)} + ${f(v.tUp)} = ${f(v.tRound)}`,
    );
    ex.push(`v_{\\text{ср}} = \\dfrac{2s}{t} = ${f(v.vAvg)}`);
  }
}

function work(w: WordState['work'], out: WordSolved) {
  const v = out.values;
  const ex = out.explain;
  const job = w.mode === 'times' ? 1 : w.job;
  if ((w.mode === 'times' && (w.a <= 0 || w.b <= 0)) || job <= 0) {
    out.issues.push(issue('impossible', 'word.badWork'));
    return;
  }
  const r1 = w.mode === 'times' ? 1 / w.a : w.a;
  const r2 = (w.mode === 'times' ? 1 / w.b : w.b) * (w.drain ? -1 : 1);
  const r = r1 + r2;
  v.rJoint = r;
  const headDone = Math.min(job, r1 * w.head);
  const doneAt = (t: number) =>
    Math.max(0, Math.min(job, t <= w.head ? r1 * t : headDone + r * (t - w.head)));
  v.done = (100 * doneAt(w.t)) / job;
  ex.push(
    w.mode === 'times'
      ? `\\dfrac1{${f(w.a)}} ${w.drain ? '-' : '+'} \\dfrac1{${f(w.b)}} = ${f(r)} \\text{ работы в час}`
      : `${f(r1)} ${w.drain ? '-' : '+'} ${f(Math.abs(r2))} = ${f(r)} \\text{ в час}`,
  );
  if (headDone >= job) {
    out.issues.push(issue('note', 'word.headDone', { h: fmt(w.head) }));
    v.tTotal = job / r1;
    out.tEnd = v.tTotal * 1.2;
    return;
  }
  if (r <= 0) {
    out.issues.push(
      issue('impossible', 'word.neverFill', { fill: fmt(r1), drain: fmt(Math.abs(r2)) }),
    );
    out.tEnd = Math.max(w.head, 1) * 2;
    return;
  }
  const rest = (job - headDone) / r;
  v.tRest = rest;
  v.tTotal = w.head + rest;
  if (w.head === 0) v.tJoint = rest;
  v.part1 = (100 * (headDone + r1 * rest)) / job;
  out.tEnd = v.tTotal * 1.2;
  ex.push(
    w.head > 0
      ? `t = \\dfrac{${f(job)} - ${f(r1)} \\cdot ${f(w.head)}}{${f(r)}} = ${f(rest)}`
      : `t = \\dfrac{${f(job)}}{${f(r)}} = ${f(rest)}`,
  );
}

function mixture(m: WordState['mixture'], out: WordSolved) {
  const v = out.values;
  const ex = out.explain;
  const sub = (m.m1 * m.p1 + m.m2 * m.p2) / 100;
  const total = m.m1 + m.m2;
  const water = total - sub;
  if (total <= 0) {
    out.issues.push(issue('impossible', 'word.emptyMix'));
    return;
  }
  if (m.evap >= water && m.evap > 0) {
    out.issues.push(issue('impossible', 'word.evapTooMuch', { e: fmt(m.evap), w: fmt(water) }));
    return;
  }
  const M = total - m.evap;
  v.substance = sub;
  v.mass = M;
  v.q = (100 * sub) / M;
  ex.push(
    `m_{\\text{в}} = ${f(m.m1)} \\cdot ${f(m.p1 / 100)} + ${f(m.m2)} \\cdot ${f(m.p2 / 100)} = ${f(sub)}`,
  );
  ex.push(`q = \\dfrac{${f(sub)}}{${f(M)}} \\cdot 100\\% = ${f(v.q)}\\%`);
  const T = m.target;
  if (T > 0 && T < 100) {
    const x = (100 * sub) / T - M;
    if (x >= 0) v.addWater = x;
    else if (-x < M - sub) v.evapNeed = -x;
    const y = (T * M - 100 * sub) / (100 - T);
    if (y >= 0) v.addPure = y;
    ex.push(`\\dfrac{${f(sub)}}{${f(M)} + x} = ${f(T / 100)}:\\quad x = ${f(x)}`);
  }
}

function percent(p: WordState['percent'], out: WordSolved) {
  const v = out.values;
  const ex = out.explain;
  const k1 = 1 + p.p1 / 100;
  const k2 = 1 + p.p2 / 100;
  if (k1 <= 0 || (p.mode === 'chain' && k2 <= 0)) {
    out.issues.push(issue('impossible', 'word.belowZero'));
    return;
  }
  if (p.mode === 'chain') {
    v.c1 = p.c * k1;
    v.c2 = v.c1 * k2;
    v.total = (k1 * k2 - 1) * 100;
    ex.push(
      `c_1 = ${f(p.c)} \\cdot ${f(k1)} = ${f(v.c1)},\\quad c_2 = ${f(v.c1)} \\cdot ${f(k2)} = ${f(v.c2)}`,
    );
    ex.push(`${f(k1)} \\cdot ${f(k2)} = ${f(k1 * k2)} \\Rightarrow ${f(v.total)}\\%`);
  } else if (p.mode === 'deposit') {
    v.final = p.compound ? p.c * k1 ** p.years : p.c * (1 + (p.p1 * p.years) / 100);
    v.interest = v.final - p.c;
    ex.push(
      p.compound
        ? `S = ${f(p.c)} \\cdot ${f(k1)}^{${p.years}} = ${f(v.final)}`
        : `S = ${f(p.c)} \\cdot (1 + ${f(p.p1 / 100)} \\cdot ${p.years}) = ${f(v.final)}`,
    );
  } else {
    v.base = p.c / k1;
    ex.push(`c_0 = \\dfrac{${f(p.c)}}{${f(k1)}} = ${f(v.base)}`);
  }
}

export function solveWord(state: WordState): WordSolved {
  const out: WordSolved = { values: {}, issues: [], explain: [], tEnd: 1 };
  if (state.scene === 'motion') motion(state.motion, out);
  else if (state.scene === 'work') work(state.work, out);
  else if (state.scene === 'mixture') mixture(state.mixture, out);
  else percent(state.percent, out);
  return out;
}

const near = (answer: number, x: number | undefined) =>
  x !== undefined &&
  Number.isFinite(x) &&
  Math.abs(answer - x) <= 0.005 * Math.max(Math.abs(x), 1e-9);

const pick = (v: Record<string, number | undefined>, keys: string[]) =>
  Object.fromEntries(
    keys.filter((k) => typeof v[k] === 'number' && Number.isFinite(v[k])).map((k) => [k, v[k]]),
  ) as Record<string, number>;

export const wordLab: KitLab<WordState> = {
  code: 'word',
  specId: 'М-14',
  stateSchema: wordStateSchema,
  limits: {},
  defaultState: () => wordStateSchema.parse({}),
  fromPreset({ values, options }) {
    const scene = WORD_SCENES.find((s) => s === options.scene) ?? 'motion';
    const raw: Record<string, unknown> = { scene };
    if (scene === 'motion')
      raw.motion = {
        mode: MOTION_MODES.find((m) => m === options.mode) ?? 'towards',
        ...pick(values, ['s', 'v1', 'v2', 'delay', 'u', 't']),
      };
    else if (scene === 'work')
      raw.work = {
        mode: options.mode === 'rates' ? 'rates' : 'times',
        drain: options.drain === true,
        ...pick(values, ['a', 'b', 'head', 'job', 't']),
      };
    else if (scene === 'mixture')
      raw.mixture = pick(values, ['m1', 'p1', 'm2', 'p2', 'evap', 'target']);
    else
      raw.percent = {
        mode: ['deposit', 'reverse'].includes(String(options.mode))
          ? String(options.mode)
          : 'chain',
        compound: options.compound !== false,
        ...pick(values, ['c', 'p1', 'p2', 'years']),
      };
    const parsed = wordStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : wordLab.defaultState();
  },
  solve(state) {
    const s = solveWord(state);
    return { values: s.values, issues: s.issues, explain: s.explain };
  },
  asks: WORD_ASKS,
  mistake(state, ask, answer) {
    const s = solveWord(state);
    if (isBlocked(s.issues)) return null;
    const v = s.values;
    const right = v[ask];
    if (right === undefined || near(answer, right)) return null;
    const m = state.motion;
    if (state.scene === 'motion') {
      if (ask === 'tMeet' && m.mode === 'towards' && near(answer, m.s / Math.abs(m.v1 - m.v2)))
        return 'wordSpeedsSubtracted';
      if (ask === 'tCatch') {
        const gap = m.s + m.v1 * m.delay;
        if (near(answer, gap / (m.v1 + m.v2))) return 'wordSpeedsAdded';
        if (m.delay > 0 && near(answer, m.s / (m.v2 - m.v1))) return 'wordHeadStart';
        if (m.delay > 0 && near(answer, right + m.delay)) return 'wordFromStart';
      }
      if (ask === 'vAvg' && near(answer, (v.vDown! + v.vUp!) / 2)) return 'wordAvgMean';
      if ((ask === 'tDown' || ask === 'tUp') && near(answer, m.s / m.v1))
        return 'wordCurrentForgotten';
      if (ask === 'tDown' && near(answer, v.tUp)) return 'wordCurrentSign';
      if (ask === 'tUp' && near(answer, v.tDown)) return 'wordCurrentSign';
    }
    if (state.scene === 'work') {
      const w = state.work;
      if (
        (ask === 'tJoint' || ask === 'tRest') &&
        (near(answer, w.a + w.b) || near(answer, (w.a + w.b) / 2))
      )
        return 'workTimesAdded';
      if (ask === 'tJoint' && w.drain && near(answer, (w.a * w.b) / (w.a + w.b)))
        return 'workDrainIgnored';
      if (ask === 'tRest' && near(answer, v.tTotal)) return 'workHeadIncluded';
      if (ask === 'tTotal' && near(answer, v.tRest)) return 'workHeadForgotten';
    }
    if (state.scene === 'mixture') {
      const x = state.mixture;
      if (ask === 'q' && near(answer, (x.p1 + x.p2) / 2)) return 'mixAverage';
      if (ask === 'q' && x.evap > 0 && near(answer, (100 * v.substance!) / (x.m1 + x.m2)))
        return 'mixEvapForgotten';
      if (ask === 'addWater' && near(answer, (100 * v.substance!) / x.target))
        return 'mixTotalNotAdded';
      if (ask === 'evapNeed' && near(answer, (100 * v.substance!) / x.target))
        return 'mixTotalNotAdded';
    }
    if (state.scene === 'percent') {
      const p = state.percent;
      if (ask === 'total' && near(answer, p.p1 + p.p2)) return 'percentAdded';
      if (ask === 'c2' && near(answer, p.c * (1 + (p.p1 + p.p2) / 100))) return 'percentAdded';
      if (ask === 'base' && near(answer, p.c * (1 - p.p1 / 100))) return 'percentOfNew';
      if (ask === 'final' && p.compound && near(answer, p.c * (1 + (p.p1 * p.years) / 100)))
        return 'percentSimple';
      if (ask === 'final' && near(answer, v.interest)) return 'percentOnlyInterest';
    }
    return null;
  },
  assumptions: ['labs.kit.assumptions.wordModel'],
};
