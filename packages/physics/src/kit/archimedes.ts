import { issue, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-15 «Закон Архимеда и плавание тел» (lab specification, ADR-0017): an aquarium with a liquid
 * (and an optional lighter layer on top), one body or a raft of n equal blocks with a load on top.
 * The body floats free, hangs on a dynamometer thread, or is pushed fully under by a rod.
 *
 * Exact geometry: the bodies are vertical boxes a × a × h; the liquids fill the vessel around them
 * (the level rises by V_sub / S), overflow is poured out of the top and counted. F_A = g Σ ρᵢ Vᵢ for
 * the parts of the body in each liquid. The floating position solves F_A(z) = Mg for the height z
 * of the body's bottom (F_A is monotone in z; bisection to machine precision); a body heavier than
 * the largest F_A rests on the bottom.
 */

export const ARCH_SUPPORTS = ['free', 'thread', 'push'] as const;
export type ArchSupport = (typeof ARCH_SUPPORTS)[number];
export const ARCH_BODIES_MAX = 10;
export const ARCH_RHO_MIN = 50;
export const ARCH_RHO_MAX = 50_000;

const layerSchema = z.object({
  on: z.boolean().default(false),
  /** Density of the upper liquid, kg/m³ (lighter than the lower one). */
  rho: z.number().min(ARCH_RHO_MIN).max(ARCH_RHO_MAX).default(800),
  /** Its thickness before the body is put in, m. */
  h: z.number().min(0).max(100).default(0.03),
});

const stateSchema = z.object({
  /** Density of the (lower) liquid, kg/m³. */
  rhoL: z.number().min(ARCH_RHO_MIN).max(ARCH_RHO_MAX).default(1000),
  layer: layerSchema.default({ on: false, rho: 800, h: 0.03 }),
  /** Vessel: area of the bottom, m² (a square aquarium), height, initial depth of the liquid, m. */
  S: z.number().min(1e-4).max(1e4).default(0.0144),
  H: z.number().min(0.01).max(100).default(0.2),
  h0: z.number().min(0).max(100).default(0.12),
  /** Material of the body, kg/m³; side of the square base and height, m; hollow inside, m³. */
  rho: z.number().min(ARCH_RHO_MIN).max(ARCH_RHO_MAX).default(2700),
  a: z.number().min(0.001).max(50).default(0.04),
  hb: z.number().min(0.001).max(50).default(0.04),
  cavity: z.number().min(0).max(1e6).default(0),
  /** Number of equal blocks tied side by side (a raft). */
  n: z.number().int().min(1).max(ARCH_BODIES_MAX).default(1),
  /** Load on top of the body (raft), kg; it stays out of the liquid. */
  load: z.number().min(0).max(1e6).default(0),
  support: z.enum(ARCH_SUPPORTS).default('thread'),
  /** Thread: share of the body's height under the surface (1 — fully under). */
  dip: z.number().min(0).max(1).default(1),
  g: z.number().min(1).max(30).default(9.8),
});
export type ArchState = z.infer<typeof stateSchema>;

/** Length of the overlap of [a0, a1] and [b0, b1]. */
const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

export interface ArchFill {
  /** Height of the bottom of the body above the bottom of the vessel, m. */
  z: number;
  /** Interface between the liquids and the free surface, m (equal without a layer). */
  h1: number;
  h2: number;
  /** Heights of the body under each liquid, m. */
  o1: number;
  o2: number;
  /** Liquid poured over the edge, m³, and the volumes that stay. */
  spilled: number;
  V1: number;
  V2: number;
  /** Buoyant force, N. */
  FA: number;
}

/** Footprint of the body (raft), m². */
export const archArea = (s: ArchState) => s.n * s.a * s.a;
/** Volume of the body (raft), m³. */
export const archVolume = (s: ArchState) => s.n * s.a * s.a * s.hb;
/** Mass of the body (raft) without the load, kg. */
export const archMass = (s: ArchState) => s.n * s.rho * (s.a * s.a * s.hb - s.cavity);

/** Liquids around a body whose bottom is at height z. */
export function archFill(s: ArchState, z: number): ArchFill {
  const S = s.S;
  const A = archArea(s);
  const hb = s.hb;
  // Volume the vessel holds below height y with the body in it.
  const cap = (y: number) => S * y - A * overlap(0, y, z, z + hb);
  const inv = (vol: number) => {
    if (vol <= S * z) return vol / S;
    const mid = S * z + (S - A) * hb;
    if (vol <= mid) return z + (vol - S * z) / (S - A);
    return z + hb + (vol - mid) / S;
  };
  let V1 = S * s.h0;
  let V2 = s.layer.on ? S * s.layer.h : 0;
  const room = cap(s.H);
  let spilled = 0;
  if (V1 + V2 > room) {
    spilled = V1 + V2 - room;
    const fromTop = Math.min(V2, spilled);
    V2 -= fromTop;
    V1 -= spilled - fromTop;
  }
  const h1 = Math.min(s.H, inv(V1));
  const h2 = Math.min(s.H, inv(V1 + V2));
  const o1 = overlap(0, h1, z, z + hb);
  const o2 = overlap(h1, h2, z, z + hb);
  const rho2 = s.layer.on ? s.layer.rho : s.rhoL;
  return { z, h1, h2, o1, o2, spilled, V1, V2, FA: s.g * A * (s.rhoL * o1 + rho2 * o2) };
}

/** Largest z of interest: the body is surely out of the liquid above it. */
const zTop = (s: ArchState) => s.H + s.hb;

/** Bisection for a decreasing function f on [lo, hi] (f(lo) ≥ 0 ≥ f(hi)). */
function bisect(f: (z: number) => number, lo: number, hi: number) {
  for (let i = 0; i < 200 && hi - lo > 1e-15 * Math.max(1, hi); i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Position of a body held fully under: its top 15 % of its height below the surface. */
function underPosition(s: ArchState): { z: number; full: boolean } {
  const A = archArea(s);
  const total = s.S * s.h0 + (s.layer.on ? s.S * s.layer.h : 0);
  const surface = Math.min(s.H, (total + A * s.hb) / s.S);
  const z = surface - 1.15 * s.hb;
  if (z >= 0) return { z, full: true };
  return { z: 0, full: surface >= s.hb };
}

export type ArchPose = 'floats' | 'bottom' | 'thread' | 'push';

export interface ArchResult {
  fill: ArchFill;
  pose: ArchPose;
  /** Total mass (body + load), kg; external upward force (thread +, rod −), N; bottom reaction, N. */
  M: number;
  up: number;
  N: number;
  /** The thread went slack / the rod is not needed: the body floats or sinks by itself. */
  slack: boolean;
  /** The body cannot reach the asked depth: the liquid is too shallow. */
  shallow: boolean;
}

/** Equilibrium of a free body: floating at F_A = Mg or resting on the bottom. */
function freeBody(s: ArchState, M: number): { fill: ArchFill; pose: ArchPose; N: number } {
  const W = M * s.g;
  const atBottom = archFill(s, 0);
  if (atBottom.FA <= W) return { fill: atBottom, pose: 'bottom', N: W - atBottom.FA };
  const z = bisect((x) => archFill(s, x).FA - W, 0, zTop(s));
  return { fill: archFill(s, z), pose: 'floats', N: 0 };
}

export function archSolveState(s: ArchState): ArchResult {
  const M = archMass(s) + s.load;
  const W = M * s.g;
  const free = (slack: boolean, shallow = false): ArchResult => {
    const f = freeBody(s, M);
    return { fill: f.fill, pose: f.pose, M, up: 0, N: f.N, slack, shallow };
  };
  if (s.support === 'free') return free(false);
  let z: number;
  let shallow = false;
  if (s.support === 'push' || s.dip >= 1) {
    const u = underPosition(s);
    z = u.z;
    shallow = !u.full;
  } else {
    const want = s.dip * s.hb;
    const sub = (x: number) => {
      const f = archFill(s, x);
      return f.o1 + f.o2;
    };
    if (sub(0) < want) {
      z = 0;
      shallow = true;
    } else z = bisect((x) => sub(x) - want, 0, zTop(s));
  }
  const fill = archFill(s, z);
  const up = W - fill.FA;
  if (s.support === 'thread' && up < 0) return free(true, shallow);
  if (s.support === 'push' && up > 0) return free(true, shallow);
  return { fill, pose: s.support, M, up, N: 0, slack: false, shallow };
}

/** Largest load the body (raft) carries before it goes fully under, kg (0 if it sinks alone). */
export function archCapacity(s: ArchState): number {
  const u = underPosition(s);
  const f = archFill(s, u.z);
  return Math.max(0, f.FA / s.g - archMass(s));
}

function check(s: ArchState): Issue[] {
  const out: Issue[] = [];
  const w = Math.sqrt(s.S);
  if (s.a >= w || s.n * s.a >= w) out.push(issue('impossible', 'archBodyTooBig'));
  if (s.cavity >= s.a * s.a * s.hb) out.push(issue('impossible', 'archCavityTooBig'));
  if (s.h0 + (s.layer.on ? s.layer.h : 0) > s.H) out.push(issue('impossible', 'archTooMuchLiquid'));
  if (s.layer.on && s.layer.rho >= s.rhoL) out.push(issue('impossible', 'archLayerHeavier'));
  return out;
}

const fmt = (x: number) => String(Number(x.toPrecision(4))).replace('.', '{,}');
const close = (a: number, b: number | undefined, rel = 0.01) =>
  b !== undefined && Number.isFinite(b) && Math.abs(a - b) <= rel * Math.max(Math.abs(b), 1e-12);

/** A «nice» size not below x (1, 2, 2.5, 5 × 10ᵏ). */
function niceUp(x: number) {
  const p = 10 ** Math.floor(Math.log10(x));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= x - 1e-12) return m * p;
  return 10 * p;
}

export const archimedes: KitLab<ArchState> = {
  code: 'archimedes',
  specId: 'Ф-15',
  stateSchema,
  limits: {},
  /** Free mode: an aluminium cube 4 cm on a dynamometer above a 12 × 12 cm aquarium with water. */
  defaultState: () => stateSchema.parse({}),

  /**
   * Task values (SI): `V` (body volume; or `a`, `hb`), `rho` (material), `m` (mass), `P` and `Pw`
   * (weight in air and in the liquid), `Vc` (hollow), `rhoL`, `p` (% of the volume under the
   * surface when floating), `above` (height above the surface, with `a`), `n`, `load`, `S`, `H`,
   * `h0`, `rho2` and `h2` (upper layer), `dip`, `g`. Options: `support` (free/thread/push).
   * The vessel is chosen to fit the body when the task does not give it.
   */
  fromPreset(p: Preset): ArchState {
    const v = p.values;
    const o = p.options;
    const g = v.g ?? 10;
    let rhoL = v.rhoL ?? 1000;
    const n = Math.max(1, Math.min(ARCH_BODIES_MAX, Math.round(v.n ?? 1)));
    let rho = v.rho;
    let V = v.V;
    let cavity = v.Vc ?? 0;
    if (v.P !== undefined && v.Pw !== undefined && v.P > v.Pw) {
      V = (v.P - v.Pw) / (rhoL * g);
      const m = v.P / g;
      if (rho !== undefined) cavity = Math.max(0, V - m / rho);
      else rho = m / V;
    } else if (v.Pw !== undefined && rho !== undefined && rho > rhoL) {
      // Weight in the liquid and the density: V = P_ж / ((ρ − ρ_ж) g).
      V = v.Pw / ((rho - rhoL) * g);
    }
    if (v.m !== undefined) {
      if (V !== undefined && rho === undefined) rho = v.m / V;
      else if (rho !== undefined && V === undefined) V = v.m / rho;
    }
    if (v.p !== undefined && v.p > 0) {
      if (v.rhoL === undefined && rho !== undefined) rhoL = (rho * 100) / v.p;
      else if (rho === undefined) rho = (rhoL * v.p) / 100;
    }
    let a = v.a;
    let hb = v.hb ?? a;
    if (a === undefined) {
      const each = (V ?? 6.4e-5) / n;
      a = hb !== undefined ? Math.sqrt(each / hb) : Math.cbrt(each);
      hb ??= a;
    }
    if (v.above !== undefined && hb! > v.above && rho === undefined)
      rho = (rhoL * (hb! - v.above)) / hb!;
    rho ??= 2700;
    hb ??= a;
    const support: ArchSupport =
      typeof o.support === 'string' && (ARCH_SUPPORTS as readonly string[]).includes(o.support)
        ? (o.support as ArchSupport)
        : v.Pw !== undefined
          ? 'thread'
          : 'free';
    // Vessel: wide enough for the raft, deep enough to put the body fully under without overflow.
    const w = v.S !== undefined ? Math.sqrt(v.S) : niceUp(Math.max(0.12, 2.2 * n * a, 2.2 * hb));
    const S = w * w;
    const Vb = n * a * a * hb;
    const h0 = v.h0 ?? niceUp(Math.max(0.06, 1.6 * hb + Vb / S));
    const layerH = v.h2 ?? 0;
    const H = v.H ?? niceUp((h0 + layerH + Vb / S) * 1.25 + 0.01);
    const parsed = stateSchema.safeParse({
      rhoL,
      ...(v.rho2 !== undefined ? { layer: { on: true, rho: v.rho2, h: layerH } } : {}),
      S,
      H,
      h0,
      rho,
      a,
      hb,
      cavity,
      n,
      load: v.load ?? 0,
      support,
      ...(v.dip !== undefined ? { dip: v.dip } : {}),
      g,
    });
    return parsed.success ? parsed.data : archimedes.defaultState();
  },

  solve(s) {
    const issues = check(s);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    if (issues.some((i) => i.kind === 'impossible')) return { values, issues, explain };
    const r = archSolveState(s);
    const f = r.fill;
    const A = archArea(s);
    const V = archVolume(s);
    const m = archMass(s);
    const sub = f.o1 + f.o2;
    const Vsub = A * sub;
    const h00 = s.h0 + (s.layer.on ? s.layer.h : 0);
    values.V = V;
    values.Vabove = V - Vsub;
    if (s.cavity > 0) values.Vc = s.n * s.cavity;
    values.m = m;
    values.P = m * s.g;
    values.rho = m / V;
    values.rhoL = s.rhoL;
    values.FA = f.FA;
    values.Vsub = Vsub;
    values.mL = f.FA / s.g;
    values.share = (Vsub / V) * 100;
    values.h = f.h2;
    values.dh = f.h2 - h00;
    values.d = sub;
    values.above = Math.max(0, s.hb - sub);
    values.mMax = archCapacity(s);
    values.scale =
      s.rhoL * f.V1 + (s.layer.on ? s.layer.rho : s.rhoL) * f.V2 + (r.M * s.g - r.up) / s.g;
    if (f.spilled > 0) values.spilled = f.spilled;
    if (r.pose === 'thread') {
      values.Pw = r.up;
      values.T = r.up;
    }
    if (r.pose === 'push') values.F = -r.up;
    if (r.pose === 'bottom') values.N = r.N;
    // Weight in the liquid when fully under (the dynamometer reading of the task).
    if (r.pose !== 'thread') {
      const Pw = r.M * s.g - archFill(s, underPosition(s).z).FA;
      if (Pw >= 0) values.Pw = Pw;
    }

    if (r.pose === 'bottom') issues.push(issue('note', 'archSinks'));
    if (r.slack)
      issues.push(issue('note', s.support === 'thread' ? 'archThreadSlack' : 'archPushNotNeeded'));
    if (r.shallow) issues.push(issue('note', 'archTooShallow'));
    if (f.spilled > 0)
      issues.push(
        issue('accident', 'archOverflow', { v: Number((f.spilled * 1e6).toPrecision(4)) }),
      );
    if (r.pose === 'floats' && s.load > 0 && values.above < 1e-9)
      issues.push(issue('note', 'archRaftAwash'));
    if (s.load > 0 && r.pose === 'bottom') issues.push(issue('accident', 'archRaftSank'));

    const rho2 = s.layer.on ? s.layer.rho : s.rhoL;
    if (s.layer.on && f.o2 > 0 && f.o1 > 0)
      explain.push(
        `F_A = \\rho_1 g V_1 + \\rho_2 g V_2 = ${fmt(s.rhoL)} \\cdot ${fmt(s.g)} \\cdot ${fmt(A * f.o1)} + ${fmt(rho2)} \\cdot ${fmt(s.g)} \\cdot ${fmt(A * f.o2)} = ${fmt(f.FA)}\\ \\text{Н}`,
      );
    else
      explain.push(
        `F_A = \\rho_{\\text{ж}} g V_{\\text{погр}} = ${fmt(f.o2 > 0 && f.o1 === 0 ? rho2 : s.rhoL)} \\cdot ${fmt(s.g)} \\cdot ${fmt(Vsub)} = ${fmt(f.FA)}\\ \\text{Н}`,
      );
    if (r.pose === 'floats')
      explain.push(
        `\\text{плавает: } F_A = Mg,\\ \\dfrac{V_{\\text{погр}}}{V} = ${fmt(values.share / 100)}`,
      );
    if (r.pose === 'thread')
      explain.push(
        `P_{\\text{ж}} = mg - F_A = ${fmt(r.M * s.g)} - ${fmt(f.FA)} = ${fmt(r.up)}\\ \\text{Н}`,
      );
    if (r.pose === 'push')
      explain.push(`F = F_A - mg = ${fmt(f.FA)} - ${fmt(r.M * s.g)} = ${fmt(-r.up)}\\ \\text{Н}`);
    if (r.pose === 'bottom')
      explain.push(`N = mg - F_A = ${fmt(r.M * s.g)} - ${fmt(f.FA)} = ${fmt(r.N)}\\ \\text{Н}`);
    explain.push(
      `\\Delta h = \\dfrac{V_{\\text{погр}}}{S} = \\dfrac{${fmt(Vsub)}}{${fmt(s.S)}} = ${fmt(Vsub / s.S)}\\ \\text{м}`,
    );
    if (f.spilled > 0) explain.push(`V_{\\text{вылилось}} = ${fmt(f.spilled)}\\ \\text{м}^3`);
    return { values, issues, explain };
  },

  asks: {
    FA: { unit: 'N', symbol: 'F_A', digits: 3 },
    P: { unit: 'N', symbol: 'P', digits: 3 },
    Pw: { unit: 'N', symbol: 'P_ж', digits: 3 },
    T: { unit: 'N', symbol: 'T', digits: 3 },
    F: { unit: 'N', symbol: 'F', digits: 3 },
    N: { unit: 'N', symbol: 'N', digits: 3 },
    V: { unit: 'm3', symbol: 'V', digits: 4 },
    Vsub: { unit: 'm3', symbol: 'V_погр', digits: 4 },
    Vabove: { unit: 'm3', symbol: 'V', digits: 4 },
    Vc: { unit: 'm3', symbol: 'V_пол', digits: 4 },
    spilled: { unit: 'm3', symbol: 'V', digits: 4 },
    rho: { unit: 'kg/m3', symbol: 'ρ', digits: 0 },
    rhoL: { unit: 'kg/m3', symbol: 'ρ_ж', digits: 0 },
    share: { unit: '%', symbol: 'V_погр/V', digits: 1 },
    h: { unit: 'm', symbol: 'h', digits: 4 },
    dh: { unit: 'm', symbol: 'Δh', digits: 4 },
    d: { unit: 'm', symbol: 'h_погр', digits: 4 },
    above: { unit: 'm', symbol: 'h', digits: 4 },
    m: { unit: 'kg', symbol: 'm', digits: 3 },
    mL: { unit: 'kg', symbol: 'm_ж', digits: 3 },
    mMax: { unit: 'kg', symbol: 'm', digits: 3 },
    scale: { unit: 'kg', symbol: 'm', digits: 3 },
  },

  mistake(s, ask, answer) {
    const sol = archimedes.solve(s);
    const v = sol.values;
    const truth = v[ask];
    if (truth === undefined || close(answer, truth)) return null;
    const g = s.g;
    const P = v.P!;
    const FA = v.FA!;
    const V = v.V!;
    const Vsub = v.Vsub!;
    const forces = ['FA', 'P', 'Pw', 'T', 'F', 'N'];
    if (ask === 'FA' && close(answer, v.rho! * g * Vsub)) return 'archBodyDensity';
    if (ask === 'FA' && Vsub < V * 0.999 && close(answer, s.rhoL * g * V)) return 'archWholeVolume';
    if (ask === 'dh' && Vsub < V * 0.999 && close(answer, V / s.S)) return 'archWholeVolume';
    if (ask === 'FA' && close(answer, P)) return 'archWeightInAir';
    if ((ask === 'Pw' || ask === 'T') && close(answer, P)) return 'archWeightInAir';
    if ((ask === 'Pw' || ask === 'T') && close(answer, P + FA)) return 'archAddForce';
    if (ask === 'N' && close(answer, P)) return 'archWeightInAir';
    if (forces.includes(ask) && close(answer, truth / g)) return 'forgotG';
    if (ask === 'm' || ask === 'mMax' || ask === 'mL') {
      if (close(answer, truth * g)) return 'forgotG';
    }
    if (ask === 'V' && close(answer, truth * g)) return 'forgotG';
    if (ask === 'share' && v.rho! > 0 && close(answer, (s.rhoL / v.rho!) * 100))
      return 'archShareInverse';
    if (ask === 'rhoL' && close(answer, (v.rho! * v.rho!) / s.rhoL)) return 'archShareInverse';
    if (ask === 'mMax' && close(answer, s.rhoL * V)) return 'archCapacityTotal';
    if (ask === 'rho' && v.Pw !== undefined && v.Pw > 0 && close(answer, (s.rhoL * P) / v.Pw))
      return 'archDensityRatio';
    return null;
  },

  assumptions: ['labs.kit.assumptions.archBoxes', 'labs.kit.assumptions.archNoAir'],
};
