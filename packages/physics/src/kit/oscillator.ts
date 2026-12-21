import { G_DEFAULT, issue, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';
import { COIL_SHARE } from './springs.ts';

/**
 * Ф-18 «Пружинный маятник» (lab specification, ADR-0017): a load on a weightless spring (or two
 * springs in series or in parallel), horizontal on a table or vertical on a stand.
 *
 * Exact, without numerical integration. Between two stops of the load the motion is a harmonic
 * x = c + B·cos(ω(t − t₀) + ψ) with ω = √(k/m): c = 0 without friction, and with dry friction on
 * the table c = ∓μmg/k (the friction force is constant while the load moves one way), so the
 * swing shrinks by 4μmg/k every period; the load stays put when the spring force k|x| is not more
 * than the friction μmg. In a vertical spring the equilibrium is lower by mg/k and the period is
 * the same. x is measured from the equilibrium, positive in the direction of stretching (right on
 * the table, down on the stand).
 *
 * Accidents: a stretch beyond the elastic limit ruins the spring (the motion stops there); a
 * compression to closed coils is a knock, the load bounces back with half its speed.
 */

export const OSC_ORIENTS = ['horizontal', 'vertical'] as const;
export type OscOrient = (typeof OSC_ORIENTS)[number];
export const OSC_CONNECTS = ['single', 'series', 'parallel'] as const;
export type OscConnect = (typeof OSC_CONNECTS)[number];

export const OSC_M_MIN = 0.01;
export const OSC_M_MAX = 50;
export const OSC_K_MIN = 1;
export const OSC_K_MAX = 10_000;
/** Share of the speed kept after a knock of closed coils. */
export const OSC_BOUNCE = 0.5;
const T_SIM_MAX = 120;
const SEG_MAX = 4000;

const stateSchema = z.object({
  orient: z.enum(OSC_ORIENTS).default('horizontal'),
  connect: z.enum(OSC_CONNECTS).default('single'),
  m: z.number().min(OSC_M_MIN).max(OSC_M_MAX).default(0.5),
  /** Stiffness of the first and the second spring, N/m. */
  k: z.number().min(OSC_K_MIN).max(OSC_K_MAX).default(50),
  k2: z.number().min(OSC_K_MIN).max(OSC_K_MAX).default(50),
  /** Initial displacement from the equilibrium (m) and initial velocity (m/s). */
  x0: z.number().min(-5).max(5).default(0.05),
  v0: z.number().min(-100).max(100).default(0),
  /** Friction coefficient of the load on the table (horizontal only). */
  mu: z.number().min(0).max(1).default(0),
  g: z.number().min(0.1).max(30).default(G_DEFAULT),
  /** Free length of each spring (m) and its elastic limit (largest stretch, m). */
  L0: z.number().min(0.02).max(5).default(0.2),
  dlMax: z.number().min(0.001).max(10).default(0.15),
  /** Elastic limit and closed coils are on (tasks switch them off). */
  limits: z.boolean().default(true),
  /** A moment of the task: position and velocity at time t₁, s. */
  t1: z.number().min(0).max(36000).optional(),
  /** A time interval of the task: how many oscillations fit into it, s. */
  duration: z.number().positive().max(36000).optional(),
});
export type OscState = z.infer<typeof stateSchema>;

/** Equivalent stiffness of the springs. */
export function oscStiffness(s: Pick<OscState, 'connect' | 'k' | 'k2'>): number {
  if (s.connect === 'series') return 1 / (1 / s.k + 1 / s.k2);
  if (s.connect === 'parallel') return s.k + s.k2;
  return s.k;
}

/** Share of the system's deformation that falls on each spring. */
function shares(s: OscState, keff: number): number[] {
  if (s.connect === 'series') return [keff / s.k, keff / s.k2];
  if (s.connect === 'parallel') return [1, 1];
  return [1];
}

/** One piece of the motion: x = c + B·cos(ω(t − t0) + psi) on [t0, t1]; B = 0 is rest. */
export interface OscSegment {
  t0: number;
  t1: number;
  c: number;
  B: number;
  psi: number;
}

export interface OscRun {
  omega: number;
  keff: number;
  /** Static stretch of a vertical spring mg/k (0 on the table), m. */
  d0: number;
  /** Friction shift μmg/k, m. */
  fr: number;
  segments: OscSegment[];
  duration: number;
  issues: Issue[];
  /** The moment the load stopped for good (friction) or the spring was ruined. */
  stopAt: number | null;
  end: 'running' | 'stopped' | 'ruined';
}

const TAU = 2 * Math.PI;

/** Earliest phase φ > from with cos φ = q (|q| ≤ 1). */
function nextPhase(from: number, q: number): number {
  const a = Math.acos(Math.max(-1, Math.min(1, q)));
  let best = Infinity;
  for (const base of [a, TAU - a]) {
    // A root right at the start (the load bounced off the coils there) is not a new hit.
    let phi = base + Math.ceil((from - base) / TAU) * TAU;
    while (phi <= from + 1e-7) phi += TAU;
    const p = phi;
    if (p < best) best = p;
  }
  return best;
}

export function runOscillator(s: OscState): OscRun {
  const keff = oscStiffness(s);
  const omega = Math.sqrt(keff / s.m);
  const T = TAU / omega;
  const d0 = s.orient === 'vertical' ? (s.m * s.g) / keff : 0;
  const fr = s.orient === 'horizontal' ? (s.mu * s.m * s.g) / keff : 0;
  const issues: Issue[] = [];
  const duration = Math.min(T_SIM_MAX, Math.max(2, 10.25 * T));
  const shareMax = Math.max(...shares(s, keff));
  // Limits on the displacement x from the equilibrium.
  const xHi = s.limits ? s.dlMax / shareMax - d0 : Infinity;
  const xLo = s.limits ? -((1 - COIL_SHARE) * s.L0) / shareMax - d0 : -Infinity;

  const segments: OscSegment[] = [];
  let end: OscRun['end'] = 'running';
  let stopAt: number | null = null;
  const rest = (t0: number, x: number) => segments.push({ t0, t1: Infinity, c: x, B: 0, psi: 0 });

  if (s.x0 > xHi + 1e-12) {
    issues.push(issue('impossible', 'oscStartRuined', { max: r3(s.dlMax) }));
    rest(0, s.x0);
    return { omega, keff, d0, fr, segments, duration, issues, stopAt, end: 'ruined' };
  }
  if (s.x0 < xLo - 1e-12) {
    issues.push(issue('impossible', 'oscStartCoils', { max: r3((1 - COIL_SHARE) * s.L0) }));
    rest(0, s.x0);
    return { omega, keff, d0, fr, segments, duration, issues, stopAt, end: 'stopped' };
  }

  let t = 0;
  let x = s.x0;
  let v = s.v0;
  let knocked = false;
  for (let i = 0; i < SEG_MAX && t < duration; i++) {
    const still = Math.abs(v) < 1e-12;
    if (still && Math.abs(x) <= fr + 1e-12) {
      // Static friction holds the load (or it is at the equilibrium).
      if (fr > 0 && (i > 0 || s.x0 !== 0)) {
        stopAt = t;
        end = 'stopped';
      }
      break;
    }
    const dir = still ? -Math.sign(x) : Math.sign(v);
    const c = -fr * dir;
    const B = Math.hypot(x - c, v / omega);
    const psi = Math.atan2(-v / omega, x - c);
    // With friction the piece lasts until the next stop (sin φ = 0).
    let phiEnd = Infinity;
    if (fr > 0) {
      const n = Math.ceil(psi / Math.PI + 1e-9);
      phiEnd = n * Math.PI;
      if (phiEnd - psi < 1e-9) phiEnd += Math.PI;
    }
    // Earliest limit on this piece.
    let hit: 'hi' | 'lo' | null = null;
    let phiHit = Infinity;
    if (c + B > xHi + 1e-12) {
      const p = nextPhase(psi, (xHi - c) / B);
      if (p < phiHit) [phiHit, hit] = [p, 'hi'];
    }
    if (c - B < xLo - 1e-12) {
      const p = nextPhase(psi, (xLo - c) / B);
      if (p < phiHit) [phiHit, hit] = [p, 'lo'];
    }
    const phiStop = Math.min(phiEnd, phiHit);
    const t1 = Number.isFinite(phiStop) ? t + (phiStop - psi) / omega : Infinity;
    segments.push({ t0: t, t1, c, B, psi });
    if (!Number.isFinite(t1)) break;
    const xe = c + B * Math.cos(phiStop);
    const ve = -B * omega * Math.sin(phiStop);
    t = t1;
    if (hit === 'hi' && phiHit <= phiEnd) {
      issues.push(issue('accident', 'oscRuined', { max: r3(s.dlMax), t: r3(t) }));
      end = 'ruined';
      stopAt = t;
      rest(t, xHi);
      return { omega, keff, d0, fr, segments, duration, issues, stopAt, end };
    }
    if (hit === 'lo' && phiHit <= phiEnd) {
      if (!knocked) issues.push(issue('accident', 'oscCoils', { t: r3(t) }));
      knocked = true;
      x = xLo;
      v = -OSC_BOUNCE * ve;
      continue;
    }
    x = xe;
    v = fr > 0 ? 0 : ve;
  }
  const last = segments[segments.length - 1];
  if (!last || Number.isFinite(last.t1)) rest(t, x);
  return { omega, keff, d0, fr, segments, duration, issues, stopAt, end };
}

export interface OscSample {
  t: number;
  /** Displacement from the equilibrium (m), velocity (m/s), acceleration (m/s²). */
  x: number;
  v: number;
  a: number;
}

/** Exact position at time t. */
export function oscAt(run: OscRun, t: number): OscSample {
  const S = run.segments;
  let lo = 0;
  let hi = S.length - 1;
  while (hi > lo) {
    const mid = (lo + hi + 1) >> 1;
    if (S[mid]!.t0 <= t) lo = mid;
    else hi = mid - 1;
  }
  const g = S[lo]!;
  if (g.B === 0) return { t, x: g.c, v: 0, a: 0 };
  const tt = Math.min(Math.max(t, g.t0), g.t1);
  const phi = run.omega * (tt - g.t0) + g.psi;
  const x = g.c + g.B * Math.cos(phi);
  return {
    t,
    x,
    v: -g.B * run.omega * Math.sin(phi),
    a: -run.omega * run.omega * (x - g.c),
  };
}

/** Full oscillations counted up to time t. */
export const oscCount = (run: OscRun, t: number) =>
  Math.floor(((Math.min(t, run.stopAt ?? Infinity) + 1e-9) * run.omega) / TAU);

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const fmt = (x: number) => String(Number(x.toPrecision(4))).replace('.', '{,}');
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Amplitude and initial phase of x = A·cos(ωt + φ₀) without friction. */
export function oscAmplitude(s: OscState): { A: number; phi0: number } {
  const w = Math.sqrt(oscStiffness(s) / s.m);
  return { A: Math.hypot(s.x0, s.v0 / w), phi0: Math.atan2(-s.v0 / w, s.x0) };
}

export const oscillator: KitLab<OscState> = {
  code: 'spring-oscillator',
  specId: 'Ф-18',
  stateSchema,
  limits: {},
  defaultState: () => stateSchema.parse({}),

  fromPreset(p: Preset): OscState {
    const v = p.values;
    const orient = (OSC_ORIENTS as readonly string[]).includes(String(p.options.orient))
      ? (p.options.orient as OscOrient)
      : 'horizontal';
    const connect = (OSC_CONNECTS as readonly string[]).includes(String(p.options.connect))
      ? (p.options.connect as OscConnect)
      : 'single';
    const g = v.g !== undefined ? clamp(v.g, 0.1, 30) : G_DEFAULT;
    // ω from a period, a frequency or ω itself.
    const w =
      v.omega !== undefined
        ? v.omega
        : v.T !== undefined
          ? TAU / v.T
          : v.nu !== undefined
            ? TAU * v.nu
            : // …or from the amplitude and the largest speed or acceleration.
              v.A !== undefined && v.vmax !== undefined
              ? v.vmax / v.A
              : v.A !== undefined && v.amax !== undefined
                ? Math.sqrt(v.amax / v.A)
                : undefined;
    let m = v.m;
    let keff: number | undefined;
    const k2 = v.k2 ?? 50;
    if (v.k !== undefined) keff = oscStiffness({ connect, k: v.k, k2 });
    else if (v.keff !== undefined) keff = v.keff;
    else if (v.E !== undefined && v.A !== undefined) keff = (2 * v.E) / (v.A * v.A);
    // Only ω or only the static stretch is known: any mass will do, take the default one.
    if (keff === undefined && (w !== undefined || v.dl0 !== undefined)) m ??= 0.5;
    if (keff === undefined && m !== undefined && w !== undefined) keff = m * w * w;
    if (keff === undefined && m !== undefined && v.dl0 !== undefined) keff = (m * g) / v.dl0;
    if (m === undefined && keff !== undefined && w !== undefined) m = keff / (w * w);
    if (m === undefined && keff !== undefined && v.dl0 !== undefined) m = (keff * v.dl0) / g;
    m = clamp(m ?? 0.5, OSC_M_MIN, OSC_M_MAX);
    keff ??= 50;
    // The first spring from the equivalent stiffness.
    const k =
      v.k ??
      (connect === 'series' ? 1 / (1 / keff - 1 / k2) : connect === 'parallel' ? keff - k2 : keff);
    const base = {
      orient,
      connect,
      m,
      g,
      k: clamp(k, OSC_K_MIN, OSC_K_MAX),
      k2: clamp(k2, 1, 1e4),
    };
    const kk = oscStiffness(base);
    const ww = Math.sqrt(kk / m);
    // The swing: amplitude (and phase), x₀ and v₀, the largest speed, acceleration or energy.
    let x0 = 0.05;
    let v0 = 0;
    if (v.x0 !== undefined || v.v0 !== undefined) {
      x0 = v.x0 ?? 0;
      v0 = v.v0 ?? 0;
    } else {
      const A =
        v.A ??
        (v.vmax !== undefined
          ? v.vmax / ww
          : v.amax !== undefined
            ? v.amax / (ww * ww)
            : v.E !== undefined
              ? Math.sqrt((2 * v.E) / kk)
              : v.Fmax !== undefined && orient === 'horizontal'
                ? v.Fmax / kk
                : 0.05);
      const phi = v.phi ?? 0;
      x0 = A * Math.cos(phi);
      v0 = -A * ww * Math.sin(phi);
    }
    const limits = p.options.limits === true || p.options.limits === 'true';
    return stateSchema.parse({
      ...base,
      x0: clamp(x0, -5, 5),
      v0: clamp(v0, -100, 100),
      mu: v.mu !== undefined ? clamp(v.mu, 0, 1) : 0,
      limits,
      L0: v.L0 !== undefined ? clamp(v.L0, 0.02, 5) : 0.2,
      ...(v.dlMax !== undefined ? { dlMax: clamp(v.dlMax, 0.001, 10) } : {}),
      ...(v.t !== undefined ? { t1: clamp(v.t, 0, 36000) } : {}),
      ...(v.duration !== undefined ? { duration: clamp(v.duration, 0.01, 36000) } : {}),
    });
  },

  solve(s) {
    const run = runOscillator(s);
    const { keff, omega, d0, fr } = run;
    const T = TAU / omega;
    const { A, phi0 } = oscAmplitude(s);
    const first = run.segments[0]!;
    const values: Record<string, number> = {
      k: s.k,
      keff,
      m: s.m,
      omega,
      T,
      nu: 1 / T,
      A,
      phi0,
      E: (keff * A * A) / 2,
      vmax: first.B * omega,
      amax: first.B * omega * omega,
      Fmax: keff * (d0 + A),
    };
    const issues = [...run.issues];
    const explain: string[] = [];
    if (s.connect === 'series')
      explain.push(
        `k = \\dfrac{k_1 k_2}{k_1 + k_2} = \\dfrac{${fmt(s.k)} \\cdot ${fmt(s.k2)}}{${fmt(s.k)} + ${fmt(s.k2)}} = ${fmt(keff)}\\ \\text{Н/м}`,
      );
    if (s.connect === 'parallel')
      explain.push(`k = k_1 + k_2 = ${fmt(s.k)} + ${fmt(s.k2)} = ${fmt(keff)}\\ \\text{Н/м}`);
    explain.push(
      `T = 2\\pi\\sqrt{\\dfrac{m}{k}} = 2\\pi\\sqrt{\\dfrac{${fmt(s.m)}}{${fmt(keff)}}} = ${fmt(T)}\\ \\text{с}`,
      `\\omega = \\dfrac{2\\pi}{T} = ${fmt(omega)}\\ \\text{рад/с}`,
    );
    if (s.orient === 'vertical') {
      values.dl0 = d0;
      explain.push(
        `\\Delta l_0 = \\dfrac{mg}{k} = \\dfrac{${fmt(s.m)} \\cdot ${fmt(s.g)}}{${fmt(keff)}} = ${fmt(d0)}\\ \\text{м}`,
      );
      issues.push(issue('note', 'oscVerticalShift', { d: r3(d0) }));
    }
    if (A < 1e-12) issues.push(issue('note', 'oscAtRest'));
    if (fr === 0) {
      explain.push(
        `A = \\sqrt{x_0^2 + \\left(\\dfrac{v_0}{\\omega}\\right)^2} = ${fmt(A)}\\ \\text{м}`,
        `v_{max} = A\\omega = ${fmt(values.vmax!)}\\ \\text{м/с}`,
        `E = \\dfrac{kA^2}{2} = ${fmt(values.E!)}\\ \\text{Дж}`,
      );
    } else {
      values.dA = 4 * fr;
      explain.push(
        `\\Delta A = \\dfrac{4\\mu m g}{k} = ${fmt(4 * fr)}\\ \\text{м}\\ \\text{за период}`,
      );
      if (run.stopAt !== null && run.end === 'stopped') {
        values.tStop = run.stopAt;
        const last = run.segments[run.segments.length - 1]!;
        values.xStop = last.c;
        issues.push(issue('note', 'oscStopped', { t: r3(run.stopAt), x: r3(last.c) }));
      }
    }
    if (s.t1 !== undefined) {
      const at = oscAt(run, s.t1);
      values.x = at.x;
      values.v = at.v;
      values.a = at.a;
      if (fr === 0)
        explain.push(
          `x = A\\cos(\\omega t + \\varphi_0) = ${fmt(A)}\\cos(${fmt(omega)} \\cdot ${fmt(s.t1)} + ${fmt(phi0)}) = ${fmt(at.x)}\\ \\text{м}`,
        );
    }
    if (s.duration !== undefined) {
      values.N = s.duration / T;
      explain.push(`N = \\dfrac{t}{T} = \\dfrac{${fmt(s.duration)}}{${fmt(T)}} = ${fmt(values.N)}`);
    }
    return { values, issues, explain };
  },

  asks: {
    T: { unit: 's', symbol: 'T', digits: 3 },
    nu: { unit: 'Hz', symbol: 'ν', digits: 3 },
    omega: { unit: 'rad/s', symbol: 'ω', digits: 3 },
    k: { unit: 'N/m', symbol: 'k', digits: 3 },
    keff: { unit: 'N/m', symbol: 'k', digits: 3 },
    m: { unit: 'kg', symbol: 'm', digits: 3 },
    A: { unit: 'm', symbol: 'A', digits: 3 },
    vmax: { unit: 'm/s', symbol: 'vₘₐₓ', digits: 3 },
    amax: { unit: 'm/s2', symbol: 'aₘₐₓ', digits: 3 },
    E: { unit: 'J', symbol: 'E', digits: 3 },
    Fmax: { unit: 'N', symbol: 'Fₘₐₓ', digits: 3 },
    dl0: { unit: 'm', symbol: 'Δl₀', digits: 3 },
    x: { unit: 'm', symbol: 'x', digits: 3 },
    v: { unit: 'm/s', symbol: 'v', digits: 3 },
    N: { unit: '1', symbol: 'N', digits: 2 },
    dA: { unit: 'm', symbol: 'ΔA', digits: 3 },
  },

  mistake(s, ask, answer) {
    const sol = oscillator.solve(s);
    const truth = sol.values[ask];
    const close = (x: number) =>
      Number.isFinite(x) && Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9);
    if (truth === undefined || close(truth)) return null;
    const keff = sol.values.keff!;
    const { A, phi0 } = oscAmplitude(s);
    const w = sol.values.omega!;
    const T = sol.values.T!;
    const other: OscConnect | null =
      s.connect === 'series' ? 'parallel' : s.connect === 'parallel' ? 'series' : null;
    const kOther = other ? oscStiffness({ connect: other, k: s.k, k2: s.k2 }) : NaN;
    if (ask === 'T') {
      if (close(Math.sqrt(s.m / keff))) return 'oscNoTwoPi';
      if (close(TAU * Math.sqrt(keff / s.m))) return 'oscKOverM';
      if (close(1 / T)) return 'frequencyForPeriod';
      if (other && close(TAU * Math.sqrt(s.m / kOther))) return 'springsSwapped';
    }
    if (ask === 'nu' && close(T)) return 'frequencyForPeriod';
    if (ask === 'omega' && close(1 / T)) return 'oscOmegaIsNu';
    if (ask === 'keff' || ask === 'k') {
      if (close((TAU * s.m) / T)) return 'oscNoSquare';
      if (other && close(kOther)) return 'springsSwapped';
    }
    if (ask === 'm' && close((keff * T) / TAU)) return 'oscNoSquare';
    if (ask === 'vmax' && close(A * w * w)) return 'oscAccelForSpeed';
    if (ask === 'amax' && close(A * w)) return 'oscSpeedForAccel';
    if (ask === 'E') {
      if (close(keff * A * A)) return 'energyHalf';
      if (close((keff * A) / 2)) return 'energySquare';
    }
    if (ask === 'dl0' && close(s.m / keff)) return 'forgotG';
    if (ask === 'Fmax' && s.orient === 'vertical' && close(keff * A)) return 'oscForgotWeight';
    if (ask === 'x' && s.t1 !== undefined && sol.values.dA === undefined) {
      const deg = A * Math.cos(((w * s.t1 + phi0) * Math.PI) / 180);
      if (close(deg)) return 'oscDegMode';
    }
    return null;
  },

  assumptions: ['labs.kit.assumptions.springsIdeal', 'labs.kit.assumptions.oscExact'],
};
