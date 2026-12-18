import { issue, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-09 «Пружины и закон Гука» (lab specification, ADR-0017): one spring or two–three springs in
 * series or in parallel on a stand, loaded with weights (or a force), stretched or compressed.
 * Hooke's law F = kΔl holds up to the elastic limit Δl_max; beyond it the spring yields
 * (a much flatter line, 10 % of k) and keeps a permanent set. A compressed spring stops when its
 * coils close (at 30 % of the free length). Exact: every case is a closed formula or a monotone
 * piecewise-linear inverse.
 */

export const SPRING_K_MAX = 10_000;
/** Slope of the yield branch relative to k. */
export const YIELD_SLOPE = 0.1;
/** Length of a fully compressed spring relative to its free length. */
export const COIL_SHARE = 0.3;
/** Share of the plastic stretch that stays after the load is removed. */
export const SET_SHARE = 0.9;

const springSchema = z.object({
  /** Stiffness, N/m. */
  k: z.number().min(1).max(SPRING_K_MAX).default(50),
  /** Free length, m. */
  L0: z.number().min(0.01).max(10).default(0.1),
  /** Elastic limit (largest stretch that still springs back), m. */
  dlMax: z.number().min(0.001).max(100).default(0.06),
});
export type Spring = z.infer<typeof springSchema>;

export const SPRING_CONNECTS = ['single', 'series', 'parallel'] as const;
export type SpringConnect = (typeof SPRING_CONNECTS)[number];
export const SPRING_LOADS = ['mass', 'force', 'dl'] as const;
export type SpringLoad = (typeof SPRING_LOADS)[number];

const stateSchema = z.object({
  springs: z
    .array(springSchema)
    .min(1)
    .max(3)
    .default([{ k: 50, L0: 0.1, dlMax: 0.06 }]),
  connect: z.enum(SPRING_CONNECTS).default('single'),
  /** What is given: the mass of the weights, the force, or the deformation of the system. */
  load: z.enum(SPRING_LOADS).default('mass'),
  m: z.number().min(0).max(1e4).default(0.2),
  F: z.number().min(0).max(1e6).default(2),
  /** Deformation of the whole system, m (load = 'dl', or k unknown). */
  dl: z.number().min(0).max(100).default(0.04),
  dir: z.enum(['stretch', 'compress']).default('stretch'),
  g: z.number().min(1).max(30).default(9.8),
  /** k of the (single) spring is the unknown: found from the load and Δl (or E and Δl). */
  kUnknown: z.boolean().default(false),
  /** Energy of the spring for «E and Δl → k», J. */
  E: z.number().min(0).max(1e7).optional(),
  /** Initial deformation for the work of stretching from Δl₀ to Δl, m. */
  dl0: z.number().min(0).max(100).default(0),
  /** Elastic limit and coil closure are on (tasks switch them off). */
  limits: z.boolean().default(true),
});
export type SpringsState = z.infer<typeof stateSchema>;

/** Springs that take part (one for «single»). */
export const activeSprings = (s: SpringsState) =>
  s.connect === 'single' ? s.springs.slice(0, 1) : s.springs;

/** Equivalent stiffness: k₁ for one spring, 1/k = Σ1/kᵢ in series, k = Σkᵢ in parallel. */
export function kEquivalent(connect: SpringConnect, ks: number[]): number {
  if (connect === 'single') return ks[0]!;
  if (connect === 'series') return 1 / ks.reduce((t, k) => t + 1 / k, 0);
  return ks.reduce((t, k) => t + k, 0);
}

/** Force of one spring at stretch x ≥ 0 (with the yield branch when limits are on). */
export function springForce(sp: Spring, x: number, limits: boolean): number {
  if (!limits || x <= sp.dlMax) return sp.k * x;
  return sp.k * sp.dlMax + YIELD_SLOPE * sp.k * (x - sp.dlMax);
}
/** Stretch of one spring under force F ≥ 0 (inverse of springForce). */
export function springStretch(sp: Spring, F: number, limits: boolean): number {
  const Fe = sp.k * sp.dlMax;
  if (!limits || F <= Fe) return F / sp.k;
  return sp.dlMax + (F - Fe) / (YIELD_SLOPE * sp.k);
}
/** Largest compression before the coils close, m. */
export const coilRoom = (sp: Spring) => sp.L0 * (1 - COIL_SHARE);
/** Permanent set after a stretch x, m (0 within the elastic limit). */
export const permanentSet = (sp: Spring, x: number) =>
  x > sp.dlMax ? SET_SHARE * (x - sp.dlMax) : 0;

export interface SpringsSystem {
  /** Deformation (magnitude) and force of each active spring. */
  dl: number[];
  F: number[];
  /** Deformation of the whole system, m, and the force on it, N. */
  total: number;
  force: number;
  /** Springs beyond the elastic limit (1-based) and those with closed coils. */
  broken: number[];
  closed: number[];
}

/** Total force needed for a total stretch X (monotone in X). */
function forceAt(springs: Spring[], connect: SpringConnect, X: number, limits: boolean) {
  if (connect === 'parallel') return springs.reduce((t, sp) => t + springForce(sp, X, limits), 0);
  // Series (and single): the same force in every spring; bisection on F.
  let lo = 0;
  let hi = Math.max(1, ...springs.map((sp) => sp.k * X * 2));
  const stretch = (F: number) => springs.reduce((t, sp) => t + springStretch(sp, F, limits), 0);
  while (stretch(hi) < X) hi *= 2;
  for (let i = 0; i < 200 && hi - lo > 1e-12 * hi; i++) {
    const mid = (lo + hi) / 2;
    if (stretch(mid) < X) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Stretch of the system under force F (stretching). */
function stretchUnder(springs: Spring[], connect: SpringConnect, F: number, limits: boolean) {
  if (connect !== 'parallel') {
    const dl = springs.map((sp) => springStretch(sp, F, limits));
    return { dl, F: springs.map(() => F) };
  }
  // Parallel: one stretch X with ΣFᵢ(X) = F.
  let lo = 0;
  let hi = Math.max(1e-6, F / springs.reduce((t, sp) => t + sp.k, 0)) * 2;
  while (forceAt(springs, 'parallel', hi, limits) < F) hi *= 2;
  for (let i = 0; i < 200 && hi - lo > 1e-14 * Math.max(1, hi); i++) {
    const mid = (lo + hi) / 2;
    if (forceAt(springs, 'parallel', mid, limits) < F) lo = mid;
    else hi = mid;
  }
  const X = (lo + hi) / 2;
  return { dl: springs.map(() => X), F: springs.map((sp) => springForce(sp, X, limits)) };
}

/** The system under force F; compression stops at closed coils. */
export function systemUnder(
  springs: Spring[],
  connect: SpringConnect,
  F: number,
  compress: boolean,
  limits: boolean,
): SpringsSystem {
  const closed: number[] = [];
  let dl: number[];
  let Fs: number[];
  if (!compress) {
    ({ dl, F: Fs } = stretchUnder(springs, connect, F, limits));
  } else if (connect !== 'parallel') {
    dl = springs.map((sp, i) => {
      const x = F / sp.k;
      if (limits && x > coilRoom(sp)) {
        closed.push(i + 1);
        return coilRoom(sp);
      }
      return x;
    });
    Fs = springs.map(() => F);
  } else {
    const room = Math.min(...springs.map(coilRoom));
    let X = F / springs.reduce((t, sp) => t + sp.k, 0);
    if (limits && X > room) {
      X = room;
      springs.forEach((sp, i) => coilRoom(sp) <= room + 1e-12 && closed.push(i + 1));
    }
    dl = springs.map(() => X);
    Fs = springs.map((sp) => sp.k * X);
  }
  const total = connect === 'parallel' ? dl[0]! : dl.reduce((t, x) => t + x, 0);
  const broken =
    limits && !compress
      ? springs.flatMap((sp, i) => (dl[i]! > sp.dlMax * (1 + 1e-9) ? [i + 1] : []))
      : [];
  return { dl, F: Fs, total, force: F, broken, closed };
}

/** Force for a given total deformation of the system. */
export function forceFor(
  springs: Spring[],
  connect: SpringConnect,
  X: number,
  compress: boolean,
  limits: boolean,
): number {
  if (compress)
    return (
      kEquivalent(
        connect,
        springs.map((sp) => sp.k),
      ) * X
    );
  return forceAt(springs, connect, X, limits);
}

/** Elastic energy of the springs, J (the yield part is not stored). */
export const elasticEnergy = (springs: Spring[], dl: number[]) =>
  springs.reduce((t, sp, i) => {
    const x = dl[i]!;
    return t + (sp.k * x * x) / 2;
  }, 0);

function check(s: SpringsState): Issue[] {
  const out: Issue[] = [];
  if (s.connect !== 'single' && s.springs.length < 2)
    out.push(issue('impossible', 'springsNeedTwo'));
  if (s.kUnknown) {
    if (s.dl <= 0) out.push(issue('impossible', 'springsNoDl'));
    if (s.connect !== 'single') out.push(issue('impossible', 'springsKOne'));
  }
  return out;
}

const fmt = (x: number) => String(Number(x.toPrecision(4))).replace('.', '{,}');
const close = (a: number, b: number | undefined, rel = 0.01) =>
  b !== undefined && Number.isFinite(b) && Math.abs(a - b) <= rel * Math.max(Math.abs(b), 1e-12);

/** The state with the unknown stiffness filled in (k = F/Δl or 2E/Δl²). */
function resolved(s: SpringsState): { s: SpringsState; kFound?: number } {
  if (!s.kUnknown || s.dl <= 0) return { s };
  const F = s.load === 'mass' ? s.m * s.g : s.F;
  const k = s.E !== undefined ? (2 * s.E) / (s.dl * s.dl) : F / s.dl;
  if (!(k > 0) || k > SPRING_K_MAX) return { s };
  const springs = [{ ...s.springs[0]!, k }, ...s.springs.slice(1)];
  return { s: { ...s, springs, load: s.E !== undefined ? 'dl' : s.load }, kFound: k };
}

export const springs: KitLab<SpringsState> = {
  code: 'springs',
  specId: 'Ф-09',
  stateSchema,
  limits: {},
  /** Free mode: a 50 N/m spring with a 200 g weight. */
  defaultState: () => stateSchema.parse({}),

  /**
   * Task values: `k`, `k2`, `k3` (and `n` equal springs `k` each), `L0`, `m`, `F`, `dl`, `E`,
   * `dl0`, `g`; options `connect`, `load` (mass/force/dl), `dir`, `kUnknown`. Tasks switch the
   * elastic limit off: the law holds for any load the task gives.
   */
  fromPreset(p: Preset): SpringsState {
    const v = p.values;
    const o = p.options;
    const n = Math.max(1, Math.min(3, Math.round(v.n ?? 1)));
    const ks = [v.k ?? 100, v.k2, v.k3].filter((k): k is number => k !== undefined);
    const list = n > 1 ? Array.from({ length: n }, () => ks[0]!) : ks;
    const L0 = v.L0 ?? 0.1;
    const connect =
      typeof o.connect === 'string' && (SPRING_CONNECTS as readonly string[]).includes(o.connect)
        ? o.connect
        : list.length > 1
          ? 'series'
          : 'single';
    const load =
      typeof o.load === 'string'
        ? o.load
        : v.dl !== undefined && v.F === undefined && v.m === undefined
          ? 'dl'
          : v.m !== undefined
            ? 'mass'
            : 'force';
    const parsed = stateSchema.safeParse({
      springs: list.map((k) => ({ k, L0, dlMax: 100 })),
      connect,
      load,
      ...(v.m !== undefined ? { m: v.m } : {}),
      ...(v.F !== undefined ? { F: v.F } : {}),
      ...(v.dl !== undefined ? { dl: v.dl } : {}),
      ...(v.E !== undefined ? { E: v.E } : {}),
      ...(v.dl0 !== undefined ? { dl0: v.dl0 } : {}),
      ...(v.g !== undefined ? { g: v.g } : {}),
      ...(o.dir === 'compress' ? { dir: 'compress' } : {}),
      kUnknown: o.kUnknown === true || o.kUnknown === 'on',
      limits: false,
    });
    return parsed.success ? parsed.data : springs.defaultState();
  },

  solve(s0) {
    const issues = check(s0);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    if (issues.some((i) => i.kind === 'impossible')) return { values, issues, explain };
    const { s, kFound } = resolved(s0);
    if (s0.kUnknown && kFound === undefined) {
      issues.push(issue('impossible', 'springsKOut'));
      return { values, issues, explain };
    }
    const list = activeSprings(s);
    const ks = list.map((sp) => sp.k);
    const keq = kEquivalent(s.connect, ks);
    const compress = s.dir === 'compress';
    const limits = s.limits && !s0.kUnknown;

    let F: number;
    if (s.load === 'dl') F = forceFor(list, s.connect, s.dl, compress, limits);
    else F = s.load === 'mass' ? s.m * s.g : s.F;
    const sys = systemUnder(list, s.connect, F, compress, limits);

    values.F = F;
    values.m = F / s.g;
    values.k = keq;
    values.dl = sys.total;
    if (kFound !== undefined) values.k1 = kFound;
    sys.dl.forEach((x, i) => (values[`dl${i + 1}`] = x));
    sys.F.forEach((f, i) => (values[`F${i + 1}`] = f));
    const lengths = list.map((sp, i) => sp.L0 + (compress ? -1 : 1) * sys.dl[i]!);
    values.L = s.connect === 'parallel' ? lengths[0]! : lengths.reduce((t, x) => t + x, 0);
    const E = elasticEnergy(list, sys.dl);
    values.E = E;
    if (s.dl0 > 0) values.W = E - (keq * s.dl0 * s.dl0) / 2;

    for (const n of sys.broken)
      issues.push(
        issue('accident', 'springOverstretched', {
          n,
          max: Number((list[n - 1]!.dlMax * 100).toPrecision(3)),
        }),
      );
    for (const n of sys.closed) issues.push(issue('note', 'springCoilsClosed', { n }));
    if (s.connect === 'parallel' && new Set(list.map((sp) => sp.L0)).size > 1)
      issues.push(issue('note', 'springsParallelLength'));

    if (kFound !== undefined)
      explain.push(
        s0.E !== undefined
          ? `k = \\dfrac{2E}{\\Delta l^2} = ${fmt(kFound)}\\ \\text{Н/м}`
          : `k = \\dfrac{F}{\\Delta l} = ${fmt(kFound)}\\ \\text{Н/м}`,
      );
    if (s.connect === 'series')
      explain.push(
        `\\dfrac{1}{k} = ${ks.map((k) => `\\dfrac{1}{${fmt(k)}}`).join(' + ')}:\\ k = ${fmt(keq)}\\ \\text{Н/м}`,
      );
    if (s.connect === 'parallel')
      explain.push(`k = ${ks.map(fmt).join(' + ')} = ${fmt(keq)}\\ \\text{Н/м}`);
    if (s.load === 'mass') explain.push(`F = mg = ${fmt(F)}\\ \\text{Н}`);
    explain.push(
      s.load === 'dl'
        ? `F = k\\Delta l = ${fmt(F)}\\ \\text{Н}`
        : `\\Delta l = \\dfrac{F}{k} = ${fmt(sys.total)}\\ \\text{м}`,
    );
    explain.push(`E = \\dfrac{k\\Delta l^2}{2} = ${fmt(E)}\\ \\text{Дж}`);
    if (values.W !== undefined)
      explain.push(
        `A = \\dfrac{k\\Delta l^2}{2} - \\dfrac{k\\Delta l_0^2}{2} = ${fmt(values.W)}\\ \\text{Дж}`,
      );
    return { values, issues, explain };
  },

  asks: {
    F: { unit: 'N', symbol: 'F', digits: 3 },
    m: { unit: 'kg', symbol: 'm', digits: 3 },
    k: { unit: 'N/m', symbol: 'k', digits: 1 },
    k1: { unit: 'N/m', symbol: 'k', digits: 1 },
    dl: { unit: 'm', symbol: 'Δl', digits: 4 },
    dl1: { unit: 'm', symbol: 'Δl₁', digits: 4 },
    dl2: { unit: 'm', symbol: 'Δl₂', digits: 4 },
    F1: { unit: 'N', symbol: 'F₁', digits: 3 },
    F2: { unit: 'N', symbol: 'F₂', digits: 3 },
    L: { unit: 'm', symbol: 'l', digits: 4 },
    E: { unit: 'J', symbol: 'E', digits: 4 },
    W: { unit: 'J', symbol: 'A', digits: 4 },
  },

  mistake(s0, ask, answer) {
    const sol = springs.solve(s0);
    const v = sol.values;
    const truth = v[ask];
    if (truth === undefined || close(answer, truth)) return null;
    const { s } = resolved(s0);
    const list = activeSprings(s);
    const ks = list.map((sp) => sp.k);
    const F = v.F!;
    const X = v.dl!;
    const k = v.k!;
    if ((ask === 'dl' || ask === 'dl1' || ask === 'dl2') && close(answer, F * k))
      return 'hookeMultiply';
    if ((ask === 'dl' || ask === 'dl1') && close(answer, k / F)) return 'hookeUpsideDown';
    if ((ask === 'k' || ask === 'k1') && close(answer, X / F)) return 'hookeUpsideDown';
    if ((ask === 'k' || ask === 'k1') && close(answer, X * F)) return 'hookeMultiply';
    if (ask === 'F' && close(answer, X / k)) return 'hookeUpsideDown';
    if (s.connect !== 'single') {
      const other = kEquivalent(s.connect === 'series' ? 'parallel' : 'series', ks);
      const scale =
        ask === 'k' ? other / k : ask === 'dl' ? k / other : ask === 'F' ? other / k : 0;
      if (scale > 0 && close(answer, truth * scale)) return 'springsSwapped';
    }
    if (s.load === 'mass' && ask !== 'm' && ask !== 'F' && close(answer, truth / s.g))
      return 'forgotG';
    if (ask === 'm' && close(answer, F)) return 'forgotG';
    if (ask === 'F' && s.load === 'mass' && close(answer, s.m)) return 'forgotG';
    if (ask === 'E' && close(answer, 2 * truth)) return 'energyHalf';
    if (ask === 'E' && close(answer, (k * X) / 2)) return 'energySquare';
    if (ask === 'L' && close(answer, X)) return 'lengthVsStretch';
    if (ask === 'dl' && close(answer, v.L!)) return 'lengthVsStretch';
    if (ask === 'W' && close(answer, (k * X * X) / 2)) return 'workFromZero';
    if (ask === 'W' && close(answer, (k * (X - s.dl0) ** 2) / 2)) return 'workDifference';
    return null;
  },

  assumptions: ['labs.kit.assumptions.springsIdeal'],
};
