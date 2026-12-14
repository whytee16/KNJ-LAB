import { issue, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';
import { solvePulledBody, solveSupportedBody, type PulledBodyResult } from '../mechanics/body.ts';
import { cosD, sinD } from '../mechanics/types.ts';

/**
 * Ф-06 «Законы Ньютона и трение» (lab specification, wave 1). Three scenes on the shared «body»
 * solver (ADR-0010): a block on a table pulled by a dynamometer at an angle β (static and kinetic
 * friction), a body on scales in an elevator, two dynamometers pulling each other (third law).
 * SI inside: kg, N, m/s², m/s, s.
 */

export const NEWTON_M_MAX = 1000;
export const NEWTON_F_MAX = 10_000;
export const NEWTON_A_MAX = 60;
export const NEWTON_T_MAX = 120;
/** Dynamometer ranges, N: a pull over the range shows «зашкал». */
export const NEWTON_DYN = [1, 5, 10, 50, 100, 500, 1000, 5000, 10_000] as const;
/** Reference friction coefficients of surfaces (labels only; the task's μ always wins). */
export const NEWTON_SURFACES = [
  { key: 'wood', mu: 0.3 },
  { key: 'ice', mu: 0.03 },
  { key: 'rubber', mu: 0.7 },
  { key: 'steel', mu: 0.15 },
  { key: 'snow', mu: 0.05 },
] as const;

const stateSchema = z.object({
  scene: z.enum(['table', 'elevator', 'pair']).default('table'),
  g: z.number().min(1).max(30).default(9.8),
  m: z.number().min(0.1).max(NEWTON_M_MAX).default(1),
  /** Pull, N, and its angle to the horizon (negative — pushing down). */
  F: z.number().min(0).max(NEWTON_F_MAX).default(2),
  beta: z.number().min(-90).max(90).default(0),
  /** A horizontal force against the pull, N. */
  F2: z.number().min(0).max(NEWTON_F_MAX).default(0),
  /** Friction coefficients; μ < 0 is kept to say «так быть не может». */
  muS: z.number().min(-1).max(1).default(0.3),
  muK: z.number().min(-1).max(1).default(0.3),
  /** Initial speed of the block, m/s. */
  v0: z.number().min(0).max(100).default(0),
  /** Elevator acceleration, m/s², up positive. */
  aLift: z.number().min(-NEWTON_A_MAX).max(NEWTON_A_MAX).default(2),
  /** Observation time, s. */
  T: z.number().positive().max(NEWTON_T_MAX).default(4),
  /** Dynamometer range, N. */
  dyn: z.number().positive().max(NEWTON_F_MAX).default(10),
});
export type NewtonState = z.infer<typeof stateSchema>;

const EPS = 1e-9;

export function tableRun(s: NewtonState): PulledBodyResult {
  return solvePulledBody({
    m: s.m,
    g: s.g,
    F: s.F,
    beta: s.beta,
    F2: s.F2,
    muS: Math.max(0, s.muS),
    muK: Math.max(0, s.muK),
    v0: s.v0,
  });
}

/** Speed and position of the block at the time t (two phases: sliding to a stop, then from rest). */
export function blockAt(s: NewtonState, r: PulledBodyResult, t: number): { v: number; x: number } {
  if (s.v0 > 0 && r.tStop === null) return { v: s.v0 + r.a1 * t, x: s.v0 * t + (r.a1 * t * t) / 2 };
  let x0 = 0;
  let u = t;
  if (s.v0 > 0 && r.tStop !== null) {
    const ts = r.tStop;
    if (t <= ts) return { v: s.v0 + r.a1 * t, x: s.v0 * t + (r.a1 * t * t) / 2 };
    x0 = (s.v0 * ts) / 2;
    u = t - ts;
  }
  return { v: r.a * u, x: x0 + (r.a * u * u) / 2 };
}

/** The least pull at the angle β that starts the block from rest: F = μmg/(cosβ + μ·sinβ). */
export function minPull(m: number, g: number, mu: number, beta: number, F2 = 0): number | null {
  const d = cosD(beta) + mu * sinD(beta);
  if (d <= EPS) return null;
  return (mu * m * g + F2) / d;
}

/** The smallest dynamometer range that holds the force. */
export const dynFor = (F: number) => NEWTON_DYN.find((d) => d >= F - EPS) ?? NEWTON_F_MAX;

const fmt = (n: number) => String(Number(n.toPrecision(6))).replace('.', '{,}');
const r3 = (n: number) => Number(n.toFixed(3));

function check(s: NewtonState): Issue[] {
  const out: Issue[] = [];
  if (s.scene === 'table') {
    if (s.muS < 0 || s.muK < 0) out.push(issue('impossible', 'muNegative'));
    else if (s.muK > s.muS + EPS)
      out.push(issue('impossible', 'muKineticOver', { muK: s.muK, muS: s.muS }));
  }
  if (s.scene === 'elevator' && s.aLift < -s.g - EPS)
    out.push(issue('impossible', 'cableNoPush', { a: r3(-s.aLift), g: s.g }));
  return out;
}

export const newton: KitLab<NewtonState> = {
  code: 'newton',
  specId: 'Ф-06',
  stateSchema,
  limits: {},
  /** A 1 kg block, μ = 0,3, pulled with 2 N: it stays, the static friction is 2 N, not μmg = 2,94 N. */
  defaultState: () => stateSchema.parse({}),

  /**
   * Task values: m (kg), m2 (a load on top, kg), F, beta, F2, mu (or muS, muK), v0, T (or t), g,
   * a (the acceleration: of the block or of the elevator), P (weight in the elevator), ff (the
   * sliding friction), N. Options: scene ('table' | 'elevator' | 'pair'), uniform (true: the block
   * moves evenly — the pull equals the friction), sliding (true: the block already slides).
   * Unknown μ, F or m are found from the uniform motion, the given friction or the acceleration.
   */
  fromPreset(p: Preset): NewtonState {
    const val = p.values;
    const scene =
      p.options.scene === 'elevator' ? 'elevator' : p.options.scene === 'pair' ? 'pair' : 'table';
    const g = val.g ?? 10;
    let m = val.m !== undefined ? val.m + (val.m2 ?? 0) : undefined;
    const beta = val.beta ?? 0;
    let F = val.F;
    let mu = val.mu ?? val.muS;
    const sb = sinD(beta);
    const cb = cosD(beta);
    const Nof = (mm: number, ff: number) => mm * g - ff * sb;
    if (scene === 'table') {
      const uniform = p.options.uniform === true;
      if (mu === undefined && val.ff !== undefined) {
        const N = val.N ?? (m !== undefined ? Nof(m, F ?? 0) : undefined);
        if (N !== undefined && N > 0) mu = val.ff / N;
      }
      if (uniform) {
        if (F === undefined && val.ff !== undefined) F = (val.ff + (val.F2 ?? 0)) / cb;
        if (mu === undefined && F !== undefined && m !== undefined)
          mu = (F * cb - (val.F2 ?? 0)) / Nof(m, F);
        if (F === undefined && mu !== undefined && m !== undefined)
          F = (mu * m * g + (val.F2 ?? 0)) / (cb + mu * sb);
        if (m === undefined && F !== undefined && mu !== undefined && mu > 0)
          m = (F * cb - (val.F2 ?? 0) + mu * F * sb) / (mu * g);
      }
      if (val.a !== undefined && m !== undefined) {
        const muv = mu ?? 0;
        if (F === undefined) F = (m * val.a + muv * m * g + (val.F2 ?? 0)) / (cb + muv * sb);
        else if (mu === undefined) mu = (F * cb - (val.F2 ?? 0) - m * val.a) / Nof(m, F);
      }
    }
    let aLift = val.a ?? 0;
    if (scene === 'elevator' && val.P !== undefined && m !== undefined && val.a === undefined)
      aLift = val.P / m - g;
    const Fv = F ?? 0;
    const muS = mu ?? 0;
    const parsed = stateSchema.safeParse({
      scene,
      g,
      m: m ?? 1,
      F: Fv,
      beta,
      F2: val.F2 ?? 0,
      muS,
      muK: val.muK ?? muS,
      v0: val.v0 ?? (p.options.sliding === true ? 1 : 0),
      aLift,
      T: val.T ?? val.t ?? 4,
      dyn: dynFor(Math.max(Fv, scene === 'elevator' ? (m ?? 1) * (g + Math.abs(aLift)) : 0)),
    });
    return parsed.success ? parsed.data : newton.defaultState();
  },

  solve(s) {
    const issues = check(s);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    if (issues.some((i) => i.kind === 'impossible')) return { values, issues, explain };
    const g = s.g;
    values.Fg = s.m * g;

    if (s.scene === 'elevator') {
      const r = solveSupportedBody({ m: s.m, g, a: s.aLift });
      values.P = r.P;
      values.tension = r.P;
      values.overload = r.overload;
      values.a = s.aLift;
      explain.push(
        `N - mg = ma \\Rightarrow P = N = m(g + a) = ${fmt(s.m)}\\cdot(${fmt(g)} + ${fmt(s.aLift)}) = ${fmt(r.P)}\\ \\text{Н}`,
      );
      if (r.P < EPS) issues.push(issue('note', 'liftWeightless'));
      if (r.P > s.dyn + EPS) issues.push(issue('accident', 'dynOverflow', { max: s.dyn }));
      return { values, issues, explain };
    }

    if (s.scene === 'pair') {
      values.F1 = s.F;
      values.F2 = s.F;
      explain.push(`\\vec F_{12} = -\\vec F_{21}:\\ |F_{12}| = |F_{21}| = ${fmt(s.F)}\\ \\text{Н}`);
      if (s.F > s.dyn + EPS) issues.push(issue('accident', 'dynOverflow', { max: s.dyn }));
      return { values, issues, explain };
    }

    const r = tableRun(s);
    const end = blockAt(s, r, s.T);
    values.N = r.N;
    values.Fx = s.F * cosD(s.beta);
    values.Fy = s.F * sinD(s.beta);
    values.frictionMax = r.fStaticMax;
    values.frictionKin = r.fKinetic;
    values.friction = r.friction;
    values.a = Math.abs(r.a);
    values.aSigned = r.a;
    values.resultant = s.m * Math.abs(r.a);
    values.v = Math.abs(end.v);
    values.s = Math.abs(end.x);
    values.T = s.T;
    values.mu = s.muS;
    values.m = s.m;
    values.F = s.F;
    const fmin = minPull(s.m, g, Math.max(0, s.muS), s.beta, s.F2);
    if (fmin !== null) values.Fmin = fmin;
    explain.push(
      `N = mg - F\\sin\\beta = ${fmt(s.m * g)} - ${fmt(values.Fy)} = ${fmt(r.N)}\\ \\text{Н}`,
      `F_{\\text{тр.max}} = \\mu N = ${fmt(r.fStaticMax)}\\ \\text{Н},\\quad F\\cos\\beta - F_2 = ${fmt(r.drive)}\\ \\text{Н}`,
    );
    if (s.v0 > 0 && r.tStop !== null) {
      values.tStop = r.tStop;
      values.sStop = (s.v0 * r.tStop) / 2;
      values.decel = -r.a1;
      explain.push(
        `a = \\dfrac{F\\cos\\beta - F_2 - \\mu N}{m} = ${fmt(r.a1)}\\ \\text{м/с}^2,\\quad t_{\\text{ост}} = ${fmt(r.tStop)}\\ \\text{с},\\ s = ${fmt(values.sStop)}\\ \\text{м}`,
      );
    } else if (s.v0 > 0) {
      explain.push(`a = \\dfrac{F\\cos\\beta - F_2 - \\mu N}{m} = ${fmt(r.a1)}\\ \\text{м/с}^2`);
    }
    if (r.detached)
      issues.push(issue('accident', 'liftOff', { Fy: r3(values.Fy), mg: r3(s.m * g) }));
    if (!r.moves && (s.v0 === 0 || r.tStop !== null)) {
      issues.push(issue('note', 'staticHolds', { f: r3(r.friction), max: r3(r.fStaticMax) }));
      explain.push(
        `|F\\cos\\beta - F_2| \\le \\mu N \\Rightarrow \\text{покой},\\ F_{\\text{тр}} = ${fmt(r.friction)}\\ \\text{Н} \\ne \\mu N`,
      );
    } else if (s.v0 === 0 || r.tStop !== null) {
      explain.push(
        `a = \\dfrac{|F\\cos\\beta - F_2| - \\mu N}{m} = ${fmt(Math.abs(r.a))}\\ \\text{м/с}^2`,
      );
    }
    if (s.F > s.dyn + EPS) issues.push(issue('accident', 'dynOverflow', { max: s.dyn }));
    return { values, issues, explain };
  },

  asks: {
    a: { unit: 'm/s2', symbol: 'a', digits: 3 },
    friction: { unit: 'N', symbol: 'F_тр', digits: 3 },
    frictionMax: { unit: 'N', symbol: 'F_тр.max', digits: 3 },
    frictionKin: { unit: 'N', symbol: 'F_тр', digits: 3 },
    N: { unit: 'N', symbol: 'N', digits: 3 },
    Fmin: { unit: 'N', symbol: 'F_min', digits: 3 },
    F: { unit: 'N', symbol: 'F', digits: 3 },
    resultant: { unit: 'N', symbol: 'F_равн', digits: 3 },
    mu: { unit: '1', symbol: 'μ', digits: 3 },
    m: { unit: 'kg', symbol: 'm', digits: 3 },
    v: { unit: 'm/s', symbol: 'v', digits: 3 },
    s: { unit: 'm', symbol: 's', digits: 3 },
    tStop: { unit: 's', symbol: 't', digits: 3 },
    sStop: { unit: 'm', symbol: 's', digits: 3 },
    decel: { unit: 'm/s2', symbol: 'a', digits: 3 },
    P: { unit: 'N', symbol: 'P', digits: 3 },
    tension: { unit: 'N', symbol: 'T', digits: 3 },
    overload: { unit: '1', symbol: 'k', digits: 3 },
    F1: { unit: 'N', symbol: 'F', digits: 3 },
  },

  /**
   * Typical mistakes: the static friction taken as μN although the block stands, the friction
   * forgotten in F = ma, the vertical part of the pull forgotten in N, the weight in the elevator
   * with the wrong sign of a, mg taken for the weight.
   */
  mistake(s, ask, answer) {
    const sol = newton.solve(s);
    const truth = sol.values[ask];
    if (truth === undefined) return null;
    const near = (x: number | undefined) =>
      x !== undefined &&
      Number.isFinite(x) &&
      Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9) + 1e-9;
    if (near(truth)) return null;
    const g = s.g;
    if (s.scene === 'elevator' && (ask === 'P' || ask === 'tension')) {
      if (near(s.m * (g - s.aLift))) return 'liftSign';
      if (near(s.m * g)) return 'weightIsMg';
      return null;
    }
    if (s.scene !== 'table') return null;
    const r = tableRun(s);
    const muN = Math.max(0, s.muS) * r.N;
    const muMg = Math.max(0, s.muS) * s.m * g;
    if (ask === 'friction' && !r.moves && near(muN)) return 'staticIsMuN';
    if (ask === 'friction' && s.beta !== 0 && near(muMg)) return 'nIsMg';
    if (ask === 'N' && s.beta !== 0 && near(s.m * g)) return 'nIsMg';
    if (ask === 'a' && r.moves) {
      if (near(Math.abs(r.drive) / s.m)) return 'frictionForgotten';
      if (s.beta !== 0 && near(Math.abs(r.drive - Math.sign(r.drive) * muMg) / s.m)) return 'nIsMg';
    }
    if (ask === 'Fmin' && s.beta !== 0 && near(muMg / cosD(s.beta))) return 'nIsMg';
    return null;
  },

  assumptions: ['labs.kit.assumptions.materialPoint', 'labs.kit.assumptions.newtonIdeal'],
};
