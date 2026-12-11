import { G_DEFAULT, issue, rk4Step, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-17 «Математический маятник» (lab specification, wave 0).
 *
 * The exact equation θ'' = −(g/l)·sinθ − 2βθ' is integrated with RK4 (step ≤ T/1000), and the
 * period of an undamped swing is also found exactly: T = 2π√(l/g) / AGM(1, cos(θₐ/2)). In a lift
 * and in an accelerating wagon everything happens in the frame of the cabin with the effective
 * gravity g + a (vertical) or √(g² + a²) (horizontal; the string hangs tilted by atan(a/g)); angles
 * are measured from that effective vertical. A string cannot push: when its tension would be
 * negative the bob leaves the circle and flies along a parabola until the string is taut again,
 * where the radial velocity is lost in a jerk. A string stronger than its strength breaks.
 */

export const PENDULUM_FRAMES = ['lab', 'elevator', 'wagon'] as const;
export type SwingFrame = (typeof PENDULUM_FRAMES)[number];

/** g presets of the scene: Earth as in tasks, Earth table, Moon, Mars. */
export const PLANETS = [
  { key: 'earth', g: 10 },
  { key: 'earthExact', g: 9.8 },
  { key: 'moon', g: 1.62 },
  { key: 'mars', g: 3.7 },
] as const;

export const PENDULUM_L_MIN = 0.05;
export const PENDULUM_L_MAX = 20;
export const THREAD_STRENGTHS = [5, 20, 100] as const;
const T_SIM_MAX = 120;

const stateSchema = z.object({
  l: z.number().min(PENDULUM_L_MIN).max(PENDULUM_L_MAX).default(1),
  m: z.number().min(0.01).max(10).default(0.5),
  /** Release angle from the effective vertical, degrees. */
  angle: z.number().min(0).max(179).default(10),
  /** Initial speed of the bob (perpendicular to the string), m/s. */
  v0: z.number().min(0).max(50).default(0),
  g: z.number().min(0.1).max(30).default(G_DEFAULT),
  frame: z.enum(PENDULUM_FRAMES).default('lab'),
  /** Lift: acceleration up (negative — down); wagon: forward acceleration, m/s². */
  a: z.number().min(-30).max(30).default(0),
  /** Damping β, 1/s (θ'' … − 2βθ'). */
  damping: z.number().min(0).max(5).default(0),
  strength: z.number().positive().optional(),
  /** A time interval of the task: how many oscillations fit into it. */
  duration: z.number().positive().max(36000).optional(),
});
export type SwingState = z.infer<typeof stateSchema>;

/** Effective gravity in the cabin and the tilt of its vertical (wagon), rad. */
export function effectiveG(s: SwingState): { g: number; tilt: number } {
  if (s.frame === 'elevator') return { g: s.g + s.a, tilt: 0 };
  if (s.frame === 'wagon') return { g: Math.hypot(s.g, s.a), tilt: Math.atan2(s.a, s.g) };
  return { g: s.g, tilt: 0 };
}

function agm(a: number, b: number): number {
  for (let i = 0; i < 60 && Math.abs(a - b) > 1e-15 * a; i++)
    [a, b] = [(a + b) / 2, Math.sqrt(a * b)];
  return a;
}

/** Exact period of an undamped swing with amplitude θa (rad, < π). */
export function swingPeriod(l: number, g: number, amp: number): number {
  return (2 * Math.PI * Math.sqrt(l / g)) / agm(1, Math.cos(amp / 2));
}

export interface SwingSample {
  t: number;
  /** Angle of the string from the effective vertical (rad), position in the cabin (m, y down). */
  theta: number;
  x: number;
  y: number;
  /** Speed of the bob, m/s, and string tension, N (0 when slack or broken). */
  v: number;
  T: number;
  mode: 'taut' | 'free' | 'broken';
}

export interface SwingRun {
  samples: SwingSample[];
  duration: number;
  issues: Issue[];
  /** Amplitude from energy (rad); NaN for a full turn. */
  amp: number;
  /** Relative energy drift of the undamped taut motion (model self-check). */
  drift: number;
  /** Upward zero crossings of θ: oscillation counter. */
  crossings: number[];
  geff: number;
  tilt: number;
}

/** The motion over ~10 periods (for the «10 колебаний» stopwatch), at most 120 s. */
export function runSwing(s: SwingState): SwingRun {
  const { g: geff, tilt } = effectiveG(s);
  const issues: Issue[] = [];
  const { l, m } = s;
  if (geff <= 1e-9) {
    issues.push(issue('note', 'weightless'));
    const th = (s.angle * Math.PI) / 180;
    const p = { theta: th, x: l * Math.sin(th), y: l * Math.cos(th) };
    return {
      samples: [
        { t: 0, ...p, v: s.v0, T: 0, mode: 'taut' },
        { t: 4, ...p, v: s.v0, T: 0, mode: 'taut' },
      ],
      duration: 4,
      issues,
      amp: NaN,
      drift: 0,
      crossings: [],
      geff,
      tilt,
    };
  }
  const th0 = (s.angle * Math.PI) / 180;
  const cosA = Math.cos(th0) - (s.v0 * s.v0) / (2 * geff * l);
  const amp = cosA < -1 ? NaN : Math.acos(cosA);
  const T0 = 2 * Math.PI * Math.sqrt(l / geff);
  const Tref = Number.isFinite(amp) && amp < Math.PI - 1e-3 ? swingPeriod(l, geff, amp) : T0;
  const duration = Math.min(T_SIM_MAX, Math.max(4, 10.25 * Tref));
  const h = Math.min(T0 / 1000, 0.01);
  const every = Math.max(1, Math.round(duration / h / 1500));
  const w2 = geff / l;
  const beta = s.damping;

  const samples: SwingSample[] = [];
  const crossings: number[] = [];
  let mode: SwingSample['mode'] = 'taut';
  // taut: [θ, ω]; free / broken: [x, y, vx, vy] in the cabin, y down from the pivot.
  let y: number[] = [th0, s.v0 / l];
  let t = 0;
  let step = 0;
  let slackSeen = false;
  let broke = false;
  const E0 = 0.5 * s.v0 * s.v0 - geff * l * Math.cos(th0);
  let drift = 0;

  const fTaut = (_: number, q: readonly number[]) => [
    q[1]!,
    -w2 * Math.sin(q[0]!) - 2 * beta * q[1]!,
  ];
  const fFree = (_: number, q: readonly number[]) => [q[2]!, q[3]!, 0, geff];
  const tension = (q: readonly number[]) => m * (l * q[1]! * q[1]! + geff * Math.cos(q[0]!));

  const push = () => {
    if (mode === 'taut') {
      const [th, om] = y as [number, number];
      samples.push({
        t,
        theta: th,
        x: l * Math.sin(th),
        y: l * Math.cos(th),
        v: Math.abs(om) * l,
        T: tension(y),
        mode,
      });
    } else {
      const [x, yy, vx, vy] = y as [number, number, number, number];
      samples.push({ t, theta: Math.atan2(x, yy), x, y: yy, v: Math.hypot(vx, vy), T: 0, mode });
    }
  };
  push();

  while (t < duration - 1e-12) {
    const dt = Math.min(h, duration - t);
    if (mode === 'taut') {
      const next = rk4Step(fTaut, t, y, dt);
      const Tn = tension(next);
      if (s.strength !== undefined && Tn > s.strength) {
        issues.push(issue('accident', 'threadBroke', { T: round(Tn), max: s.strength }));
        broke = true;
        const [th, om] = next as [number, number];
        // The bob flies off along the tangent.
        y = [l * Math.sin(th), l * Math.cos(th), l * om * Math.cos(th), -l * om * Math.sin(th)];
        mode = 'broken';
        t += dt;
        push();
        continue;
      }
      if (Tn < 0) {
        if (!slackSeen) issues.push(issue('note', 'threadSlack'));
        slackSeen = true;
        const [th, om] = y as [number, number];
        y = [l * Math.sin(th), l * Math.cos(th), l * om * Math.cos(th), -l * om * Math.sin(th)];
        mode = 'free';
        continue;
      }
      if (y[0]! < 0 && next[0]! >= 0 && next[1]! > 0)
        crossings.push(t + (dt * -y[0]!) / (next[0]! - y[0]!));
      y = next;
      if (beta === 0 && !slackSeen) {
        const E = 0.5 * l * l * y[1]! * y[1]! - geff * l * Math.cos(y[0]!);
        drift = Math.max(drift, Math.abs(E - E0) / Math.max(geff * l, 1e-9));
      }
    } else {
      const next = rk4Step(fFree, t, y, dt);
      if (mode === 'free' && Math.hypot(next[0]!, next[1]!) >= l) {
        // The string is taut again: the radial velocity is lost in a jerk.
        const [x, yy, vx, vy] = next as [number, number, number, number];
        const th = Math.atan2(x, yy);
        const om = (vx * Math.cos(th) - vy * Math.sin(th)) / l;
        y = [th, om];
        mode = 'taut';
        t += dt;
        push();
        continue;
      }
      y = next;
      if (mode === 'broken' && y[1]! > l + 3) break;
    }
    t += dt;
    if (++step % every === 0) push();
  }
  if (samples[samples.length - 1]!.t < t) push();
  if (!broke && !slackSeen && !Number.isFinite(amp)) issues.push(issue('note', 'loop'));
  return { samples, duration: t, issues, amp, drift, crossings, geff, tilt };
}

/** Linear interpolation of the run at time t. */
export function swingAt(run: SwingRun, t: number): SwingSample {
  const S = run.samples;
  if (t <= S[0]!.t) return S[0]!;
  if (t >= S[S.length - 1]!.t) return S[S.length - 1]!;
  let lo = 0;
  let hi = S.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (S[mid]!.t <= t) lo = mid;
    else hi = mid;
  }
  const a = S[lo]!;
  const b = S[hi]!;
  const k = (t - a.t) / (b.t - a.t || 1);
  const mix = (p: number, q: number) => p + (q - p) * k;
  return {
    t,
    theta: mix(a.theta, b.theta),
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    v: mix(a.v, b.v),
    T: mix(a.T, b.T),
    mode: k < 0.5 ? a.mode : b.mode,
  };
}

/** Full oscillations counted by the stopwatch up to time t. */
export const oscillationsBy = (run: SwingRun, t: number) =>
  Math.max(0, run.crossings.filter((c) => c <= t).length - 1);

const round = (x: number) => Math.round(x * 1000) / 1000;
const fmt = (x: number) => String(Number(x.toPrecision(4))).replace('.', '{,}');

export const swing: KitLab<SwingState> = {
  code: 'pendulum',
  specId: 'Ф-17',
  stateSchema,
  limits: {},
  defaultState: () => stateSchema.parse({}),

  fromPreset(p: Preset): SwingState {
    const v = p.values;
    const frame = (PENDULUM_FRAMES as readonly string[]).includes(String(p.options.frame))
      ? (p.options.frame as SwingFrame)
      : 'lab';
    const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
    const base = stateSchema.parse({
      frame,
      g: v.g !== undefined ? clamp(v.g, 0.1, 30) : G_DEFAULT,
      a: v.a !== undefined ? clamp(v.a, -30, 30) : 0,
      m: v.m !== undefined ? clamp(v.m, 0.01, 10) : 0.5,
      // Small oscillations in tasks: 5° keeps the exact period within 0,05 % of the formula.
      angle: v.angle !== undefined ? clamp(v.angle, 0, 179) : 5,
      v0: v.v0 !== undefined ? clamp(v.v0, 0, 50) : 0,
      ...(v.strength !== undefined ? { strength: v.strength } : {}),
      ...(v.duration !== undefined ? { duration: clamp(v.duration, 0.01, 36000) } : {}),
    });
    // A task may give the period instead of the length.
    const l =
      v.l !== undefined
        ? v.l
        : v.T !== undefined
          ? effectiveG(base).g * (v.T / (2 * Math.PI)) ** 2
          : 1;
    return { ...base, l: clamp(l, PENDULUM_L_MIN, PENDULUM_L_MAX) };
  },

  solve(s) {
    const run = runSwing(s);
    const values: Record<string, number> = { l: s.l, geff: run.geff };
    const explain: string[] = [];
    const issues = [...run.issues];
    if (run.geff <= 1e-9) return { values, issues, explain };

    const ampOk = Number.isFinite(run.amp) && run.amp <= Math.PI / 2 + 1e-9;
    const Tf = 2 * Math.PI * Math.sqrt(s.l / run.geff);
    values.Tformula = Tf;
    if (s.frame === 'elevator')
      explain.push(
        `g_{эф} = g + a = ${fmt(s.g)} + (${fmt(s.a)}) = ${fmt(run.geff)}\\ \\text{м/с}^2`,
      );
    if (s.frame === 'wagon')
      explain.push(
        `g_{эф} = \\sqrt{g^2 + a^2} = \\sqrt{${fmt(s.g)}^2 + ${fmt(s.a)}^2} = ${fmt(run.geff)}\\ \\text{м/с}^2`,
      );
    const gs = s.frame === 'lab' ? 'g' : 'g_{эф}';
    explain.push(
      `T_0 = 2\\pi\\sqrt{\\dfrac{l}{${gs}}} = 2\\pi\\sqrt{\\dfrac{${fmt(s.l)}}{${fmt(run.geff)}}} = ${fmt(Tf)}\\ \\text{с}`,
    );

    if (ampOk && s.damping === 0) {
      const T = swingPeriod(s.l, run.geff, run.amp);
      values.T = T;
      const deg = (run.amp * 180) / Math.PI;
      if (deg > 10) {
        issues.push(
          issue('note', 'largeAngle', { deg: Math.round(deg), pct: round((T / Tf - 1) * 100) }),
        );
        explain.push(
          `\\text{При } \\alpha_0 = ${Math.round(deg)}^\\circ\\ T = ${fmt(T)}\\ \\text{с — на } ${fmt((T / Tf - 1) * 100)}\\,\\%\\ \\text{больше}`,
        );
      }
    } else if (run.crossings.length >= 2) {
      const c = run.crossings;
      values.T = (c[c.length - 1]! - c[0]!) / (c.length - 1);
    }
    if (values.T !== undefined) {
      values.nu = 1 / values.T;
      explain.push(`\\nu = \\dfrac{1}{T} = ${fmt(values.nu)}\\ \\text{Гц}`);
      if (s.duration !== undefined) {
        values.N = s.duration / values.T;
        explain.push(
          `N = \\dfrac{t}{T} = \\dfrac{${fmt(s.duration)}}{${fmt(values.T)}} = ${fmt(values.N)}`,
        );
      }
    }
    if (ampOk || !Number.isFinite(run.amp)) {
      const th0 = (s.angle * Math.PI) / 180;
      const v2 = s.v0 * s.v0 + 2 * run.geff * s.l * (1 - Math.cos(th0));
      values.vmax = Math.sqrt(v2);
      values.tension = s.m * (run.geff + v2 / s.l);
      values.energy = (s.m * v2) / 2;
      explain.push(
        `v = \\sqrt{2 ${gs} l (1 - \\cos\\alpha_0)} = ${fmt(values.vmax)}\\ \\text{м/с}`,
        `T_н = m\\left(${gs} + \\dfrac{v^2}{l}\\right) = ${fmt(values.tension)}\\ \\text{Н}`,
      );
    }
    return { values, issues, explain };
  },

  asks: {
    T: { unit: 's', symbol: 'T', digits: 3 },
    nu: { unit: 'Hz', symbol: 'ν', digits: 3 },
    l: { unit: 'm', symbol: 'l', digits: 3 },
    vmax: { unit: 'm/s', symbol: 'v', digits: 3 },
    tension: { unit: 'N', symbol: 'Tₙ', digits: 3 },
    energy: { unit: 'J', symbol: 'E', digits: 3 },
    N: { unit: '1', symbol: 'N', digits: 2 },
  },

  mistake(s, ask, answer) {
    const sol = swing.solve(s);
    const truth = sol.values[ask];
    const close = (x: number) =>
      Number.isFinite(x) && Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9);
    if (truth === undefined || close(truth)) return null;
    const { g: geff } = effectiveG(s);
    const period = (g: number) => 2 * Math.PI * Math.sqrt(s.l / g);
    if (ask === 'T') {
      if (close(Math.sqrt(s.l / geff))) return 'noTwoPi';
      if (close(2 * Math.PI * Math.sqrt(geff / s.l))) return 'gOverL';
      if (close(1 / truth)) return 'frequencyForPeriod';
      if (s.frame === 'wagon' && close(period(s.g + Math.abs(s.a)))) return 'accelAdded';
      if (s.frame !== 'lab' && close(period(s.g))) return 'gNotEffective';
    }
    if (ask === 'nu' && sol.values.T !== undefined && close(sol.values.T))
      return 'frequencyForPeriod';
    if (ask === 'l' && sol.values.T !== undefined && close((geff * sol.values.T) / (2 * Math.PI)))
      return 'lengthNoSquare';
    if (ask === 'vmax' && close(Math.sqrt(2 * geff * s.l))) return 'speedNoCos';
    if (ask === 'tension' && close(s.m * geff)) return 'tensionIsWeight';
    return null;
  },

  assumptions: [
    'labs.kit.assumptions.ropeIdeal',
    'labs.kit.assumptions.materialPoint',
    'labs.kit.assumptions.noAir',
  ],
};
