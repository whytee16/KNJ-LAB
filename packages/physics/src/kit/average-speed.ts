import { issue, overLimits, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-01 «Средняя скорость и равномерное движение» (lab specification, wave 0).
 * A straight road; each body moves through 1–6 segments, uniform on each, the speed changes
 * instantly. On a segment any two of s, v, t are given (SI units inside: m, m/s, s); a stop is a
 * segment with v = 0. x = x0 + v·t exactly. Bodies 2 and 3 have their own start point and time.
 */

export const SPEED_MAX = 300 / 3.6; // 300 km/h
export const LENGTH_MAX = 1e6; // 1000 km
export const TIME_MAX = 24 * 3600; // 24 h

const segmentSchema = z.object({
  /** Direction along the road: +1 forward, −1 back (turnaround). */
  dir: z.union([z.literal(1), z.literal(-1)]).default(1),
  s: z.number().min(0).max(LENGTH_MAX).optional(),
  v: z.number().min(0).max(SPEED_MAX).optional(),
  t: z.number().min(0).max(TIME_MAX).optional(),
});
export type Segment = z.infer<typeof segmentSchema>;

export const VEHICLES = ['walker', 'bike', 'car', 'train'] as const;

const bodySchema = z.object({
  vehicle: z.enum(VEHICLES).default('car'),
  x0: z.number().min(-LENGTH_MAX).max(LENGTH_MAX).default(0),
  /** Start time, s. */
  start: z.number().min(0).max(TIME_MAX).default(0),
  segments: z.array(segmentSchema).min(1).max(12),
  /**
   * The «trap» (половину пути 30 км/ч — сколько на второй половине, чтобы средняя была 60):
   * required average speed; the last segment then has only its length given.
   */
  goal: z.number().positive().max(SPEED_MAX).optional(),
});
export type Body = z.infer<typeof bodySchema>;

const stateSchema = z.object({
  bodies: z.array(bodySchema).min(1).max(6),
  /** Units of the controls and readouts (the model is in SI). */
  display: z.enum(['si', 'kmh']).default('si'),
});
export type AverageSpeedState = z.infer<typeof stateSchema>;

export const AVERAGE_SPEED_LIMITS = { segment: 6, body: 3 };

/** A solved segment: all three values known, with its place on the timeline. */
export interface SolvedSegment {
  dir: 1 | -1;
  s: number;
  v: number;
  t: number;
  /** Start time and position of the segment. */
  t0: number;
  x0: number;
}

export interface SolvedBody {
  start: number;
  x0: number;
  segments: SolvedSegment[];
  end: number;
  path: number;
  displacement: number;
  /** Required speed on the last segment for the goal average (when `goal` is set). */
  vGoal?: number;
}

const EPS = 1e-9;

function solveSegment(
  seg: Segment,
  b: number,
  k: number,
  issues: Issue[],
): Omit<SolvedSegment, 't0' | 'x0'> | null {
  const at = `b${b}s${k}`;
  const given = [seg.s, seg.v, seg.t].filter((x) => x !== undefined).length;
  const { s, v, t } = seg;
  if (given === 3) {
    if (Math.abs(s! - v! * t!) > 1e-6 * Math.max(1, s!, v! * t!)) {
      issues.push(issue('impossible', 'sNotVt', { k: k + 1, s: s!, vt: v! * t! }, at));
      return null;
    }
    return { dir: seg.dir, s: s!, v: v!, t: t! };
  }
  if (given < 2) {
    issues.push(issue('impossible', 'segmentNeedsTwo', { k: k + 1 }, at));
    return null;
  }
  if (s !== undefined && v !== undefined) {
    if (v === 0) {
      if (s === 0) {
        issues.push(issue('impossible', 'segmentNeedsTwo', { k: k + 1 }, at));
        return null;
      }
      issues.push(issue('impossible', 'neverArrives', { k: k + 1 }, at));
      return null;
    }
    return { dir: seg.dir, s, v, t: s / v };
  }
  if (s !== undefined && t !== undefined) {
    if (t === 0 && s > 0) {
      issues.push(issue('impossible', 'infiniteSpeed', { k: k + 1 }, at));
      return null;
    }
    const vv = t === 0 ? 0 : s / t;
    if (vv > SPEED_MAX + EPS) {
      issues.push(issue('impossible', 'tooFast', { k: k + 1, v: vv }, at));
      return null;
    }
    return { dir: seg.dir, s, v: vv, t };
  }
  return { dir: seg.dir, s: v! * t!, v: v!, t: t! };
}

export function solveBody(body: Body, b: number, issues: Issue[]): SolvedBody | null {
  const out: SolvedSegment[] = [];
  let t = body.start;
  let x = body.x0;
  let vGoal: number | undefined;
  for (const [k, seg] of body.segments.entries()) {
    let solved: Omit<SolvedSegment, 't0' | 'x0'> | null;
    if (
      body.goal !== undefined &&
      k === body.segments.length - 1 &&
      seg.v === undefined &&
      seg.t === undefined &&
      seg.s !== undefined
    ) {
      // The goal segment: the time left for it is (total path / goal) − time already spent.
      const path = out.reduce((a, q) => a + q.s, 0) + seg.s;
      const spent = out.reduce((a, q) => a + q.t, 0);
      const left = path / body.goal - spent;
      if (left <= EPS) {
        issues.push(
          issue(
            'impossible',
            'goalNeedsInfiniteSpeed',
            { spent, total: path / body.goal },
            `b${b}s${k}`,
          ),
        );
        return null;
      }
      vGoal = seg.s / left;
      if (vGoal > SPEED_MAX + EPS) {
        issues.push(issue('impossible', 'tooFast', { k: k + 1, v: vGoal }, `b${b}s${k}`));
        return null;
      }
      solved = { dir: seg.dir, s: seg.s, v: vGoal, t: left };
    } else solved = solveSegment(seg, b, k, issues);
    if (!solved) return null;
    out.push({ ...solved, t0: t, x0: x });
    t += solved.t;
    x += solved.dir * solved.s;
  }
  const path = out.reduce((a, q) => a + q.s, 0);
  return {
    start: body.start,
    x0: body.x0,
    segments: out,
    end: t,
    path,
    displacement: x - body.x0,
    ...(vGoal !== undefined ? { vGoal } : {}),
  };
}

/** Position at time t: before the start at x0, after the end at the final point. */
export function bodyPositionAt(b: SolvedBody, t: number): number {
  if (t <= b.start) return b.x0;
  for (const s of b.segments) if (t <= s.t0 + s.t) return s.x0 + s.dir * s.v * (t - s.t0);
  const last = b.segments[b.segments.length - 1]!;
  return last.x0 + last.dir * last.s;
}

/** Path travelled by time t. */
export function bodyPathAt(b: SolvedBody, t: number): number {
  let p = 0;
  for (const s of b.segments) {
    if (t <= s.t0) break;
    p += s.v * Math.min(t - s.t0, s.t);
  }
  return p;
}

/** Speed (magnitude) at time t (the value just after t at a switch). */
export function bodySpeedAt(b: SolvedBody, t: number): number {
  for (const s of b.segments) if (t >= s.t0 && t < s.t0 + s.t) return s.v;
  return 0;
}

/** First moment both bodies are at the same point while at least one moves (t ≥ both starts). */
export function bodiesMeeting(a: SolvedBody, b: SolvedBody): { t: number; x: number } | null {
  const t0 = Math.max(a.start, b.start);
  const times = [
    t0,
    ...[a, b].flatMap((body) => body.segments.flatMap((s) => [s.t0, s.t0 + s.t])),
    Math.max(a.end, b.end),
  ]
    .filter((t) => t >= t0 - EPS)
    .sort((p, q) => p - q);
  const gap = (t: number) => bodyPositionAt(a, t) - bodyPositionAt(b, t);
  for (let i = 0; i < times.length; i++) {
    const t = times[i]!;
    if (Math.abs(gap(t)) < 1e-9 * Math.max(1, Math.abs(bodyPositionAt(a, t))))
      return { t, x: bodyPositionAt(a, t) };
    const u = times[i + 1];
    if (u === undefined || u - t < EPS) continue;
    const g1 = gap(t);
    const g2 = gap(u);
    if (g1 * g2 < 0) {
      const tm = t + (g1 / (g1 - g2)) * (u - t); // gap is linear between breakpoints
      return { t: tm, x: bodyPositionAt(a, tm) };
    }
  }
  return null;
}

const fmt = (n: number) => String(Number(n.toPrecision(6))).replace('.', '{,}');

function solveState(state: AverageSpeedState) {
  const issues: Issue[] = [
    ...overLimits({ body: state.bodies.length }, AVERAGE_SPEED_LIMITS),
    ...state.bodies.flatMap((b, i) =>
      overLimits({ segment: b.segments.length }, AVERAGE_SPEED_LIMITS).map((x) => ({
        ...x,
        at: `b${i}`,
      })),
    ),
  ];
  const bodies = state.bodies.map((b, i) => solveBody(b, i, issues));
  return { bodies, issues };
}

export const averageSpeed: KitLab<AverageSpeedState> = {
  code: 'average-speed',
  specId: 'Ф-01',
  stateSchema,
  limits: AVERAGE_SPEED_LIMITS,
  defaultState: () => ({
    display: 'si',
    bodies: [
      {
        vehicle: 'bike',
        x0: 0,
        start: 0,
        segments: [
          { dir: 1, s: 600, v: 6 },
          { dir: 1, v: 0, t: 60 },
          { dir: 1, s: 900, t: 100 },
        ],
      },
    ],
  }),

  /**
   * Task values: s1…s6, v1…v6, t1…t6, dir1…dir6 (−1 for back) for body 1; goal (required average);
   * x0_2, start_2, v_2, dir_2, s_2, t_2 for body 2 (one segment) and the same with _3. With
   * options.units = 'kmh' lengths are in km, speeds in km/h, times in h.
   */
  fromPreset(p: Preset): AverageSpeedState {
    const kmh = p.options.units === 'kmh';
    const L = kmh ? 1000 : 1;
    const V = kmh ? 1 / 3.6 : 1;
    const T = kmh ? 3600 : 1;
    const val = (k: string, f: number) =>
      p.values[k] === undefined ? undefined : p.values[k]! * f;
    const dir = (k: string): 1 | -1 => (p.values[k] === -1 ? -1 : 1);
    const segments: Segment[] = [];
    for (let i = 1; i <= 6; i++) {
      const s = val(`s${i}`, L);
      const v = val(`v${i}`, V);
      const t = val(`t${i}`, T);
      if (s === undefined && v === undefined && t === undefined) continue;
      segments.push({
        dir: dir(`dir${i}`),
        ...(s !== undefined ? { s } : {}),
        ...(v !== undefined ? { v } : {}),
        ...(t !== undefined ? { t } : {}),
      });
    }
    const vehicle = (VEHICLES as readonly string[]).includes(String(p.options.vehicle))
      ? (p.options.vehicle as Body['vehicle'])
      : 'car';
    const bodies: Body[] = [
      {
        vehicle,
        x0: val('x0', L) ?? 0,
        start: val('start', T) ?? 0,
        segments: segments.length ? segments : [{ dir: 1, s: 100, v: 10 }],
        ...(p.values.goal !== undefined ? { goal: p.values.goal * V } : {}),
      },
    ];
    for (const n of [2, 3]) {
      if (p.values[`v_${n}`] === undefined && p.values[`x0_${n}`] === undefined) continue;
      const v = val(`v_${n}`, V) ?? 0;
      const t = val(`t_${n}`, T);
      const s = val(`s_${n}`, L);
      bodies.push({
        vehicle: 'car',
        x0: val(`x0_${n}`, L) ?? 0,
        start: val(`start_${n}`, T) ?? 0,
        segments: [
          {
            dir: dir(`dir_${n}`),
            v,
            ...(s !== undefined ? { s } : t !== undefined ? { t } : { t: TIME_MAX }),
          },
        ],
      });
    }
    return { display: kmh ? 'kmh' : 'si', bodies };
  },

  solve(state) {
    const { bodies, issues } = solveState(state);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    const b = bodies[0];
    if (b) {
      const time = b.end - b.start;
      values.path = b.path;
      values.displacement = b.displacement;
      values.time = time;
      if (time > 0) values.vAvg = b.path / time;
      if (b.vGoal !== undefined) values.vGoal = b.vGoal;
      b.segments.forEach((s, i) =>
        explain.push(
          `s_{${i + 1}} = v_{${i + 1}} t_{${i + 1}} = ${fmt(s.v)} \\cdot ${fmt(s.t)} = ${fmt(s.s)}`,
        ),
      );
      if (time > 0)
        explain.push(
          `v_{ср} = \\dfrac{${b.segments.map((_, i) => `s_{${i + 1}}`).join(' + ')}}{${b.segments.map((_, i) => `t_{${i + 1}}`).join(' + ')}} = \\dfrac{${fmt(b.path)}}{${fmt(time)}} = ${fmt(b.path / time)}`,
        );
      if (b.displacement !== b.path)
        explain.push(`|\\Delta x| = ${fmt(Math.abs(b.displacement))} \\ne s = ${fmt(b.path)}`);
    }
    if (bodies[0] && bodies[1]) {
      const m = bodiesMeeting(bodies[0], bodies[1]);
      if (m) {
        values.meetTime = m.t;
        values.meetX = m.x;
        explain.push(`x_1(t) = x_2(t) \\Rightarrow t = ${fmt(m.t)},\\ x = ${fmt(m.x)}`);
      } else issues.push(issue('note', 'noMeeting'));
    }
    return { values, issues, explain };
  },

  asks: {
    vAvg: { unit: 'm/s', symbol: 'v_ср', digits: 2 },
    path: { unit: 'm', symbol: 's', digits: 1 },
    displacement: { unit: 'm', symbol: 'Δx', digits: 1 },
    time: { unit: 's', symbol: 't', digits: 1 },
    vGoal: { unit: 'm/s', symbol: 'v', digits: 2 },
    meetTime: { unit: 's', symbol: 't_встр', digits: 1 },
    meetX: { unit: 'm', symbol: 'x_встр', digits: 1 },
  },

  /** The classic mistake: the arithmetic mean of the segment speeds; also |Δx|/t instead of s/t. */
  mistake(state, ask, answer) {
    if (ask !== 'vAvg') return null;
    const { bodies } = solveState(state);
    const b = bodies[0];
    if (!b || b.end <= b.start) return null;
    const close = (x: number) =>
      Number.isFinite(x) && Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9);
    const truth = b.path / (b.end - b.start);
    if (close(truth)) return null;
    const moving = b.segments.filter((s) => s.v > 0);
    const meanMoving = moving.reduce((a, s) => a + s.v, 0) / (moving.length || 1);
    const meanAll = b.segments.reduce((a, s) => a + s.v, 0) / b.segments.length;
    if (moving.length > 1 && (close(meanMoving) || close(meanAll))) return 'arithmeticMean';
    if (b.displacement !== b.path && close(Math.abs(b.displacement) / (b.end - b.start)))
      return 'displacementOverTime';
    if (
      b.segments.some((s) => s.v === 0) &&
      moving.length &&
      close(b.path / moving.reduce((a, s) => a + s.t, 0))
    )
      return 'stopsIgnored';
    return null;
  },

  assumptions: [
    'labs.kit.assumptions.uniformSegments',
    'labs.kit.assumptions.instantSpeedChange',
    'labs.kit.assumptions.materialPoint',
  ],
};
