import { issue, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';
import { solveSlopeBody, type SlopeBodyResult } from '../mechanics/body.ts';
import { cosD, sinD } from '../mechanics/types.ts';

/**
 * Ф-07 «Наклонная плоскость» (lab specification, wave 1). A block on a slope on the shared «body»
 * solver (ADR-0010): sliding down, pushed up (two phases: slowing up, then staying or sliding
 * back), a force along the slope or horizontal, static and kinetic friction, the efficiency of the
 * slope. SI inside: kg, N, m, s, degrees.
 */

export const SLOPE_L_MAX = 100;
export const SLOPE_M_MAX = 1000;
export const SLOPE_F_MAX = 10_000;
export const SLOPE_V_MAX = 100;
export const SLOPE_T_MAX = 120;
/** Dynamometer ranges, N. */
export const SLOPE_DYN = [1, 5, 10, 50, 100, 500, 1000, 5000, 10_000] as const;

const stateSchema = z.object({
  g: z.number().min(1).max(30).default(9.8),
  /** Slope angle, degrees. */
  alpha: z.number().min(0).max(90).default(30),
  /** Length of the slope, m. */
  L: z.number().min(0.1).max(SLOPE_L_MAX).default(2),
  m: z.number().min(0.01).max(SLOPE_M_MAX).default(1),
  /** Applied force, N: along the slope upwards or horizontal (pushing into the hill). */
  F: z.number().min(0).max(SLOPE_F_MAX).default(0),
  force: z.enum(['along', 'horizontal']).default('along'),
  muS: z.number().min(-1).max(2).default(0.2),
  muK: z.number().min(-1).max(2).default(0.2),
  /** Initial velocity along the slope, m/s: > 0 — up, < 0 — down. */
  v0: z.number().min(-SLOPE_V_MAX).max(SLOPE_V_MAX).default(0),
  /** Where the block starts: at the top or at the foot of the slope. */
  start: z.enum(['top', 'bottom']).default('top'),
  /** A moment to read the speed and the position, s (empty — none). */
  T: z.number().min(0).max(SLOPE_T_MAX).optional(),
  dyn: z.number().positive().max(SLOPE_F_MAX).default(10),
});
export type SlopeState = z.infer<typeof stateSchema>;

const EPS = 1e-9;

/** Angle of the applied force above the slope line (pointing up the slope). */
export const slopePhi = (s: SlopeState) => (s.force === 'horizontal' ? -s.alpha : 0);

export function slopeRun(s: SlopeState): SlopeBodyResult {
  return solveSlopeBody({
    m: s.m,
    g: s.g,
    alpha: s.alpha,
    F: s.F,
    phi: slopePhi(s),
    muS: Math.max(0, s.muS),
    muK: Math.max(0, s.muK),
    v0: s.v0,
  });
}

/** One piece of the motion along the slope: x(t) = x0 + v0·(t − t0) + a·(t − t0)²/2 on [t0, t1]. */
export interface SlopePiece {
  t0: number;
  t1: number;
  x0: number;
  v0: number;
  a: number;
}

export interface SlopeMotion {
  pieces: SlopePiece[];
  /** When the block leaves the slope (at the top or the foot), or null — it stays on it. */
  tEnd: number | null;
  endAt: 'top' | 'bottom' | null;
  /** Speed when it leaves the slope. */
  vEnd: number | null;
  /** Total path along the slope until tEnd (or until it stops for good). */
  path: number;
}

/** First moment t > 0 when x0 + v·t + a·t²/2 reaches the level X, or null. */
function reach(x0: number, v: number, a: number, X: number): number | null {
  const c = x0 - X;
  if (Math.abs(a) < EPS) {
    if (Math.abs(v) < EPS) return null;
    const t = -c / v;
    return t > EPS ? t : null;
  }
  const D = v * v - 2 * a * c;
  if (D < 0) return null;
  const r = Math.sqrt(D);
  const roots = [(-v - r) / a, (-v + r) / a].filter((t) => t > EPS).sort((p, q) => p - q);
  return roots[0] ?? null;
}

/** The motion of the block along the slope (x from the foot, up positive) until it leaves it. */
export function slopeMotion(s: SlopeState, r: SlopeBodyResult): SlopeMotion {
  const L = s.L;
  const pieces: SlopePiece[] = [];
  let t = 0;
  let x = s.start === 'top' ? L : 0;
  let path = 0;
  const leave = (x0: number, v: number, a: number, limit: number) => {
    const tb = reach(x0, v, a, 0);
    const tt = reach(x0, v, a, L);
    const cands = [
      ...(tb !== null && tb <= limit + EPS ? [{ t: tb, at: 'bottom' as const }] : []),
      ...(tt !== null && tt <= limit + EPS ? [{ t: tt, at: 'top' as const }] : []),
    ].sort((p, q) => p.t - q.t);
    return cands[0] ?? null;
  };
  if (s.v0 !== 0) {
    const limit = r.tStop ?? Infinity;
    const out = leave(x, s.v0, r.a1, limit);
    if (out) {
      pieces.push({ t0: 0, t1: out.t, x0: x, v0: s.v0, a: r.a1 });
      const v = s.v0 + r.a1 * out.t;
      return {
        pieces,
        tEnd: out.t,
        endAt: out.at,
        vEnd: Math.abs(v),
        path: Math.abs(out.at === 'top' ? L - x : x),
      };
    }
    if (r.tStop === null) {
      // Never stops and never leaves (cannot happen on a finite slope with v ≠ 0): keep it finite.
      pieces.push({ t0: 0, t1: SLOPE_T_MAX, x0: x, v0: s.v0, a: r.a1 });
      return { pieces, tEnd: null, endAt: null, vEnd: null, path: 0 };
    }
    const ts = r.tStop;
    pieces.push({ t0: 0, t1: ts, x0: x, v0: s.v0, a: r.a1 });
    const nx = x + (s.v0 * ts) / 2;
    path += Math.abs(nx - x);
    x = nx;
    t = ts;
  }
  if (!r.moves || Math.abs(r.a) < EPS) {
    pieces.push({ t0: t, t1: Infinity, x0: x, v0: 0, a: 0 });
    return { pieces, tEnd: null, endAt: null, vEnd: null, path };
  }
  // From rest: at the foot sliding down (or at the top pulled up) — it leaves the slope at once.
  const target = r.a < 0 ? 0 : L;
  const d = Math.abs(target - x);
  const dt = Math.sqrt((2 * d) / Math.abs(r.a));
  pieces.push({ t0: t, t1: t + dt, x0: x, v0: 0, a: r.a });
  return {
    pieces,
    tEnd: t + dt,
    endAt: r.a < 0 ? 'bottom' : 'top',
    vEnd: Math.abs(r.a) * dt,
    path: path + d,
  };
}

/** Position (from the foot) and signed velocity of the block at the moment t. */
export function slopeAt(m: SlopeMotion, t: number): { x: number; v: number } {
  const p =
    m.pieces.find((q) => t >= q.t0 - EPS && t <= q.t1 + EPS) ?? m.pieces[m.pieces.length - 1]!;
  const u = Math.min(Math.max(0, t - p.t0), p.t1 - p.t0);
  const stopped = t > p.t1 + EPS;
  return { x: p.x0 + p.v0 * u + (p.a * u * u) / 2, v: stopped ? 0 : p.v0 + p.a * u };
}

/** Force along the slope (or horizontal) that raises the block evenly, or null if it cannot. */
export function raiseForce(s: SlopeState): number | null {
  const mu = Math.max(0, s.muK);
  const need = s.m * s.g * (sinD(s.alpha) + mu * cosD(s.alpha));
  if (s.force === 'along') return need;
  const d = cosD(s.alpha) - mu * sinD(s.alpha);
  return d > EPS ? need / d : null;
}

/** The smallest dynamometer range that holds the force. */
export const slopeDynFor = (F: number) => SLOPE_DYN.find((d) => d >= F - EPS) ?? SLOPE_F_MAX;

const fmt = (n: number) => String(Number(n.toPrecision(6))).replace('.', '{,}');
const r3 = (n: number) => Number(n.toFixed(3));

function check(s: SlopeState): Issue[] {
  if (s.muS < 0 || s.muK < 0) return [issue('impossible', 'muNegative')];
  if (s.muK > s.muS + EPS)
    return [issue('impossible', 'muKineticOver', { muK: s.muK, muS: s.muS })];
  return [];
}

export const slope: KitLab<SlopeState> = {
  code: 'slope',
  specId: 'Ф-07',
  stateSchema,
  limits: {},
  /** A 1 kg block at the top of a 2 m slope of 30°, μ = 0,2: tg 30° > 0,2, it slides down. */
  defaultState: () => stateSchema.parse({}),

  /**
   * Task values: alpha (degrees) or h and L, m (or p — the weight), F, mu (muS, muK), v0, T (or
   * t), g (10 by default), a (sliding down from rest: finds μ), eff (%, raising: finds μ), ff (the
   * friction: finds μ). Options: force ('along' | 'horizontal'), start ('top' | 'bottom'), dir
   * ('up' | 'down' — the direction of v0), uniform (true: raised evenly by F — finds μ, or the
   * angle when μ = 0).
   */
  fromPreset(p: Preset): SlopeState {
    const val = p.values;
    const g = val.g ?? 10;
    const m = val.m ?? (val.p !== undefined ? val.p / g : 1);
    const force = p.options.force === 'horizontal' ? 'horizontal' : 'along';
    let alpha = val.alpha;
    let L = val.L;
    if (alpha === undefined && val.h !== undefined && L !== undefined && val.h <= L)
      alpha = (Math.asin(val.h / L) * 180) / Math.PI;
    let mu = val.mu ?? val.muS;
    const F = val.F;
    if (p.options.uniform === true && F !== undefined && force === 'along') {
      if (alpha === undefined && (mu ?? 0) === 0 && F <= m * g)
        alpha = (Math.asin(F / (m * g)) * 180) / Math.PI;
      else if (alpha !== undefined && mu === undefined)
        mu = (F - m * g * sinD(alpha)) / (m * g * cosD(alpha));
    }
    alpha ??= 30;
    if (L === undefined && val.h !== undefined && sinD(alpha) > EPS) L = val.h / sinD(alpha);
    const sa = sinD(alpha);
    const ca = cosD(alpha);
    if (mu === undefined && val.ff !== undefined && ca > EPS) mu = val.ff / (m * g * ca);
    if (mu === undefined && val.eff !== undefined && val.eff > 0 && ca > EPS)
      mu = (sa * (100 / val.eff - 1)) / ca;
    if (mu === undefined && val.a !== undefined && ca > EPS) mu = (g * sa - val.a) / (g * ca);
    const dir = p.options.dir === 'down' ? -1 : 1;
    const v0 = val.v0 !== undefined ? dir * Math.abs(val.v0) : 0;
    const start =
      p.options.start === 'bottom' || p.options.start === 'top'
        ? p.options.start
        : v0 > 0
          ? 'bottom'
          : 'top';
    const muS = mu ?? 0;
    const parsed = stateSchema.safeParse({
      g,
      alpha,
      L: L ?? 2,
      m,
      F: F ?? 0,
      force,
      muS,
      muK: val.muK ?? muS,
      v0,
      start,
      T: val.T ?? val.t,
      dyn: slopeDynFor(F ?? 0),
    });
    return parsed.success ? parsed.data : slope.defaultState();
  },

  solve(s) {
    const issues = check(s);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    if (issues.length > 0) return { values, issues, explain };
    const g = s.g;
    const sa = sinD(s.alpha);
    const ca = cosD(s.alpha);
    const r = slopeRun(s);
    const mo = slopeMotion(s, r);
    const Fpar = s.F * cosD(slopePhi(s));

    values.alpha = s.alpha;
    values.L = s.L;
    values.h = s.L * sa;
    values.m = s.m;
    values.mu = s.muS;
    values.F = s.F;
    values.Fg = s.m * g;
    values.mgSin = s.m * g * sa;
    values.mgCos = s.m * g * ca;
    values.N = r.N;
    values.frictionMax = r.fStaticMax;
    values.frictionKin = r.fKinetic;
    values.friction = r.friction;
    values.a = Math.abs(s.v0 !== 0 ? r.a1 : r.a);
    values.alphaSlip = (Math.atan(Math.max(0, s.muS)) * 180) / Math.PI;
    values.Ep = s.m * g * values.h;
    const up = raiseForce(s);
    if (up !== null) values.Fup = up;
    values.Fhold = Math.max(0, s.m * g * (sa - Math.max(0, s.muS) * ca));
    // Efficiency of raising: useful mgh over the work of the force along the path L.
    // A given force counts only if it can raise the block (Fpar ≥ mg·sinα); otherwise the even raise.
    const used =
      Fpar >= values.mgSin - EPS && Fpar > EPS
        ? Fpar
        : up !== null
          ? s.force === 'along'
            ? up
            : up * ca
          : null;
    if (used !== null && used > EPS) {
      values.eff = (100 * values.mgSin) / used;
      values.Afr = used * s.L - values.Ep;
    }
    if (r.tStop !== null) {
      values.tStop = r.tStop;
      values.sStop = (Math.abs(s.v0) * r.tStop) / 2;
      if (r.moves) values.aBack = Math.abs(r.a);
    }
    if (mo.tEnd !== null) {
      values.tEnd = mo.tEnd;
      values.vEnd = mo.vEnd!;
      values.Q = r.fKinetic * mo.path;
    }
    if (s.T !== undefined) {
      const at = slopeAt(mo, mo.tEnd !== null ? Math.min(s.T, mo.tEnd) : s.T);
      values.vAt = Math.abs(at.v);
      values.xAt = at.x;
    }

    explain.push(
      `mg\\sin\\alpha = ${fmt(values.mgSin)}\\ \\text{Н},\\quad N = mg\\cos\\alpha${s.F && s.force === 'horizontal' ? ' + F\\sin\\alpha' : ''} = ${fmt(r.N)}\\ \\text{Н}`,
      `F_{\\text{тр.max}} = \\mu N = ${fmt(r.fStaticMax)}\\ \\text{Н}`,
    );
    if (s.v0 !== 0)
      explain.push(
        `a_1 = \\dfrac{F_\\parallel - mg\\sin\\alpha ${s.v0 > 0 ? '-' : '+'} \\mu N}{m} = ${fmt(r.a1)}\\ \\text{м/с}^2`,
      );
    if (r.tStop !== null) {
      explain.push(
        `t_{\\text{ост}} = ${fmt(r.tStop)}\\ \\text{с},\\quad s = ${fmt(values.sStop!)}\\ \\text{м}`,
      );
      if (r.moves)
        issues.push(
          issue('note', 'slopeSlidesBack', {
            t: r3(r.tStop),
            s: r3(values.sStop!),
            a: r3(Math.abs(r.a)),
          }),
        );
      else issues.push(issue('note', 'slopeStopsStays', { t: r3(r.tStop) }));
    }
    if ((s.v0 === 0 || r.tStop !== null) && !r.moves) {
      if (s.v0 === 0)
        issues.push(issue('note', 'slopeHolds', { f: r3(r.friction), max: r3(r.fStaticMax) }));
      explain.push(
        `|F_\\parallel - mg\\sin\\alpha| \\le \\mu N \\Rightarrow \\text{покой},\\ F_{\\text{тр}} = ${fmt(r.friction)}\\ \\text{Н}`,
      );
    } else if (s.v0 === 0 || r.tStop !== null) {
      explain.push(
        `a = \\dfrac{|F_\\parallel - mg\\sin\\alpha| - \\mu N}{m} = ${fmt(Math.abs(r.a))}\\ \\text{м/с}^2`,
      );
    }
    if (mo.tEnd !== null) {
      explain.push(`t = ${fmt(mo.tEnd)}\\ \\text{с},\\quad v = ${fmt(mo.vEnd!)}\\ \\text{м/с}`);
      if (mo.endAt === 'top') issues.push(issue('note', 'slopeTopReached'));
    }
    if (values.eff !== undefined && values.Fup !== undefined)
      explain.push(`\\eta = \\dfrac{mgh}{F_\\parallel L} = ${fmt(values.eff)}\\ \\%`);
    if (s.F > s.dyn + EPS) issues.push(issue('accident', 'dynOverflow', { max: s.dyn }));
    return { values, issues, explain };
  },

  asks: {
    a: { unit: 'm/s2', symbol: 'a', digits: 3 },
    aBack: { unit: 'm/s2', symbol: 'a', digits: 3 },
    mgSin: { unit: 'N', symbol: 'mg sinα', digits: 3 },
    N: { unit: 'N', symbol: 'N', digits: 3 },
    friction: { unit: 'N', symbol: 'F_тр', digits: 3 },
    frictionKin: { unit: 'N', symbol: 'F_тр', digits: 3 },
    frictionMax: { unit: 'N', symbol: 'F_тр.max', digits: 3 },
    Fup: { unit: 'N', symbol: 'F', digits: 3 },
    Fhold: { unit: 'N', symbol: 'F', digits: 3 },
    alphaSlip: { unit: 'deg', symbol: 'α', digits: 3 },
    eff: { unit: '%', symbol: 'η', digits: 3 },
    Afr: { unit: 'J', symbol: 'A', digits: 3 },
    Q: { unit: 'J', symbol: 'Q', digits: 3 },
    h: { unit: 'm', symbol: 'h', digits: 3 },
    tEnd: { unit: 's', symbol: 't', digits: 3 },
    vEnd: { unit: 'm/s', symbol: 'v', digits: 3 },
    tStop: { unit: 's', symbol: 't', digits: 3 },
    sStop: { unit: 'm', symbol: 's', digits: 3 },
    vAt: { unit: 'm/s', symbol: 'v', digits: 3 },
    xAt: { unit: 'm', symbol: 'x', digits: 3 },
    mu: { unit: '1', symbol: 'μ', digits: 3 },
  },

  /**
   * Typical mistakes: sin and cos swapped, the friction with the wrong sign on the way up, a
   * block that stays taken as sliding, the friction forgotten, N taken as mg, height and length
   * swapped in F = mgh/L.
   */
  mistake(s, ask, answer) {
    const sol = slope.solve(s);
    const truth = sol.values[ask];
    if (truth === undefined) return null;
    const near = (x: number | undefined) =>
      x !== undefined &&
      Number.isFinite(x) &&
      Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9) + 1e-9;
    if (near(truth)) return null;
    const g = s.g;
    const sa = sinD(s.alpha);
    const ca = cosD(s.alpha);
    const mu = Math.max(0, s.muK);
    const r = slopeRun(s);
    if (ask === 'mgSin' && near(s.m * g * ca)) return 'sinCos';
    if (ask === 'N' && s.alpha > 0 && s.alpha !== 45 && near(s.m * g * sa)) return 'sinCos';
    if (ask === 'N' && s.alpha > 0 && near(s.m * g)) return 'slopeNIsMg';
    if ((ask === 'frictionKin' || ask === 'friction') && s.alpha > 0 && near(mu * s.m * g))
      return 'slopeNIsMg';
    if (ask === 'a') {
      if (s.v0 !== 0 && near(Math.abs(r.drive + Math.sign(s.v0) * r.fKinetic) / s.m))
        return 'frictionSign';
      if (s.v0 === 0 && !r.moves && near(Math.abs(r.drive - Math.sign(r.drive) * r.fKinetic) / s.m))
        return 'slopeStatic';
      if (near(Math.abs(r.drive) / s.m) && r.fKinetic > EPS) return 'frictionForgotten';
      if (s.alpha !== 45 && near(Math.abs(g * (ca - mu * sa)))) return 'sinCos';
    }
    if (ask === 'Fup' && sa > EPS && sa < 1 - EPS && near((s.m * g) / sa)) return 'heightLength';
    return null;
  },

  assumptions: ['labs.kit.assumptions.materialPoint', 'labs.kit.assumptions.slopeIdeal'],
};
