import { issue, overLimits, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-02 «Равноускоренное движение» (lab specification, wave 1).
 * A straight road (or a rail with light gates); up to two bodies, each with x0, v0, a and its own
 * start time. x(t) = x0 + v0·τ + a·τ²/2 exactly. In the «brake» mode a body that decelerates stops
 * at v = 0 and stays (brakes do not pull back); in the «const» mode it turns back like a body
 * thrown up. SI inside: m, m/s, m/s², s.
 */

export const ACCEL_V_MAX = 60;
export const ACCEL_A_MAX = 20;
export const ACCEL_T_MAX = 120;
export const ACCEL_X_MAX = 1e4;
export const ACCEL_LIMITS = { body: 2, gate: 5 };

export const ACCEL_VEHICLES = ['car', 'cart'] as const;

const bodySchema = z.object({
  vehicle: z.enum(ACCEL_VEHICLES).default('car'),
  x0: z.number().min(-ACCEL_X_MAX).max(ACCEL_X_MAX).default(0),
  v0: z.number().min(-ACCEL_V_MAX).max(ACCEL_V_MAX).default(0),
  a: z.number().min(-ACCEL_A_MAX).max(ACCEL_A_MAX).default(0),
  /** Start time, s: before it the body stands at x0. */
  start: z.number().min(0).max(ACCEL_T_MAX).default(0),
});
export type AccelBody = z.infer<typeof bodySchema>;

const xSchema = z.number().min(-ACCEL_X_MAX).max(ACCEL_X_MAX);

const stateSchema = z.object({
  mode: z.enum(['brake', 'const']).default('brake'),
  /** Units of speed in the controls and readouts. */
  display: z.enum(['si', 'kmh']).default('si'),
  /** Observation time, s. */
  T: z.number().positive().max(ACCEL_T_MAX).default(10),
  bodies: z.array(bodySchema).min(1).max(4),
  /** Light gates: positions along the road, m. */
  gates: z.array(xSchema).max(8).default([]),
  stopLine: xSchema.optional(),
  obstacle: xSchema.optional(),
  /** «Путь за n-ю секунду». */
  n: z.number().int().min(1).max(ACCEL_T_MAX).optional(),
  /** Data of the task that the model checks: the speed and the path at the time T. */
  vEnd: z.number().min(-1e3).max(1e3).optional(),
  sEnd: z.number().min(0).max(1e5).optional(),
});
export type AccelState = z.infer<typeof stateSchema>;
export type AccelMode = AccelState['mode'];

const EPS = 1e-9;

/** Motion of one body: closed formulas with the stop (brake mode) or the turn (const mode). */
export interface Motion {
  /** Time (from the start of the experiment) when v = 0 while decelerating, if it happens. */
  tZero: number | null;
  stops: boolean;
  x: (t: number) => number;
  v: (t: number) => number;
  path: (t: number) => number;
}

export function motion(b: AccelBody, mode: AccelMode): Motion {
  const decel = b.v0 !== 0 && b.a !== 0 && Math.sign(b.a) !== Math.sign(b.v0);
  const tz = decel ? -b.v0 / b.a : null;
  const stops = decel && mode === 'brake';
  const raw = (tau: number) => b.x0 + b.v0 * tau + (b.a * tau * tau) / 2;
  const tauOf = (t: number) => {
    const tau = Math.max(0, t - b.start);
    return stops && tau > tz! ? tz! : tau;
  };
  const x = (t: number) => raw(tauOf(t));
  const v = (t: number) => {
    if (t < b.start) return 0;
    const tau = t - b.start;
    if (stops && tau >= tz!) return 0;
    return b.v0 + b.a * tau;
  };
  const path = (t: number) => {
    const tau = tauOf(t);
    if (tz !== null && tau > tz) return Math.abs(raw(tz) - b.x0) + Math.abs(raw(tau) - raw(tz));
    return Math.abs(raw(tau) - b.x0);
  };
  return { tZero: tz === null ? null : b.start + tz, stops, x, v, path };
}

/** First time ≥ the start when the body is at X (null if never). */
export function reachTime(b: AccelBody, mode: AccelMode, X: number): number | null {
  const m = motion(b, mode);
  const c = b.x0 - X;
  if (Math.abs(c) < 1e-12) return b.start;
  const roots: number[] = [];
  if (Math.abs(b.a) < 1e-12) {
    if (b.v0 !== 0) roots.push(-c / b.v0);
  } else {
    const D = b.v0 * b.v0 - 2 * b.a * c;
    if (D >= 0) {
      const r = Math.sqrt(D);
      roots.push((-b.v0 - r) / b.a, (-b.v0 + r) / b.a);
    }
  }
  const limit = m.stops ? m.tZero! - b.start + 1e-9 : Infinity;
  const ok = roots.filter((r) => r >= -1e-12 && r <= limit).sort((p, q) => p - q);
  return ok.length ? b.start + Math.max(0, ok[0]!) : null;
}

/** First moment after both starts when the bodies are at the same point. */
export function meeting(
  a: AccelBody,
  b: AccelBody,
  mode: AccelMode,
  horizon = ACCEL_T_MAX,
): { t: number; x: number } | null {
  const ma = motion(a, mode);
  const mb = motion(b, mode);
  const gap = (t: number) => ma.x(t) - mb.x(t);
  const t0 = Math.max(a.start, b.start);
  const N = 6000;
  const dt = (horizon - t0) / N;
  if (!(dt > 0)) return null;
  let tPrev = t0;
  let gPrev = gap(t0);
  for (let k = 1; k <= N; k++) {
    const t = t0 + k * dt;
    const g = gap(t);
    if (g === 0) return { t, x: ma.x(t) };
    if (gPrev !== 0 && gPrev * g < 0) {
      let lo = tPrev;
      let hi = t;
      for (let i = 0; i < 80; i++) {
        const mid = (lo + hi) / 2;
        if (gap(lo) * gap(mid) <= 0) hi = mid;
        else lo = mid;
      }
      const tm = (lo + hi) / 2;
      return { t: tm, x: ma.x(tm) };
    }
    tPrev = t;
    gPrev = g;
  }
  return null;
}

/**
 * The «unknowns» of a school problem: any of v0, a, T from the others and the final speed v or
 * the path s (straight motion without a turn, as in the textbook).
 */
export function deriveMotion(k: { v0?: number; a?: number; T?: number; v?: number; s?: number }): {
  v0?: number;
  a?: number;
  T?: number;
} {
  let { v0, a, T } = k;
  const { v, s } = k;
  const def = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x);
  for (let pass = 0; pass < 3; pass++) {
    if (def(v0) && def(a) && !def(T)) {
      if (def(v) && a !== 0) T = (v - v0) / a;
      else if (def(s)) {
        if (Math.abs(a) < 1e-12) T = v0 !== 0 ? s / Math.abs(v0) : undefined;
        else {
          const sv = Math.sign(v0 || a) || 1;
          const D = v0 * v0 + 2 * a * sv * s;
          if (D >= 0) T = (-v0 * sv + Math.sqrt(D)) / (a * sv);
        }
      }
    }
    if (def(v0) && def(T) && !def(a) && T > 0) {
      if (def(v)) a = (v - v0) / T;
      else if (def(s)) a = ((2 * (s - Math.abs(v0) * T)) / (T * T)) * (Math.sign(v0) || 1);
    }
    if (def(a) && def(T) && !def(v0) && T > 0) {
      if (def(v)) v0 = v - a * T;
      else if (def(s)) v0 = (s - (a * T * T) / 2) / T;
    }
    if (!def(v0) && !def(T) && def(a) && def(v) && def(s)) {
      const D = v * v - 2 * a * s;
      if (D >= 0) v0 = Math.sqrt(D);
    }
    if (!def(a) && !def(T) && def(v0) && def(v) && def(s) && s > 0) {
      a = (v * v - v0 * v0) / (2 * s);
      if (v0 + v !== 0) T = (2 * s) / (v0 + v);
    }
    if (!def(v0) && !def(a) && def(T) && def(v) && def(s) && T > 0) {
      v0 = (2 * s) / T - v;
      a = (v - v0) / T;
    }
  }
  return { v0, a, T };
}

export interface AccelBodyResult {
  m: Motion;
  /** Crash into the obstacle (body 1 only). */
  crash: { t: number; v: number } | null;
  /** Position, velocity and path at the time t, with the crash taken into account. */
  x: (t: number) => number;
  v: (t: number) => number;
  path: (t: number) => number;
}

export function bodyResult(s: AccelState, i: number): AccelBodyResult {
  const b = s.bodies[i]!;
  const m = motion(b, s.mode);
  let crash: AccelBodyResult['crash'] = null;
  if (i === 0 && s.obstacle !== undefined && Math.abs(s.obstacle - b.x0) > 1e-9) {
    const tc = reachTime(b, s.mode, s.obstacle);
    if (tc !== null && tc <= s.T + 1e-9) crash = { t: tc, v: Math.abs(m.v(tc)) };
  }
  const cut = (t: number) => (crash && t > crash.t ? crash.t : t);
  return {
    m,
    crash,
    x: (t) => m.x(cut(t)),
    v: (t) => (crash && t >= crash.t ? 0 : m.v(t)),
    path: (t) => m.path(cut(t)),
  };
}

const fmt = (n: number) => String(Number(n.toPrecision(6))).replace('.', '{,}');
const r3 = (n: number) => Number(n.toFixed(3));
const close = (p: number, q: number, rel = 1e-6) =>
  Math.abs(p - q) <= rel * Math.max(1, Math.abs(p), Math.abs(q));

function check(s: AccelState): Issue[] {
  const out: Issue[] = [
    ...overLimits({ body: s.bodies.length, gate: s.gates.length }, ACCEL_LIMITS),
  ];
  if (out.length) return out;
  const r = bodyResult(s, 0);
  if (s.vEnd !== undefined && !close(r.v(s.T), s.vEnd, 1e-4))
    out.push(
      issue('impossible', 'dataConflictV', { given: r3(s.vEnd), model: r3(r.v(s.T)), t: r3(s.T) }),
    );
  if (s.sEnd !== undefined && !close(r.path(s.T), s.sEnd, 1e-4))
    out.push(
      issue('impossible', 'dataConflictS', {
        given: r3(s.sEnd),
        model: r3(r.path(s.T)),
        t: r3(s.T),
      }),
    );
  if (s.n !== undefined && s.n > s.T + 1e-9)
    out.push(issue('impossible', 'nBeyondT', { n: s.n, t: r3(s.T) }));
  return out;
}

export const accel: KitLab<AccelState> = {
  code: 'accel',
  specId: 'Ф-02',
  stateSchema,
  limits: ACCEL_LIMITS,
  /** A car at 20 m/s brakes at 4 m/s² for 10 s, a stop line at 60 m: it stops after 50 m. */
  defaultState: () =>
    stateSchema.parse({
      bodies: [{ vehicle: 'car', x0: 0, v0: 20, a: -4 }],
      T: 10,
      gates: [20],
      stopLine: 60,
    }),

  /**
   * Task values: x0, v0, a, T (or t), v (final speed), s (path), n, gate1…gate5, stopLine,
   * obstacle; body 2: x0_2, v0_2, a_2, start_2. Unknown v0, a or T are found from v and s
   * (`deriveMotion`); the given v and s are then checked. Options: mode ('brake' | 'const'),
   * units ('kmh' — speeds in km/h), vehicle ('car' | 'cart').
   */
  fromPreset(p: Preset): AccelState {
    const val = p.values;
    const V = p.options.units === 'kmh' ? 1 / 3.6 : 1;
    const sp = (k: string) => (val[k] === undefined ? undefined : val[k]! * V);
    const mode: AccelMode = p.options.mode === 'const' ? 'const' : 'brake';
    const d = deriveMotion({
      v0: sp('v0'),
      a: val.a,
      T: val.T ?? val.t,
      v: sp('v'),
      s: val.s,
    });
    const v0 = d.v0 ?? 0;
    const a = d.a ?? 0;
    const body1: AccelBody = {
      vehicle: p.options.vehicle === 'cart' ? 'cart' : 'car',
      x0: val.x0 ?? 0,
      v0,
      a,
      start: 0,
    };
    const bodies: AccelBody[] = [body1];
    if (val.v0_2 !== undefined || val.a_2 !== undefined || val.x0_2 !== undefined)
      bodies.push({
        vehicle: 'car',
        x0: val.x0_2 ?? 0,
        v0: sp('v0_2') ?? 0,
        a: val.a_2 ?? 0,
        start: val.start_2 ?? 0,
      });
    let T = d.T;
    if (T === undefined || !(T > 0)) {
      const m = motion(body1, mode);
      const meet = bodies[1] ? meeting(body1, bodies[1], mode) : null;
      const tz = m.tZero !== null && m.tZero > 0 ? m.tZero : null;
      const want = meet?.t ?? tz ?? 10;
      T = Math.min(ACCEL_T_MAX, Math.max(10, Math.ceil(want * 1.25)));
    }
    if (val.n !== undefined) T = Math.max(T, val.n);
    const gates = [1, 2, 3, 4, 5]
      .map((k) => val[`gate${k}`])
      .filter((x): x is number => x !== undefined);
    const parsed = stateSchema.safeParse({
      mode,
      display: p.options.units === 'kmh' ? 'kmh' : 'si',
      T,
      bodies,
      gates,
      ...(val.stopLine !== undefined ? { stopLine: val.stopLine } : {}),
      ...(val.obstacle !== undefined ? { obstacle: val.obstacle } : {}),
      ...(val.n !== undefined ? { n: val.n } : {}),
      ...(sp('v') !== undefined ? { vEnd: sp('v') } : {}),
      ...(val.s !== undefined ? { sEnd: val.s } : {}),
    });
    return parsed.success ? parsed.data : accel.defaultState();
  },

  solve(s) {
    const issues = check(s);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    if (issues.some((i) => i.kind === 'impossible')) return { values, issues, explain };
    const b = s.bodies[0]!;
    const r = bodyResult(s, 0);
    const T = s.T;
    values.a = b.a;
    values.aMod = Math.abs(b.a);
    values.v0 = b.v0;
    values.T = T;
    values.x = r.x(T);
    values.v = r.v(T);
    values.speed = Math.abs(r.v(T));
    values.path = r.path(T);
    values.displacement = r.x(T) - b.x0;
    values.vAvg = r.path(T) / T;
    explain.push(
      `x(t) = x_0 + v_0 t + \\dfrac{a t^2}{2} = ${fmt(b.x0)} + ${fmt(b.v0)} t + \\dfrac{${fmt(b.a)}\\,t^2}{2}`,
    );
    if (r.m.tZero !== null) {
      const tz = r.m.tZero;
      values.tStop = tz;
      values.brakeDist = (b.v0 * b.v0) / (2 * Math.abs(b.a));
      values.xStop = b.x0 + (b.v0 * (tz - b.start)) / 2;
      explain.push(
        `v = v_0 + a t = 0 \\Rightarrow t_{ост} = \\dfrac{|v_0|}{|a|} = ${fmt(tz)}\\ \\text{с}`,
        `s_{торм} = \\dfrac{v_0^2}{2|a|} = ${fmt(values.brakeDist)}\\ \\text{м}`,
      );
      if (tz < T - 1e-9 && !r.crash) {
        if (r.m.stops) {
          issues.push(issue('note', 'stoppedAt', { t: r3(tz), s: r3(values.brakeDist) }));
          explain.push(
            `t_{ост} = ${fmt(tz)} < ${fmt(T)}\\ \\text{с} \\Rightarrow s = s_{торм} = ${fmt(values.brakeDist)}\\ \\text{м}`,
          );
        } else issues.push(issue('note', 'turnsBack', { t: r3(tz) }));
      }
    }
    explain.push(
      `x(${fmt(T)}) = ${fmt(values.x)}\\ \\text{м},\\quad v(${fmt(T)}) = ${fmt(values.v)}\\ \\text{м/с},\\quad s = ${fmt(values.path)}\\ \\text{м}`,
    );
    if (r.crash) {
      issues.push(
        issue('accident', 'crash', {
          t: r3(r.crash.t),
          v: r3(r.crash.v),
          kmh: r3(r.crash.v * 3.6),
        }),
      );
      values.tCrash = r.crash.t;
      values.vCrash = r.crash.v;
    }
    if (s.stopLine !== undefined) {
      const dir = Math.sign(s.stopLine - b.x0) || 1;
      const tl = reachTime(b, s.mode, s.stopLine);
      if (tl !== null && tl <= T + 1e-9 && (!r.crash || tl <= r.crash.t))
        issues.push(issue('accident', 'stopLineCrossed', { v: r3(Math.abs(r.m.v(tl))) }));
      else if (r.m.stops && values.xStop !== undefined && r.m.tZero! <= T)
        issues.push(issue('note', 'stopBefore', { d: r3(dir * (s.stopLine - values.xStop)) }));
      values.dLine = dir * (s.stopLine - r.x(T));
    }
    s.gates.forEach((g, i) => {
      const tg = reachTime(b, s.mode, g);
      if (tg === null || tg > T + 1e-9 || (r.crash && tg > r.crash.t)) {
        issues.push(issue('note', 'gateNotReached', { k: i + 1 }));
        return;
      }
      values[`tGate${i + 1}`] = tg;
      values[`vGate${i + 1}`] = Math.abs(r.m.v(tg));
      if (i === 0)
        explain.push(
          `x(t) = ${fmt(g)} \\Rightarrow t = ${fmt(tg)}\\ \\text{с},\\ v = ${fmt(Math.abs(r.m.v(tg)))}\\ \\text{м/с}`,
        );
    });
    if (s.n !== undefined) {
      values.sN = r.path(b.start + s.n) - r.path(b.start + s.n - 1);
      explain.push(
        `s_{${s.n}} = s(${s.n}) - s(${s.n - 1}) = ${fmt(r.path(b.start + s.n))} - ${fmt(r.path(b.start + s.n - 1))} = ${fmt(values.sN)}\\ \\text{м}`,
      );
    }
    if (s.bodies[1]) {
      const m2 = bodyResult(s, 1);
      const meet = meeting(b, s.bodies[1], s.mode);
      values.gap = Math.abs(r.x(T) - m2.x(T));
      if (meet) {
        values.meetTime = meet.t;
        values.meetX = meet.x;
        values.vMeet2 = Math.abs(m2.v(meet.t));
        values.vMeet1 = Math.abs(r.v(meet.t));
        explain.push(
          `x_1(t) = x_2(t) \\Rightarrow t = ${fmt(meet.t)}\\ \\text{с},\\ x = ${fmt(meet.x)}\\ \\text{м}`,
        );
      } else issues.push(issue('note', 'noMeeting'));
    }
    return { values, issues, explain };
  },

  asks: {
    x: { unit: 'm', symbol: 'x', digits: 2 },
    v: { unit: 'm/s', symbol: 'v', digits: 2 },
    speed: { unit: 'm/s', symbol: 'v', digits: 2 },
    path: { unit: 'm', symbol: 's', digits: 2 },
    displacement: { unit: 'm', symbol: 'Δx', digits: 2 },
    vAvg: { unit: 'm/s', symbol: 'v_ср', digits: 2 },
    a: { unit: 'm/s2', symbol: 'a', digits: 3 },
    aMod: { unit: 'm/s2', symbol: '|a|', digits: 3 },
    v0: { unit: 'm/s', symbol: 'v_0', digits: 2 },
    T: { unit: 's', symbol: 't', digits: 2 },
    tStop: { unit: 's', symbol: 't_ост', digits: 2 },
    brakeDist: { unit: 'm', symbol: 's_торм', digits: 2 },
    xStop: { unit: 'm', symbol: 'x_ост', digits: 2 },
    tGate1: { unit: 's', symbol: 't_1', digits: 3 },
    vGate1: { unit: 'm/s', symbol: 'v_1', digits: 3 },
    tGate2: { unit: 's', symbol: 't_2', digits: 3 },
    vGate2: { unit: 'm/s', symbol: 'v_2', digits: 3 },
    sN: { unit: 'm', symbol: 's_n', digits: 3 },
    meetTime: { unit: 's', symbol: 't_встр', digits: 2 },
    meetX: { unit: 'm', symbol: 'x_встр', digits: 2 },
    vMeet2: { unit: 'm/s', symbol: 'v_2', digits: 2 },
    gap: { unit: 'm', symbol: 'Δx', digits: 2 },
    vCrash: { unit: 'm/s', symbol: 'v', digits: 2 },
  },

  /**
   * Typical mistakes: the stop ignored (path past the stop), the half in at²/2 forgotten, the sign
   * of the braking acceleration lost, the whole path for «за n-ю секунду», km/h not converted.
   */
  mistake(s, ask, answer) {
    const sol = accel.solve(s);
    const truth = sol.values[ask];
    if (truth === undefined) return null;
    const near = (x: number | undefined) =>
      x !== undefined &&
      Number.isFinite(x) &&
      Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9) + 1e-9;
    if (near(truth)) return null;
    const b = s.bodies[0]!;
    const T = s.T;
    const formula = (a: number, half = 0.5, v0 = b.v0, t = T) => v0 * t + half * a * t * t;
    const stopped = sol.values.tStop !== undefined && sol.values.tStop < T - 1e-9;
    if (ask === 'path' || ask === 'displacement' || ask === 'x') {
      const shift = ask === 'x' ? b.x0 : 0;
      const abs = (x: number) => (ask === 'path' ? Math.abs(x) : x);
      if (stopped && s.mode === 'brake' && near(abs(formula(b.a)) + shift)) return 'stopIgnored';
      if (near(abs(formula(b.a, 1)) + shift)) return 'noHalf';
      if (b.a !== 0 && near(abs(formula(-b.a)) + shift)) return 'accelSign';
    }
    if (ask === 'brakeDist') {
      if (near((b.v0 * b.v0) / Math.abs(b.a))) return 'noHalf';
      if (s.display === 'kmh' && near((b.v0 * 3.6) ** 2 / (2 * Math.abs(b.a))))
        return 'kmhNotConverted';
    }
    if (ask === 'tStop' && s.display === 'kmh' && near(Math.abs((b.v0 * 3.6) / b.a)))
      return 'kmhNotConverted';
    if ((ask === 'a' || ask === 'aMod') && s.display === 'kmh' && near(truth * 3.6))
      return 'kmhNotConverted';
    if ((ask === 'a' || ask === 'aMod') && near(truth / 2)) return 'noHalf';
    if (ask === 'aMod' && near(-truth)) return 'accelSign';
    if (ask === 'sN' && s.n !== undefined) {
      const r = bodyResult(s, 0);
      if (near(r.path(b.start + s.n))) return 'nthWhole';
    }
    return null;
  },

  assumptions: ['labs.kit.assumptions.materialPoint', 'labs.kit.assumptions.accelConst'],
};
