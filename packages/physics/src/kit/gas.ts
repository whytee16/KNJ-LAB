import { G_DEFAULT, issue, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-21 «Газовые законы: поршень и изопроцессы» (lab specification, ADR-0017).
 *
 * An ideal gas in a cylinder under a movable piston. Every state lies exactly on pV = νRT; the
 * processes are slow (equilibrium): isothermal (thermostat), isobaric (free piston with weights,
 * p = p_atm + Mg/S), isochoric (locked piston), a general process from state 1 to state 2 (the
 * combined gas law), and a valve that adds or lets out gas at constant V and T. A second gas in the
 * same cylinder gives Dalton's law. The piston has a top stop: a process that would push it
 * further goes on at constant volume, as in a real cylinder. Too high a pressure bursts the
 * cylinder. Units are SI inside (Pa, m³, K, mol); molar masses are in g/mol.
 */

export const R_GAS = 8.314;
export const T_ZERO_C = 273.15;

/** Gases of the scene and their molar masses, g/mol. */
export const GASES = [
  ['air', 29],
  ['He', 4],
  ['H2', 2],
  ['N2', 28],
  ['O2', 32],
  ['CO2', 44],
] as const;

export const GAS_PROCESSES = ['isothermal', 'isobaric', 'isochoric', 'combined', 'valve'] as const;
export type GasProcess = (typeof GAS_PROCESSES)[number];

/** Largest volume: tasks about rooms and balloons go up to thousands of m³. */
export const GAS_V_MAX = 5000;
export const GAS_T_MAX = 2000;
/** Default strength of the cylinder: 50 atm. */
export const GAS_P_BURST = 50 * 101_325;
/** Above this pressure or below this temperature the gas is no longer ideal (yellow note). */
const P_REAL = 1e7;
const T_REAL = 100;

const stateSchema = z.object({
  /** Molar mass of the gas, g/mol (the scene picks it from GASES). */
  M: z.number().min(1).max(400).default(29),
  /** Amount of gas, mol. */
  n: z.number().min(1e-6).max(1e7).default(0.1),
  /** State 1: temperature (K) and volume (m³). */
  T1: z.number().min(1).max(GAS_T_MAX).default(300),
  V1: z.number().min(1e-6).max(GAS_V_MAX).default(0.002),
  process: z.enum(GAS_PROCESSES).default('isobaric'),
  /** Targets of the process (SI); each process uses the ones it needs. */
  p2: z.number().optional(),
  V2: z.number().optional(),
  T2: z.number().optional(),
  /** Gas let in (+) or out (−) through the valve, mol. */
  dn: z.number().default(0),
  /** A second gas in the cylinder (Dalton): amount, mol, and molar mass, g/mol. */
  nB: z.number().min(0).max(1e7).default(0),
  MB: z.number().min(1).max(400).default(32),
  /** Piston area, m², atmospheric pressure, Pa, g for the weights. */
  S: z.number().min(1e-4).max(1).default(0.01),
  patm: z.number().min(0).max(1e6).default(100_000),
  g: z.number().min(0.1).max(30).default(G_DEFAULT),
  /** Strength of the cylinder (Pa) and the top stop of the piston (m³). */
  pBurst: z.number().min(1e4).max(1e9).default(GAS_P_BURST),
  Vstop: z.number().min(1e-6).max(GAS_V_MAX).default(0.01),
  /** Burst and stop are on (tasks switch them off). */
  limits: z.boolean().default(true),
});
export type GasState = z.infer<typeof stateSchema>;

export interface GasPoint {
  p: number;
  V: number;
  T: number;
  n: number;
}

export interface GasRun {
  /** The path from state 1 to the final state (uniform in the process parameter). */
  path: GasPoint[];
  first: GasPoint;
  last: GasPoint;
  issues: Issue[];
  /** The piston reached the stop (the rest of the process went at constant volume). */
  stopped: boolean;
  burst: boolean;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const kPa = (p: number) => r3(p / 1000);
const L = (V: number) => r3(V * 1000);

/** Total amount of gas in the cylinder. */
const total = (s: GasState, n = s.n) => n + s.nB;

/** Target state of the process, before the stop and the burst; null — the target is missing. */
function target(s: GasState, a: GasPoint, issues: Issue[]): GasPoint | null {
  const nn = total(s);
  const p = (V: number, T: number, n = nn) => (n * R_GAS * T) / V;
  switch (s.process) {
    case 'isothermal':
      if (s.V2 !== undefined) return { p: p(s.V2, a.T), V: s.V2, T: a.T, n: nn };
      if (s.p2 !== undefined) return { p: s.p2, V: (nn * R_GAS * a.T) / s.p2, T: a.T, n: nn };
      return null;
    case 'isobaric':
      if (s.T2 !== undefined) return { p: a.p, V: (nn * R_GAS * s.T2) / a.p, T: s.T2, n: nn };
      if (s.V2 !== undefined) return { p: a.p, V: s.V2, T: (a.p * s.V2) / (nn * R_GAS), n: nn };
      return null;
    case 'isochoric':
      if (s.T2 !== undefined) return { p: p(a.V, s.T2), V: a.V, T: s.T2, n: nn };
      if (s.p2 !== undefined) return { p: s.p2, V: a.V, T: (s.p2 * a.V) / (nn * R_GAS), n: nn };
      return null;
    case 'combined': {
      const { p2, V2, T2 } = s;
      if (V2 !== undefined && T2 !== undefined) return { p: p(V2, T2), V: V2, T: T2, n: nn };
      if (p2 !== undefined && T2 !== undefined)
        return { p: p2, V: (nn * R_GAS * T2) / p2, T: T2, n: nn };
      if (p2 !== undefined && V2 !== undefined)
        return { p: p2, V: V2, T: (p2 * V2) / (nn * R_GAS), n: nn };
      return null;
    }
    case 'valve': {
      const n2 = total(s, s.n + s.dn);
      if (s.n + s.dn < 0) {
        issues.push(issue('impossible', 'gasValveEmpty', { n: r3(s.n) }));
        return null;
      }
      return { p: p(a.V, a.T, n2), V: a.V, T: a.T, n: n2 };
    }
  }
}

/** The process step by step: the piston stops at the top, the cylinder bursts. */
export function runGas(s: GasState): GasRun {
  const issues: Issue[] = [];
  const nn = total(s);
  const first: GasPoint = { p: (nn * R_GAS * s.T1) / s.V1, V: s.V1, T: s.T1, n: nn };
  const done = (path: GasPoint[], stopped = false, burst = false): GasRun => {
    const last = path[path.length - 1]!;
    const pMax = Math.max(...path.map((q) => q.p));
    const tMin = Math.min(...path.map((q) => q.T));
    if (pMax > P_REAL || tMin < T_REAL) issues.push(issue('note', 'gasReal'));
    return { path, first, last, issues, stopped, burst };
  };
  if (s.limits && s.V1 > s.Vstop + 1e-12) {
    issues.push(issue('impossible', 'gasAboveStop', { V: L(s.Vstop) }));
    return done([first]);
  }
  const b = target(s, first, issues);
  if (!b) {
    if (!issues.length) issues.push(issue('note', 'gasNoTarget'));
    return done([first]);
  }
  if (!(b.T > 0) || !Number.isFinite(b.T)) {
    issues.push(issue('impossible', 'gasAbsoluteZero'));
    return done([first]);
  }
  if (!(b.V > 0) || !(b.p > 0) || !Number.isFinite(b.V) || !Number.isFinite(b.p)) {
    issues.push(issue('impossible', 'gasNegative'));
    return done([first]);
  }
  if (b.T > GAS_T_MAX || b.V > GAS_V_MAX) {
    issues.push(issue('impossible', 'gasOutOfRange', { T: GAS_T_MAX, V: L(GAS_V_MAX) }));
    return done([first]);
  }

  // The process as a path, uniform in its parameter: ln V for an isotherm, T for an isobar and an
  // isochore, n for the valve, a straight line in (p, V) for a general process.
  const N = 120;
  const path: GasPoint[] = [];
  for (let i = 0; i <= N; i++) {
    const k = i / N;
    let q: GasPoint;
    if (s.process === 'isothermal') {
      const V = first.V * (b.V / first.V) ** k;
      q = { p: (nn * R_GAS * first.T) / V, V, T: first.T, n: nn };
    } else if (s.process === 'isobaric') {
      const T = first.T + (b.T - first.T) * k;
      q = { p: first.p, V: (nn * R_GAS * T) / first.p, T, n: nn };
    } else if (s.process === 'isochoric') {
      const T = first.T + (b.T - first.T) * k;
      q = { p: (nn * R_GAS * T) / first.V, V: first.V, T, n: nn };
    } else if (s.process === 'valve') {
      const n = first.n + (b.n - first.n) * k;
      q = { p: (n * R_GAS * first.T) / first.V, V: first.V, T: first.T, n };
    } else {
      const p = first.p + (b.p - first.p) * k;
      const V = first.V + (b.V - first.V) * k;
      q = { p, V, T: (p * V) / (nn * R_GAS), n: nn };
    }
    path.push(q);
  }
  if (!s.limits) return done(path);

  // The top stop: from there on the volume stays, the pressure follows the temperature.
  let stopped = false;
  const out: GasPoint[] = [];
  for (const q of path) {
    if (q.V > s.Vstop + 1e-12) {
      if (!stopped) {
        stopped = true;
        issues.push(issue('note', 'gasStop', { V: L(s.Vstop) }));
      }
      // At the stop the gas keeps the temperature the process gives it (heater, thermostat).
      out.push({ p: (q.n * R_GAS * q.T) / s.Vstop, V: s.Vstop, T: q.T, n: q.n });
    } else out.push(q);
  }
  // The burst.
  const k = out.findIndex((q) => q.p > s.pBurst);
  if (k >= 0) {
    issues.push(issue('accident', 'gasBurst', { p: kPa(s.pBurst) }));
    return done(out.slice(0, Math.max(1, k)), stopped, true);
  }
  return done(out, stopped);
}

/** The state at a share 0…1 of the process. */
export function gasAt(run: GasRun, share: number): GasPoint {
  const P = run.path;
  const x = Math.min(1, Math.max(0, share)) * (P.length - 1);
  const i = Math.min(P.length - 2, Math.floor(x));
  if (P.length < 2) return P[0]!;
  const a = P[i]!;
  const b = P[i + 1]!;
  const t = x - i;
  const mix = (u: number, v: number) => u + (v - u) * t;
  return { p: mix(a.p, b.p), V: mix(a.V, b.V), T: mix(a.T, b.T), n: mix(a.n, b.n) };
}

/** Mass on the piston that holds pressure p (negative: the piston has to be pulled up). */
export const pistonLoad = (s: GasState, p: number) => ((p - s.patm) * s.S) / s.g;

/**
 * The weights on the piston at point q of the process. A locked piston (isochore, valve) keeps the
 * starting weights; at the stop the stop takes the extra pressure, the weights stay as they were.
 */
export function loadAt(s: GasState, run: GasRun, q: GasPoint): number {
  if (s.process === 'isochoric' || s.process === 'valve') return pistonLoad(s, run.first.p);
  if (run.stopped && q.V >= s.Vstop * (1 - 1e-9)) {
    const reach = run.path.find((x) => x.V >= s.Vstop * (1 - 1e-9)) ?? q;
    return pistonLoad(s, reach.p);
  }
  return pistonLoad(s, q.p);
}

const fmt = (x: number) => String(Number(x.toPrecision(4))).replace('.', '{,}');
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export const gas: KitLab<GasState> = {
  code: 'gas-laws',
  specId: 'Ф-21',
  stateSchema,
  limits: {},
  // Free mode starts with heating at constant pressure (the DB default_params carry the same T₂).
  defaultState: () => stateSchema.parse({ T2: 450 }),

  fromPreset(p: Preset): GasState {
    const v = p.values;
    const process = (GAS_PROCESSES as readonly string[]).includes(String(p.options.process))
      ? (p.options.process as GasProcess)
      : 'combined';
    const gasKey = GASES.find(([k]) => k === p.options.gas);
    // The molar mass: given, from the gas, or from the density ρ = pM/(RT).
    let M = v.M ?? gasKey?.[1];
    if (M === undefined && v.rho !== undefined && v.p1 !== undefined && v.T1 !== undefined)
      M = (v.rho * R_GAS * v.T1 * 1000) / v.p1;
    M ??= 29;
    const T1 = v.T1 ?? (v.t1 !== undefined ? v.t1 + T_ZERO_C : undefined);
    let n = v.n ?? (v.m !== undefined ? v.m / (M / 1000) : undefined);
    // Two of p₁, V₁, T₁ and ν give the third; with only p and T a volume of 1 L is taken.
    const nB = v.nB ?? 0;
    let V1 = v.V1;
    let t1 = T1;
    if (n === undefined && v.p1 !== undefined) {
      t1 ??= 300;
      V1 ??= 0.001;
      n = (v.p1 * V1) / (R_GAS * t1) - nB;
    }
    n ??= 0.1;
    if (V1 === undefined) {
      t1 ??= 300;
      V1 = v.p1 !== undefined ? ((n + nB) * R_GAS * t1) / v.p1 : 0.002;
    }
    if (t1 === undefined) t1 = v.p1 !== undefined ? (v.p1 * V1) / ((n + nB) * R_GAS) : 300;
    // Targets: absolute, as ratios or as changes.
    const T2 =
      v.T2 ??
      (v.t2 !== undefined
        ? v.t2 + T_ZERO_C
        : v.kT !== undefined
          ? t1 * v.kT
          : v.dT !== undefined
            ? t1 + v.dT
            : undefined);
    const V2 =
      v.V2 ?? (v.kV !== undefined ? V1 * v.kV : v.dV !== undefined ? V1 + v.dV : undefined);
    const p1 = ((n + nB) * R_GAS * t1) / V1;
    const p2 =
      v.p2 ?? (v.kp !== undefined ? p1 * v.kp : v.dp !== undefined ? p1 + v.dp : undefined);
    const limits = p.options.limits === true || p.options.limits === 'true';
    return stateSchema.parse({
      M: clamp(M, 1, 400),
      n: clamp(n, 1e-6, 1e7),
      T1: clamp(t1, 1, GAS_T_MAX),
      V1: clamp(V1, 1e-6, GAS_V_MAX),
      process,
      ...(p2 !== undefined ? { p2 } : {}),
      ...(V2 !== undefined ? { V2 } : {}),
      ...(T2 !== undefined ? { T2 } : {}),
      dn: v.dn ?? (v.dm !== undefined ? v.dm / (M / 1000) : 0),
      nB: clamp(nB, 0, 1e7),
      MB: v.MB !== undefined ? clamp(v.MB, 1, 400) : 32,
      limits,
      Vstop: GAS_V_MAX,
      ...(v.S !== undefined ? { S: clamp(v.S, 1e-4, 1) } : {}),
      ...(v.patm !== undefined ? { patm: clamp(v.patm, 0, 1e6) } : {}),
    });
  },

  solve(s) {
    const run = runGas(s);
    const a = run.first;
    const b = run.last;
    // Mass of all the gas in the cylinder, kg.
    const mass = (s.n * s.M + s.nB * s.MB) / 1000;
    const values: Record<string, number> = {
      p1: a.p,
      V1: a.V,
      T1: a.T,
      t1C: a.T - T_ZERO_C,
      n: s.n,
      M: s.M,
      m: (s.n * s.M) / 1000,
      rho1: mass / a.V,
      load1: pistonLoad(s, a.p),
    };
    const explain: string[] = [
      `p_1 = \\dfrac{\\nu R T_1}{V_1} = \\dfrac{${fmt(a.n)} \\cdot 8{,}31 \\cdot ${fmt(a.T)}}{${fmt(a.V)}} = ${fmt(a.p)}\\ \\text{Па}`,
    ];
    if (s.nB > 0) {
      values.pA = (s.n * R_GAS * a.T) / a.V;
      values.pB = (s.nB * R_GAS * a.T) / a.V;
      explain.push(
        `p = p_A + p_B = ${fmt(values.pA)} + ${fmt(values.pB)} = ${fmt(a.p)}\\ \\text{Па}`,
      );
    }
    const issues = run.issues;
    if (run.path.length > 1 && !run.burst) {
      Object.assign(values, {
        p2: b.p,
        V2: b.V,
        T2: b.T,
        t2C: b.T - T_ZERO_C,
        kp: b.p / a.p,
        kV: b.V / a.V,
        kT: b.T / a.T,
        dp: b.p - a.p,
        dV: b.V - a.V,
        dT: b.T - a.T,
        rho2: (mass + ((b.n - a.n) * s.M) / 1000) / b.V,
        load2: loadAt(s, run, b),
      });
      if (s.process === 'valve') {
        values.n2 = b.n - s.nB;
        values.dm = ((values.n2 - s.n) * s.M) / 1000;
        values.share = values.n2 / s.n;
      }
      const law: Record<GasProcess, string> = {
        isothermal: `p_1V_1 = p_2V_2:\\ p_2 = ${fmt(b.p)}\\ \\text{Па},\\ V_2 = ${fmt(b.V)}\\ \\text{м}^3`,
        isobaric: `\\dfrac{V_1}{T_1} = \\dfrac{V_2}{T_2}:\\ V_2 = ${fmt(b.V)}\\ \\text{м}^3,\\ T_2 = ${fmt(b.T)}\\ \\text{К}`,
        isochoric: `\\dfrac{p_1}{T_1} = \\dfrac{p_2}{T_2}:\\ p_2 = ${fmt(b.p)}\\ \\text{Па},\\ T_2 = ${fmt(b.T)}\\ \\text{К}`,
        combined: `\\dfrac{p_1V_1}{T_1} = \\dfrac{p_2V_2}{T_2}:\\ p_2 = ${fmt(b.p)}\\ \\text{Па},\\ V_2 = ${fmt(b.V)}\\ \\text{м}^3,\\ T_2 = ${fmt(b.T)}\\ \\text{К}`,
        valve: `\\dfrac{p_2}{p_1} = \\dfrac{\\nu_2}{\\nu_1}:\\ p_2 = ${fmt(b.p)}\\ \\text{Па}`,
      };
      explain.push(run.stopped ? `V = V_{упор} = ${fmt(b.V)}\\ \\text{м}^3` : law[s.process]);
    }
    return { values, issues, explain };
  },

  asks: {
    p1: { unit: 'Pa', symbol: 'p₁', digits: 4 },
    p2: { unit: 'Pa', symbol: 'p₂', digits: 4 },
    V1: { unit: 'm3', symbol: 'V₁', digits: 4 },
    V2: { unit: 'm3', symbol: 'V₂', digits: 4 },
    T1: { unit: 'K', symbol: 'T₁', digits: 4 },
    T2: { unit: 'K', symbol: 'T₂', digits: 4 },
    t2C: { unit: 'C', symbol: 't₂', digits: 4 },
    n: { unit: 'mol', symbol: 'ν', digits: 4 },
    m: { unit: 'kg', symbol: 'm', digits: 4 },
    M: { unit: 'g/mol', symbol: 'M', digits: 4 },
    rho1: { unit: 'kg/m3', symbol: 'ρ', digits: 4 },
    kp: { unit: '1', symbol: 'p₂/p₁', digits: 3 },
    kV: { unit: '1', symbol: 'V₂/V₁', digits: 3 },
    kT: { unit: '1', symbol: 'T₂/T₁', digits: 3 },
    dm: { unit: 'kg', symbol: 'Δm', digits: 4 },
    share: { unit: '1', symbol: 'ν₂/ν₁', digits: 3 },
    pA: { unit: 'Pa', symbol: 'p_A', digits: 4 },
  },

  mistake(s, ask, answer) {
    const sol = gas.solve(s);
    const truth = sol.values[ask];
    const close = (x: number) =>
      Number.isFinite(x) && Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9);
    if (truth === undefined || close(truth)) return null;
    const v = sol.values;
    // The same law with temperatures in °C instead of kelvins.
    const c1 = s.T1 - T_ZERO_C;
    const c2 = v.T2 !== undefined ? v.T2 - T_ZERO_C : NaN;
    if (s.process === 'isochoric' || s.process === 'isobaric') {
      const base = s.process === 'isochoric' ? v.p1! : v.V1!;
      if ((ask === 'p2' || ask === 'V2') && c1 !== 0 && close((base * c2) / c1))
        return 'gasCelsius';
      if (ask === 'T2' && v.kp !== undefined) {
        const k = s.process === 'isochoric' ? v.kp : v.kV!;
        if (close(c1 * k) || close(c1 * k + T_ZERO_C)) return 'gasCelsius';
      }
    }
    if (s.process === 'isothermal') {
      if (ask === 'p2' && close((v.p1! * v.V2!) / v.V1!)) return 'gasInverse';
      if (ask === 'V2' && close((v.V1! * v.p2!) / v.p1!)) return 'gasInverse';
    }
    if (s.process === 'combined' && ask === 'V2') {
      if (close((v.V1! * v.p1!) / v.p2!)) return 'gasCombinedT';
      if (close((v.V1! * v.T2!) / v.T1!)) return 'gasCombinedP';
    }
    if (s.process === 'combined' && ask === 'p2') {
      if (close((v.p1! * v.V1!) / v.V2!)) return 'gasCombinedT';
      if (close((v.p1! * v.T2!) / v.T1!)) return 'gasCombinedV';
    }
    if (ask === 'p1' && s.nB > 0 && close(v.pA!)) return 'gasPartial';
    if (ask === 'p1' && close((s.n * R_GAS * c1) / s.V1)) return 'gasCelsius';
    if (ask === 'n' && close((v.p1! * s.V1) / (R_GAS * c1))) return 'gasCelsius';
    if (ask === 'm' && close(s.n * s.M)) return 'gasGrams';
    return null;
  },

  assumptions: ['labs.kit.assumptions.gasIdeal'],
};
