import { issue, overLimits, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-03 «Свободное падение и бросок тела» (lab specification, wave 1).
 * A tower or a cliff of height h, a throw with the speed v0 at the angle α to the horizon
 * (−90° — straight down, 90° — straight up). No air resistance (wave 2): the motion is given by
 * the closed formulas x = v0·cosα·τ, y = h + v0·sinα·τ − g·τ²/2 until the ground or a wall.
 * Up to two projectiles from the same point (the second one with a delay), a target and a wall.
 * SI inside: m, m/s, m/s², s, angles in degrees.
 */

export const THROW_V_MAX = 100;
export const THROW_H_MAX = 500;
export const THROW_X_MAX = 1e4;
export const THROW_T_MAX = 300;
export const THROW_LIMITS = { body: 2 };

/** g of the specification, m/s²: Earth (three textbook values), the Moon, Mars. */
export const THROW_G = [9.8, 10, 9.81, 1.62, 3.71] as const;

const bodySchema = z.object({
  v0: z.number().min(0).max(THROW_V_MAX).default(20),
  /** Angle to the horizon, degrees: negative — thrown downwards. */
  angle: z.number().min(-90).max(90).default(45),
  /** Height of the launch point above the ground, m. */
  h: z.number().min(0).max(THROW_H_MAX).default(0),
  /** Launch time, s (the second projectile may start later). */
  delay: z.number().min(0).max(60).default(0),
});
export type ThrowBody = z.infer<typeof bodySchema>;

const stateSchema = z.object({
  g: z.number().min(0.5).max(30).default(9.8),
  bodies: z
    .array(bodySchema)
    .min(1)
    .max(4)
    .default([{ v0: 20, angle: 45, h: 0, delay: 0 }]),
  /** Strobe: marks on the trajectory every `strobe` seconds. */
  strobe: z.number().min(0.05).max(10).default(0.5),
  target: z
    .object({
      x: z.number().min(0.1).max(THROW_X_MAX),
      y: z.number().min(0).max(THROW_X_MAX).default(0),
      r: z.number().min(0.05).max(50).default(1),
    })
    .optional(),
  wall: z
    .object({
      x: z.number().min(0.1).max(THROW_X_MAX),
      height: z.number().min(0).max(THROW_X_MAX),
    })
    .optional(),
  /** Probe time, s: coordinates and velocity «через t с». */
  t: z.number().min(0).max(THROW_T_MAX).optional(),
  /** Height mark, m: when the body passes it on the way up and down. */
  mark: z.number().min(0).max(THROW_X_MAX).optional(),
  /** «Путь за n-ю секунду». */
  n: z.number().int().min(1).max(THROW_T_MAX).optional(),
  /** Data of the task that the model checks: flight time, range, height, final speed. */
  tGiven: z.number().min(0).max(1e4).optional(),
  LGiven: z.number().min(0).max(1e6).optional(),
  HGiven: z.number().min(0).max(1e6).optional(),
  vGiven: z.number().min(0).max(1e4).optional(),
});
export type ThrowState = z.infer<typeof stateSchema>;

const EPS = 1e-9;
const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Velocity components with exact zeros at 0° and ±90°. */
export function components(b: Pick<ThrowBody, 'v0' | 'angle'>): { vx: number; vy: number } {
  const vx = Math.abs(b.angle) === 90 ? 0 : b.v0 * Math.cos(rad(b.angle));
  const vy = b.angle === 0 ? 0 : b.v0 * Math.sin(rad(b.angle));
  return { vx, vy };
}

/** Ideal time of flight until the ground from the height h. */
export function flightTime(b: Pick<ThrowBody, 'v0' | 'angle' | 'h'>, g: number): number {
  const { vy } = components(b);
  if (b.h <= EPS && vy <= EPS) return 0;
  return (vy + Math.sqrt(vy * vy + 2 * g * b.h)) / g;
}

export interface Flight {
  g: number;
  vx: number;
  vy: number;
  /** Launch and end times measured from the start of the experiment. */
  t0: number;
  tEnd: number;
  /** The flight ended at the wall instead of the ground. */
  wallHit: boolean;
  /** Position and velocity at the time t (before the launch — at rest, after the end — at rest). */
  x: (t: number) => number;
  y: (t: number) => number;
  vxAt: (t: number) => number;
  vyAt: (t: number) => number;
}

export function flight(s: ThrowState, i: number): Flight {
  const b = s.bodies[i]!;
  const { vx, vy } = components(b);
  let dur = flightTime(b, s.g);
  let wallHit = false;
  if (s.wall && vx > EPS) {
    const tw = s.wall.x / vx;
    const yw = b.h + vy * tw - (s.g * tw * tw) / 2;
    if (tw < dur - EPS && yw < s.wall.height) {
      dur = tw;
      wallHit = true;
    }
  }
  const tau = (t: number) => Math.min(Math.max(0, t - b.delay), dur);
  const flying = (t: number) => t >= b.delay && t - b.delay < dur;
  return {
    g: s.g,
    vx,
    vy,
    t0: b.delay,
    tEnd: b.delay + dur,
    wallHit,
    x: (t) => vx * tau(t),
    y: (t) => {
      const u = tau(t);
      return Math.max(0, b.h + vy * u - (s.g * u * u) / 2);
    },
    vxAt: (t) => (flying(t) ? vx : 0),
    vyAt: (t) => (flying(t) ? vy - s.g * (t - b.delay) : 0),
  };
}

/** Path along the trajectory between two times (Simpson, the speed is smooth in flight). */
export function arcLength(f: Flight, ta: number, tb: number): number {
  const a = Math.max(ta, f.t0);
  const b = Math.min(tb, f.tEnd);
  if (!(b > a)) return 0;
  const N = 400;
  const h = (b - a) / N;
  const sp = (t: number) => Math.hypot(f.vx, f.vy - f.g * (t - f.t0));
  let sum = sp(a) + sp(b);
  for (let k = 1; k < N; k++) sum += (k % 2 ? 4 : 2) * sp(a + k * h);
  return (sum * h) / 3;
}

/** Best angle and the greatest horizontal reach at the level Y from the height h. */
export function bestReach(v0: number, h: number, Y: number, g: number): { L: number; deg: number } {
  const d = h - Y;
  const q = v0 * v0 + 2 * g * d;
  if (q <= 0 || v0 <= EPS) return { L: 0, deg: 45 };
  return { L: (v0 / g) * Math.sqrt(q), deg: deg(Math.atan(v0 / Math.sqrt(q))) };
}

/** Angles (low, high) that bring the body from (0, h) to (X, Y), or null if out of reach. */
export function aimAngles(
  v0: number,
  h: number,
  X: number,
  Y: number,
  g: number,
): { low: number; high: number } | null {
  if (v0 <= EPS || X <= EPS) return null;
  const A = (g * X * X) / (2 * v0 * v0);
  const D = X * X - 4 * A * (A + Y - h);
  if (D < 0) return null;
  const r = Math.sqrt(D);
  return { low: deg(Math.atan((X - r) / (2 * A))), high: deg(Math.atan((X + r) / (2 * A))) };
}

/**
 * The unknowns of a school problem: the speed v0 or the height h from the flight time T, the
 * range L, the greatest height H (above the ground) or the final speed v.
 */
export function deriveThrow(k: {
  v0?: number;
  angle: number;
  h?: number;
  g: number;
  T?: number;
  L?: number;
  H?: number;
  v?: number;
}): { v0?: number; h?: number } {
  const def = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x);
  const { angle, g, T, L, H, v } = k;
  let { v0, h } = k;
  const sn = angle === 0 ? 0 : Math.sin(rad(angle));
  const cs = Math.abs(angle) === 90 ? 0 : Math.cos(rad(angle));
  if (def(v0) && !def(h)) {
    const vy = v0 * sn;
    const vx = v0 * cs;
    const Tf = def(T) ? T : def(L) && vx > EPS ? L / vx : undefined;
    if (def(Tf)) h = (g * Tf * Tf) / 2 - vy * Tf;
    else if (def(v)) h = (v * v - v0 * v0) / (2 * g);
    else if (def(H)) h = H - (vy > 0 ? (vy * vy) / (2 * g) : 0);
  }
  if (!def(h)) h = 0;
  if (!def(v0)) {
    if (def(H) && sn > EPS && H >= h) v0 = Math.sqrt(2 * g * (H - h)) / sn;
    else if (def(v) && v * v >= 2 * g * h) v0 = Math.sqrt(v * v - 2 * g * h);
    else if (def(T) && Math.abs(sn) > EPS && T > 0) v0 = ((g * T * T) / 2 - h) / (sn * T);
    else if (def(L) && cs > EPS && L > 0) {
      const hh = h;
      const range = (u: number) => u * cs * flightTime({ v0: u, angle, h: hh }, g);
      let lo = 0;
      let hi = 1e3;
      if (range(hi) >= L) {
        for (let i = 0; i < 100; i++) {
          const mid = (lo + hi) / 2;
          if (range(mid) < L) lo = mid;
          else hi = mid;
        }
        v0 = (lo + hi) / 2;
      }
    }
  }
  return { v0, h };
}

const fmt = (n: number) => String(Number(n.toPrecision(6))).replace('.', '{,}');
const r3 = (n: number) => Number(n.toFixed(3));
const close = (p: number, q: number, rel = 1e-4) =>
  Math.abs(p - q) <= rel * Math.max(1, Math.abs(p), Math.abs(q));

function check(s: ThrowState): Issue[] {
  const out: Issue[] = [...overLimits({ body: s.bodies.length }, THROW_LIMITS)];
  if (out.length) return out;
  s.bodies.forEach((b, i) => {
    const { vy } = components(b);
    if (b.h <= EPS && vy <= EPS) out.push(issue('impossible', 'onGround', { k: i + 1 }));
  });
  if (out.length) return out;
  const f = flight(s, 0);
  const T = f.tEnd - f.t0;
  const L = f.x(f.tEnd);
  const H = maxHeight(s, 0);
  const vEnd = Math.hypot(f.vx, f.vy - s.g * T);
  const conflict = (key: string, given: number | undefined, model: number) => {
    if (given !== undefined && !close(given, model))
      out.push(issue('impossible', key, { given: r3(given), model: r3(model) }));
  };
  conflict('throwConflictT', s.tGiven, T);
  conflict('throwConflictL', s.LGiven, L);
  conflict('throwConflictH', s.HGiven, H);
  conflict('throwConflictV', s.vGiven, vEnd);
  if (s.n !== undefined && s.n - 1 >= T - EPS)
    out.push(issue('impossible', 'nBeyondFlight', { n: s.n, t: r3(T) }));
  return out;
}

/** Greatest height above the ground reached before the end of the flight. */
function maxHeight(s: ThrowState, i: number): number {
  const b = s.bodies[i]!;
  const f = flight(s, i);
  const tUp = f.vy > 0 ? f.vy / s.g : 0;
  const u = Math.min(tUp, f.tEnd - f.t0);
  return b.h + f.vy * u - (s.g * u * u) / 2;
}

export const throwLab: KitLab<ThrowState> = {
  code: 'throw',
  specId: 'Ф-03',
  stateSchema,
  limits: THROW_LIMITS,
  /** A ball thrown from the ground at 20 m/s under 45°, g = 9,8 m/s². */
  defaultState: () => stateSchema.parse({}),

  /**
   * Task values: v0, angle (degrees; 90 — up, −90 — down, 0 — horizontal), h, g, t (probe time),
   * mark (height), n, T (flight time), L (range), H (greatest height above the ground), v (final
   * speed), targetX, targetY, targetR, wallX, wallH; the second projectile: v0_2, angle_2, h_2,
   * delay_2. An unknown v0 or h is found from T, L, H or v (`deriveThrow`); the given T, L, H, v
   * are then checked.
   */
  fromPreset(p: Preset): ThrowState {
    const val = p.values;
    const g = val.g ?? 10;
    const angle = val.angle ?? 45;
    const d = deriveThrow({
      v0: val.v0,
      angle,
      h: val.h,
      g,
      T: val.T,
      L: val.L,
      H: val.H,
      v: val.v,
    });
    const bodies: ThrowBody[] = [{ v0: d.v0 ?? 0, angle, h: d.h ?? 0, delay: 0 }];
    if (val.v0_2 !== undefined || val.angle_2 !== undefined || val.delay_2 !== undefined)
      bodies.push({
        v0: val.v0_2 ?? 0,
        angle: val.angle_2 ?? angle,
        h: val.h_2 ?? d.h ?? 0,
        delay: val.delay_2 ?? 0,
      });
    const parsed = stateSchema.safeParse({
      g,
      bodies,
      strobe: 0.5,
      ...(val.targetX !== undefined
        ? { target: { x: val.targetX, y: val.targetY ?? 0, r: val.targetR ?? 1 } }
        : {}),
      ...(val.wallX !== undefined ? { wall: { x: val.wallX, height: val.wallH ?? 0 } } : {}),
      ...(val.t !== undefined ? { t: val.t } : {}),
      ...(val.mark !== undefined ? { mark: val.mark } : {}),
      ...(val.n !== undefined ? { n: val.n } : {}),
      ...(val.T !== undefined ? { tGiven: val.T } : {}),
      ...(val.L !== undefined ? { LGiven: val.L } : {}),
      ...(val.H !== undefined ? { HGiven: val.H } : {}),
      ...(val.v !== undefined ? { vGiven: val.v } : {}),
    });
    return parsed.success ? parsed.data : throwLab.defaultState();
  },

  solve(s) {
    const issues = check(s);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    if (issues.some((i) => i.kind === 'impossible')) return { values, issues, explain };
    const g = s.g;
    const b = s.bodies[0]!;
    const f = flight(s, 0);
    const T = f.tEnd - f.t0;
    values.v0 = b.v0;
    values.h = b.h;
    values.vx = f.vx;
    values.vy0 = f.vy;
    values.tFlight = T;
    values.L = f.x(f.tEnd);
    values.H = maxHeight(s, 0);
    const vyEnd = f.vy - g * T;
    values.vEnd = Math.hypot(f.vx, vyEnd);
    values.impactAngle = f.vx > EPS ? deg(Math.atan(Math.abs(vyEnd) / f.vx)) : 90;
    explain.push(
      `v_{0x} = v_0\\cos\\alpha = ${fmt(f.vx)}\\ \\text{м/с},\\quad v_{0y} = v_0\\sin\\alpha = ${fmt(f.vy)}\\ \\text{м/с}`,
      `y(t) = ${fmt(b.h)} + ${fmt(f.vy)}\\,t - \\dfrac{${fmt(g)}\\,t^2}{2} = 0 \\Rightarrow t_{пол} = ${fmt(T)}\\ \\text{с}`,
    );
    if (f.vy > EPS) {
      values.tUp = f.vy / g;
      values.rise = (f.vy * f.vy) / (2 * g);
      values.vTop = f.vx;
      explain.push(
        `t_{под} = \\dfrac{v_{0y}}{g} = ${fmt(values.tUp)}\\ \\text{с},\\quad H = h + \\dfrac{v_{0y}^2}{2g} = ${fmt(values.H)}\\ \\text{м}`,
      );
    }
    explain.push(
      `L = v_{0x} t_{пол} = ${fmt(values.L)}\\ \\text{м},\\quad v = \\sqrt{v_{0x}^2 + v_y^2} = ${fmt(values.vEnd)}\\ \\text{м/с}`,
    );
    if (f.wallHit)
      issues.push(issue('accident', 'wallHit', { y: r3(f.y(f.tEnd)), x: r3(s.wall!.x) }));
    else if (s.wall && f.vx > EPS && s.wall.x < values.L)
      issues.push(
        issue('note', 'wallCleared', { d: r3(f.y(f.t0 + s.wall.x / f.vx) - s.wall.height) }),
      );

    if (s.t !== undefined) {
      const tt = Math.min(s.t, f.tEnd);
      values.xAt = f.x(tt);
      values.yAt = f.y(tt);
      values.vxAt = f.vx;
      values.vyAt = f.vy - g * (tt - f.t0);
      values.vAt = Math.hypot(values.vxAt, values.vyAt);
      if (s.t > f.tEnd + EPS) issues.push(issue('note', 'landedBefore', { t: r3(T) }));
      explain.push(
        `t = ${fmt(tt)}\\ \\text{с}:\\ x = ${fmt(values.xAt)}\\ \\text{м},\\ y = ${fmt(values.yAt)}\\ \\text{м},\\ v = ${fmt(values.vAt)}\\ \\text{м/с}`,
      );
    }

    if (s.mark !== undefined) {
      const D = f.vy * f.vy + 2 * g * (b.h - s.mark);
      if (D < 0) issues.push(issue('note', 'markNotReached', { y: r3(s.mark) }));
      else {
        const r = Math.sqrt(D);
        const up = (f.vy - r) / g;
        const down = (f.vy + r) / g;
        if (up > EPS && up <= T + EPS) values.tMarkUp = f.t0 + up;
        if (down > EPS && down <= T + EPS) values.tMarkDown = f.t0 + down;
        values.vMark = Math.sqrt(b.v0 * b.v0 + 2 * g * (b.h - s.mark));
        if (values.tMarkDown === undefined && values.tMarkUp === undefined)
          issues.push(issue('note', 'markNotReached', { y: r3(s.mark) }));
      }
    }

    if (s.n !== undefined) {
      values.sN = arcLength(f, f.t0 + s.n - 1, f.t0 + s.n);
      explain.push(`s_{${s.n}} = ${fmt(values.sN)}\\ \\text{м}`);
    }
    if (T >= 1 - EPS) values.sLast = arcLength(f, f.tEnd - 1, f.tEnd);

    if (s.target) {
      const { x: X, y: Y, r } = s.target;
      const aim = aimAngles(b.v0, b.h, X, Y, g);
      if (!aim) {
        const best = bestReach(b.v0, b.h, Y, g);
        if (best.L <= EPS)
          issues.push(issue('accident', 'throwTooHigh', { H: r3(b.h + (b.v0 * b.v0) / (2 * g)) }));
        else
          issues.push(
            issue('accident', 'throwUnreachable', { L: r3(best.L), deg: Math.round(best.deg) }),
          );
      } else {
        values.aimLow = aim.low;
        values.aimHigh = aim.high;
        explain.push(
          `y(x) = h + x\\,\\mathrm{tg}\\,\\alpha - \\dfrac{g x^2}{2v_0^2 \\cos^2\\alpha} = y_м \\Rightarrow \\alpha = ${fmt(aim.low)}^\\circ\\ \\text{или}\\ ${fmt(aim.high)}^\\circ`,
        );
      }
      if (f.vx > EPS && X <= values.L + EPS) {
        const yx = f.y(f.t0 + X / f.vx);
        values.yAtTarget = yx;
        if (Math.abs(yx - Y) <= r) issues.push(issue('note', 'targetHit'));
        else
          issues.push(
            issue('note', yx > Y ? 'targetAbove' : 'targetBelow', { dy: r3(Math.abs(yx - Y)) }),
          );
      } else if (aim) issues.push(issue('note', 'targetShort', { d: r3(X - values.L) }));
    }

    if (s.bodies[1]) {
      const f2 = flight(s, 1);
      values.tFlight2 = f2.tEnd - f2.t0;
      values.L2 = f2.x(f2.tEnd);
      values.dtLand = Math.abs(f2.tEnd - f.tEnd);
      const t0 = Math.max(f.t0, f2.t0);
      const t1 = Math.min(f.tEnd, f2.tEnd);
      if (t1 > t0) {
        const dx = f.x(t0) - f2.x(t0);
        const dy = f.y(t0) - f2.y(t0);
        const wx = f.vxAt(t0) - f2.vxAt(t0);
        const wy = f.vyAt(t0) - f2.vyAt(t0);
        let tm: number | null = null;
        if (Math.abs(wx) > EPS) tm = t0 - dx / wx;
        else if (Math.abs(dx) < 1e-6 && Math.abs(wy) > EPS) tm = t0 - dy / wy;
        if (
          tm !== null &&
          tm > t0 + 1e-9 &&
          tm <= t1 + EPS &&
          Math.abs(dx + wx * (tm - t0)) < 1e-6 &&
          Math.abs(dy + wy * (tm - t0)) < 1e-6 * Math.max(1, Math.abs(dy))
        ) {
          values.meetTime = tm;
          values.meetY = f.y(tm);
          values.meetX = f.x(tm);
          explain.push(
            `y_1(t) = y_2(t) \\Rightarrow t = ${fmt(tm)}\\ \\text{с},\\ y = ${fmt(values.meetY)}\\ \\text{м}`,
          );
        } else issues.push(issue('note', 'noMeeting'));
      } else issues.push(issue('note', 'noMeeting'));
      if (s.t !== undefined) values.gap = Math.hypot(f.x(s.t) - f2.x(s.t), f.y(s.t) - f2.y(s.t));
    }
    return { values, issues, explain };
  },

  asks: {
    tFlight: { unit: 's', symbol: 't_пол', digits: 3 },
    L: { unit: 'm', symbol: 'L', digits: 3 },
    H: { unit: 'm', symbol: 'H', digits: 3 },
    rise: { unit: 'm', symbol: 'h_под', digits: 3 },
    tUp: { unit: 's', symbol: 't_под', digits: 3 },
    vEnd: { unit: 'm/s', symbol: 'v', digits: 3 },
    impactAngle: { unit: 'deg', symbol: 'β', digits: 2 },
    vTop: { unit: 'm/s', symbol: 'v_верх', digits: 3 },
    vx: { unit: 'm/s', symbol: 'v_x', digits: 3 },
    vy0: { unit: 'm/s', symbol: 'v_0y', digits: 3 },
    v0: { unit: 'm/s', symbol: 'v_0', digits: 3 },
    h: { unit: 'm', symbol: 'h', digits: 3 },
    xAt: { unit: 'm', symbol: 'x', digits: 3 },
    yAt: { unit: 'm', symbol: 'y', digits: 3 },
    vAt: { unit: 'm/s', symbol: 'v', digits: 3 },
    vyAt: { unit: 'm/s', symbol: 'v_y', digits: 3 },
    tMarkUp: { unit: 's', symbol: 't_1', digits: 3 },
    tMarkDown: { unit: 's', symbol: 't_2', digits: 3 },
    vMark: { unit: 'm/s', symbol: 'v', digits: 3 },
    sN: { unit: 'm', symbol: 's_n', digits: 3 },
    sLast: { unit: 'm', symbol: 's', digits: 3 },
    aimLow: { unit: 'deg', symbol: 'α', digits: 2 },
    aimHigh: { unit: 'deg', symbol: 'α', digits: 2 },
    meetTime: { unit: 's', symbol: 't_встр', digits: 3 },
    meetY: { unit: 'm', symbol: 'y_встр', digits: 3 },
    gap: { unit: 'm', symbol: 'Δ', digits: 3 },
    dtLand: { unit: 's', symbol: 'Δt', digits: 3 },
  },

  /**
   * Typical mistakes: the full flight time taken for the rise (or the rise for the full time),
   * the 2 lost in v0²/(2g), sin and cos swapped, the height of the tower forgotten, the whole
   * path for «за n-ю секунду».
   */
  mistake(s, ask, answer) {
    const sol = throwLab.solve(s);
    const truth = sol.values[ask];
    if (truth === undefined) return null;
    const near = (x: number | undefined) =>
      x !== undefined &&
      Number.isFinite(x) &&
      Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9) + 1e-9;
    if (near(truth)) return null;
    const b = s.bodies[0]!;
    const g = s.g;
    const { vx, vy } = components(b);
    const tUp = vy > 0 ? vy / g : 0;
    if (ask === 'tFlight' && tUp > 0 && near(tUp)) return 'riseForFlight';
    if (ask === 'tUp' && near(2 * tUp)) return 'flightForRise';
    if ((ask === 'rise' || ask === 'H') && vy > 0) {
      const extra = ask === 'H' ? b.h : 0;
      if (near((vy * vy) / g + extra)) return 'noTwoInRise';
      if (Math.abs(b.angle) !== 90 && near((vx * vx) / (2 * g) + extra)) return 'sinCosSwap';
      if (ask === 'H' && b.h > 0 && near((vy * vy) / (2 * g))) return 'towerForgotten';
    }
    if (ask === 'L' && Math.abs(b.angle) !== 90 && b.angle !== 0) {
      // The range with sin and cos swapped, or from the ground instead of the tower.
      const swapped = vy * flightTime({ v0: b.v0, angle: 90 - b.angle, h: b.h }, g);
      if (near(swapped)) return 'sinCosSwap';
      if (b.h > 0 && near((2 * vx * Math.max(vy, 0)) / g)) return 'towerForgotten';
    }
    if (
      (ask === 'tFlight' || ask === 'L') &&
      b.h > 0 &&
      vy > 0 &&
      near(ask === 'L' ? (2 * vx * vy) / g : 2 * tUp)
    )
      return 'towerForgotten';
    if (ask === 'vEnd' && b.h > 0 && near(b.v0)) return 'towerForgotten';
    if (ask === 'sN' && s.n !== undefined) {
      const f = flight(s, 0);
      if (near(arcLength(f, f.t0, f.t0 + s.n))) return 'nthWhole';
    }
    return null;
  },

  assumptions: ['labs.kit.assumptions.materialPoint', 'labs.kit.assumptions.throwIdeal'],
};
