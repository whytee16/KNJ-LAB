import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * «Симулятор вероятностей»: random experiments repeated many times.
 *
 * Experiments: a coin, a die, the sum of two dice, a lottery drum with red, blue and green balls
 * (a ball is drawn, noted and put back, so every draw has the same chances). The model gives the
 * classical probability P(A) = m/n of the chosen outcome (m favourable of n equally likely) and
 * simulates the trials with a seeded generator, so a run can be repeated exactly: the relative
 * frequency of the outcome settles near P(A) as the number of trials grows (law of large numbers).
 */
export const PROB_EXPERIMENTS = ['coin', 'die', 'twoDice', 'urn'] as const;
export type ProbExperiment = (typeof PROB_EXPERIMENTS)[number];
export const PROB_TRIALS = [10, 100, 1000, 10000] as const;
export const URN_COLOURS = ['red', 'blue', 'green'] as const;
export type UrnColour = (typeof URN_COLOURS)[number];

const count = (max: number, def: number) => z.number().int().min(0).max(max).default(def);

export const probStateSchema = z.object({
  experiment: z.enum(PROB_EXPERIMENTS).default('die'),
  /** Balls in the drum. */
  red: count(20, 3),
  blue: count(20, 2),
  green: count(20, 1),
  /** Number of trials in one run. */
  trials: z.number().int().min(1).max(10000).default(1000),
  /** The outcome A whose frequency is followed: an index into the experiment's outcomes. */
  focus: z.number().int().min(0).max(10).default(5),
  /** Run number: a new run draws new random numbers, the same one repeats the run exactly. */
  seed: z.number().int().min(1).max(2147483647).default(1),
});
export type ProbState = z.infer<typeof probStateSchema>;

export interface ProbOutcome {
  /** Coin side, die face, sum or ball colour. */
  key: string;
  /** Numeric value of the outcome (die face, sum); NaN for a coin side or a colour. */
  value: number;
  /** Favourable cases m of all equally likely cases n. */
  m: number;
  n: number;
  p: number;
}

/** The outcomes of an experiment with their classical probabilities. */
export function probOutcomes(s: ProbState): ProbOutcome[] {
  switch (s.experiment) {
    case 'coin':
      return ['heads', 'tails'].map((key) => ({ key, value: NaN, m: 1, n: 2, p: 0.5 }));
    case 'die':
      return [1, 2, 3, 4, 5, 6].map((v) => ({ key: String(v), value: v, m: 1, n: 6, p: 1 / 6 }));
    case 'twoDice':
      // 36 equally likely pairs; the sum s comes out in 6 − |s − 7| of them.
      return Array.from({ length: 11 }, (_, i) => {
        const v = i + 2;
        const m = 6 - Math.abs(v - 7);
        return { key: String(v), value: v, m, n: 36, p: m / 36 };
      });
    case 'urn': {
      const n = s.red + s.blue + s.green;
      return URN_COLOURS.map((key) => ({
        key,
        value: NaN,
        m: s[key],
        n,
        p: n ? s[key] / n : 0,
      }));
    }
  }
}

/** The followed outcome (the last one when `focus` is past the end of the list). */
export function probFocus(s: ProbState): number {
  return Math.min(s.focus, probOutcomes(s).length - 1);
}

/** Deterministic generator (mulberry32): the same seed gives the same run. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One trial: the index of the outcome. Dice are thrown one by one, the drum gives one ball. */
function trial(s: ProbState, rand: () => number): number {
  switch (s.experiment) {
    case 'coin':
      return rand() < 0.5 ? 0 : 1;
    case 'die':
      return Math.floor(rand() * 6);
    case 'twoDice':
      return Math.floor(rand() * 6) + Math.floor(rand() * 6);
    case 'urn': {
      const n = s.red + s.blue + s.green;
      const ball = Math.floor(rand() * n);
      return ball < s.red ? 0 : ball < s.red + s.blue ? 1 : 2;
    }
  }
}

export interface ProbRun {
  /** Outcome index of every trial, in order. */
  results: number[];
  /** For two dice: the faces of each throw (for drawing). */
  faces: [number, number][];
}

/** All trials of a run (the drum must not be empty). */
export function probRun(s: ProbState): ProbRun {
  const rand = mulberry32(s.seed * 7919 + PROB_EXPERIMENTS.indexOf(s.experiment));
  const results: number[] = [];
  const faces: [number, number][] = [];
  const total = s.red + s.blue + s.green;
  if (s.experiment === 'urn' && total === 0) return { results, faces };
  for (let k = 0; k < s.trials; k++) {
    if (s.experiment === 'twoDice') {
      const a = Math.floor(rand() * 6) + 1;
      const b = Math.floor(rand() * 6) + 1;
      faces.push([a, b]);
      results.push(a + b - 2);
    } else results.push(trial(s, rand));
  }
  return { results, faces };
}

/** Counts of every outcome among the first `upTo` trials. */
export function probCounts(s: ProbState, run: ProbRun, upTo = run.results.length): number[] {
  const out = probOutcomes(s).map(() => 0);
  for (let k = 0; k < Math.min(upTo, run.results.length); k++) out[run.results[k]!]!++;
  return out;
}

/** Relative frequency of the followed outcome after each trial, thinned to about `points`. */
export function probConvergence(s: ProbState, run: ProbRun, upTo: number, points = 200) {
  const focus = probFocus(s);
  const n = Math.min(upTo, run.results.length);
  const step = Math.max(1, Math.floor(n / points));
  const out: { x: number; y: number }[] = [];
  let hits = 0;
  for (let k = 0; k < n; k++) {
    if (run.results[k] === focus) hits++;
    if ((k + 1) % step === 0 || k === n - 1) out.push({ x: k + 1, y: hits / (k + 1) });
  }
  return out;
}

/** Expected value E[X] of a numeric experiment (die, two dice), NaN otherwise. */
export function probExpectation(s: ProbState): number {
  const o = probOutcomes(s);
  if (o.some((x) => Number.isNaN(x.value))) return NaN;
  return o.reduce((a, x) => a + x.value * x.p, 0);
}

const fmt = (x: number, d = 3) => String(Number(x.toFixed(d))).replace('.', '{,}');

const ASKS: Record<string, AskSpec> = {
  p: { unit: '1', symbol: 'P(A)', digits: 3 },
  expected: { unit: '1', symbol: 'N·P(A)', digits: 1 },
  mean: { unit: '1', symbol: 'M(X)', digits: 2 },
};

export const probability: KitLab<ProbState> = {
  code: 'probability',
  // Not in the 56-lab specification: built from the owner's reference images of 17.12.2026.
  specId: '—',
  stateSchema: probStateSchema as z.ZodType<ProbState>,
  limits: {},
  defaultState: () => probStateSchema.parse({}),
  fromPreset({ values: v, options: o }) {
    const raw: Record<string, unknown> = { ...probStateSchema.parse({}) };
    for (const key of ['red', 'blue', 'green', 'trials', 'focus'] as const)
      if (v[key] !== undefined) raw[key] = v[key];
    if (PROB_EXPERIMENTS.includes(o.experiment as ProbExperiment)) raw.experiment = o.experiment;
    const parsed = probStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : probStateSchema.parse({});
  },
  solve(s) {
    const issues: Issue[] = [];
    const explain: string[] = [];
    const values: Record<string, number> = {};
    if (s.experiment === 'urn' && s.red + s.blue + s.green === 0)
      issues.push(issue('impossible', 'urnEmpty'));
    if (isBlocked(issues)) return { values, issues, explain };
    const outcomes = probOutcomes(s);
    const a = outcomes[probFocus(s)]!;
    values.p = a.p;
    values.m = a.m;
    values.n = a.n;
    values.expected = s.trials * a.p;
    const mean = probExpectation(s);
    if (!Number.isNaN(mean)) values.mean = mean;
    if (s.experiment === 'urn' && a.m === 0)
      issues.push(issue('note', 'urnNoBall', { colour: a.key }));
    explain.push(`P(A) = \\dfrac{m}{n} = \\dfrac{${a.m}}{${a.n}} \\approx ${fmt(a.p)}`);
    explain.push(
      `N \\cdot P(A) = ${s.trials} \\cdot ${fmt(a.p)} \\approx ${fmt(s.trials * a.p, 1)}`,
    );
    if (!Number.isNaN(mean)) {
      // One fraction over the common denominator n: Σ x·m / n.
      const terms = outcomes.map((o) => (o.m === 1 ? `${o.value}` : `${o.value}\\cdot ${o.m}`));
      explain.push(
        `M(X) = \\sum x_i p_i = \\dfrac{${terms.join(' + ')}}{${a.n}} = ${fmt(mean, 2)}`,
      );
    }
    return { values, issues, explain };
  },
  asks: ASKS,
  assumptions: [
    'labs.kit.assumptions.fairDice',
    'labs.kit.assumptions.urnReturn',
    'labs.kit.assumptions.pseudoRandom',
  ],
};
