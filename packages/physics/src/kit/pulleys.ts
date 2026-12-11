import { G_DEFAULT, issue, solveLinear, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-08 «Блоки и нити, машина Атвуда» (lab specification, wave 0).
 *
 * Every moving thing has one coordinate q along its line of motion (a hanging load — down, a block
 * on a surface — towards its pulley, a hand — away from the rope). A rope's length is a linear
 * function of the coordinates, L = Σ cᵢ qᵢ + const (c = 2 for a load on a movable pulley), so
 * Σ cᵢ aᵢ = 0, and the rope pulls body i with the generalised force −T·cᵢ. Unknown accelerations,
 * tensions and static friction forces come from one linear system (Gauss). A rope cannot push: a
 * negative tension makes it slack and the system is solved again; static friction is checked
 * first. Between events the accelerations are constant, so the motion is exact.
 */

export const PULLEY_SCHEMES = [
  'fixed',
  'movable',
  'polyspast',
  'atwood',
  'table',
  'incline',
  'movableAtwood',
] as const;
export type PulleyScheme = (typeof PULLEY_SCHEMES)[number];

/** Schemes where a hand holds the free end of the rope. */
export const HAND_SCHEMES: readonly PulleyScheme[] = ['fixed', 'movable', 'polyspast'];
/** Schemes with one fixed pulley that may have a mass (a disk, I = MR²/2). */
export const MASSIVE_PULLEY_SCHEMES: readonly PulleyScheme[] = [
  'fixed',
  'atwood',
  'table',
  'incline',
];

export const MASS_MIN = 0.05;
export const MASS_MAX = 500;
export const STRENGTHS = [50, 100, 500] as const;
const T_MAX_SIM = 5;

const mass = z.number().min(MASS_MIN).max(MASS_MAX);
const stateSchema = z.object({
  scheme: z.enum(PULLEY_SCHEMES),
  m1: mass,
  m2: mass.default(1),
  /** Hand force, N; empty — the hand holds the rope still. */
  F: z.number().min(0).max(5000).optional(),
  /** Rope segments holding the load of a polyspast. */
  n: z.number().int().min(2).max(6).default(4),
  mu: z.number().min(0).max(1).default(0),
  angle: z.number().min(0).max(89).default(30),
  g: z.number().min(1).max(30).default(G_DEFAULT),
  /** Rope strength, N; empty — unbreakable (task mode). */
  strength: z.number().positive().max(1e5).optional(),
  /** Height of the first hanging load above the floor, m. */
  drop: z.number().min(0).max(10).default(1),
  /** Real model: mass of the fixed pulley (a uniform disk), kg. */
  pulleyMass: z.number().min(0).max(100).default(0),
  /** Task data: the height the load is lifted by (hand path) and the time for the path. */
  lift: z.number().positive().max(100).optional(),
  time: z.number().positive().max(T_MAX_SIM).optional(),
});
export type PulleysState = z.infer<typeof stateSchema>;

export interface PBody {
  id: string;
  kind: 'load' | 'block' | 'hand' | 'rim';
  /** Which mass of the state this body is (1 or 2); 0 for a hand or a pulley rim. */
  n: 0 | 1 | 2;
  m: number;
  /** Driving force along q (gravity component, the hand), N. */
  G: number;
  mu: number;
  /** Normal force (bodies on a surface), N. */
  N: number;
  /** Allowed travel from the start: [back, forward], m. */
  range: [number, number];
}

export interface PRope {
  id: string;
  c: Record<string, number>;
}

export interface PulleySystem {
  bodies: PBody[];
  ropes: PRope[];
}

/** Builds the bodies and ropes of a scheme. Rope r1 is the one the main readings refer to. */
export function buildSystem(s: PulleysState): PulleySystem {
  const g = s.g;
  const hanging = (id: string, n: 1 | 2, m: number, drop: number): PBody => ({
    id,
    kind: 'load',
    n,
    m,
    G: m * g,
    mu: 0,
    N: 0,
    range: [-1.2, drop],
  });
  const hand = (): PBody[] =>
    s.F === undefined
      ? []
      : [{ id: 'hand', kind: 'hand', n: 0, m: 0, G: s.F, mu: 0, N: 0, range: [-10, 10] }];
  const withHand = (c: number): Record<string, number> => (s.F === undefined ? {} : { hand: c });
  // A massive fixed pulley splits the rope: r1 to the rim, r2 from the rim (both share its turn).
  const over = (a: [string, number], b: [string, number]): { rim: PBody[]; ropes: PRope[] } => {
    if (s.pulleyMass <= 0 || !MASSIVE_PULLEY_SCHEMES.includes(s.scheme))
      return { rim: [], ropes: [{ id: 'r1', c: { [a[0]]: a[1], [b[0]]: b[1] } }] };
    return {
      rim: [
        {
          id: 'rim',
          kind: 'rim',
          n: 0,
          m: s.pulleyMass / 2,
          G: 0,
          mu: 0,
          N: 0,
          range: [-1e6, 1e6],
        },
      ],
      ropes: [
        { id: 'r1', c: { [a[0]]: a[1], rim: -1 } },
        { id: 'r2', c: { rim: 1, [b[0]]: b[1] } },
      ],
    };
  };
  switch (s.scheme) {
    case 'fixed': {
      const load = hanging('L1', 1, s.m1, s.drop);
      if (s.F === undefined) return { bodies: [load], ropes: [{ id: 'r1', c: { L1: 1 } }] };
      const o = over(['L1', 1], ['hand', 1]);
      return { bodies: [load, ...o.rim, ...hand()], ropes: o.ropes };
    }
    case 'movable':
    case 'polyspast': {
      const k = s.scheme === 'movable' ? 2 : s.n;
      return {
        bodies: [hanging('L1', 1, s.m1, s.drop), ...hand()],
        ropes: [{ id: 'r1', c: { L1: k, ...withHand(1) } }],
      };
    }
    case 'atwood': {
      const o = over(['L1', 1], ['L2', 1]);
      return {
        bodies: [hanging('L1', 1, s.m1, s.drop), hanging('L2', 2, s.m2, s.drop), ...o.rim],
        ropes: o.ropes,
      };
    }
    case 'table':
    case 'incline': {
      const a = s.scheme === 'table' ? 0 : (s.angle * Math.PI) / 180;
      const block: PBody = {
        id: 'B1',
        kind: 'block',
        n: 1,
        m: s.m1,
        G: -s.m1 * g * Math.sin(a),
        mu: s.mu,
        N: s.m1 * g * Math.cos(a),
        range: [-0.6, 1.2],
      };
      const o = over(['B1', -1], ['L2', 1]);
      return { bodies: [block, hanging('L2', 2, s.m2, s.drop), ...o.rim], ropes: o.ropes };
    }
    case 'movableAtwood':
      return {
        bodies: [hanging('L1', 1, s.m1, s.drop), hanging('L2', 2, s.m2, s.drop)],
        ropes: [{ id: 'r1', c: { L1: 2, L2: 1 } }],
      };
  }
}

export interface PhaseSolution {
  a: Record<string, number>;
  T: Record<string, number>;
  /** Friction force along q on each body (static or sliding), N. */
  f: Record<string, number>;
  /** Bodies held by static friction. */
  stuck: string[];
  /** Ropes that went slack in this phase. */
  slack: string[];
}

const EPS = 1e-9;

/**
 * One phase: accelerations, tensions and friction forces for given velocities. `locked` bodies do
 * not move (on the floor); `cut` ropes are broken or slack. Returns null when the system has no
 * unique solution (statically indeterminate).
 */
export function solvePhase(
  sys: PulleySystem,
  v: Record<string, number>,
  locked: ReadonlySet<string>,
  cut: ReadonlySet<string>,
): PhaseSolution | null {
  const moving = sys.bodies.filter((b) => !locked.has(b.id));
  const slack = new Set<string>();
  const sliding = new Map<string, number>(); // body → direction of motion (±1)
  const stuck = new Set<string>();
  for (const b of moving)
    if (b.mu > 0) {
      const vb = v[b.id] ?? 0;
      if (Math.abs(vb) > EPS) sliding.set(b.id, Math.sign(vb));
      else stuck.add(b.id);
    }

  for (let iter = 0; iter < 30; iter++) {
    const ropes = sys.ropes.filter((r) => !cut.has(r.id) && !slack.has(r.id));
    // A massless thing (a hand, a light pulley) without a rope has nothing to move: it stays.
    const bodies = moving.filter((b) => b.m > 0 || ropes.some((r) => b.id in r.c));
    const st = bodies.filter((b) => stuck.has(b.id));
    const nA = bodies.length;
    const n = nA + ropes.length + st.length;
    const A: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const rhs = new Array<number>(n).fill(0);
    const ai = (id: string) => bodies.findIndex((b) => b.id === id);
    bodies.forEach((b, i) => {
      A[i]![i] = b.m;
      ropes.forEach((r, k) => (A[i]![nA + k] = r.c[b.id] ?? 0));
      const s = st.findIndex((x) => x.id === b.id);
      if (s >= 0) A[i]![nA + ropes.length + s] = -1;
      rhs[i] = b.G - (sliding.has(b.id) ? sliding.get(b.id)! * b.mu * b.N : 0);
    });
    ropes.forEach((r, k) => {
      for (const [id, c] of Object.entries(r.c)) {
        const i = ai(id);
        if (i >= 0) A[nA + k]![i] = c;
      }
    });
    st.forEach((b, s) => (A[nA + ropes.length + s]![ai(b.id)] = 1));
    const x = solveLinear(A, rhs, 1e-10);
    if (!x) return null;

    const a: Record<string, number> = {};
    const f: Record<string, number> = {};
    bodies.forEach((b, i) => {
      a[b.id] = Math.abs(x[i]!) < 1e-12 ? 0 : x[i]!;
      if (sliding.has(b.id)) f[b.id] = -sliding.get(b.id)! * b.mu * b.N;
    });
    for (const b of sys.bodies) if (!(b.id in a)) a[b.id] = 0;
    const T: Record<string, number> = {};
    ropes.forEach((r, k) => (T[r.id] = x[nA + k]!));
    st.forEach((b, s) => (f[b.id] = x[nA + ropes.length + s]!));

    // Static friction cannot exceed μN: the body slides in the direction it is pushed.
    const slip = st.find((b) => Math.abs(f[b.id]!) > b.mu * b.N + 1e-9);
    if (slip) {
      stuck.delete(slip.id);
      sliding.set(slip.id, -Math.sign(f[slip.id]!));
      continue;
    }
    // A rope cannot push.
    const loose = ropes.find((r) => T[r.id]! < -1e-9);
    if (loose) {
      slack.add(loose.id);
      continue;
    }
    for (const r of sys.ropes) if (!(r.id in T)) T[r.id] = 0;
    return { a, T, f, stuck: [...stuck], slack: [...slack] };
  }
  return null;
}

export interface Phase extends PhaseSolution {
  t0: number;
  t1: number;
  q: Record<string, number>;
  v: Record<string, number>;
}

export interface PulleyRun {
  sys: PulleySystem;
  phases: Phase[];
  duration: number;
  issues: Issue[];
  /** First phase (the readings of the task). */
  start: PhaseSolution | null;
  broken: string[];
}

const fmt = (x: number) => Math.round(x * 1000) / 1000;

/** The motion from rest until everything stops, an event ends it, or 5 s pass. */
export function runPulleys(s: PulleysState, strengthOn = true): PulleyRun {
  const sys = buildSystem(s);
  const issues: Issue[] = [];
  const q: Record<string, number> = {};
  const v: Record<string, number> = {};
  for (const b of sys.bodies) ((q[b.id] = 0), (v[b.id] = 0));
  const locked = new Set<string>();
  const cut = new Set<string>();
  const broken: string[] = [];
  const phases: Phase[] = [];
  let start: PhaseSolution | null = null;
  let t = 0;

  for (let step = 0; step < 40 && t < T_MAX_SIM - 1e-9; step++) {
    let sol = solvePhase(sys, v, locked, cut);
    if (!sol) {
      issues.push(issue('impossible', 'pulleyIndeterminate'));
      break;
    }
    // A rope stronger than its strength breaks at once; the rest moves on by physics.
    const over =
      strengthOn && s.strength !== undefined
        ? Object.entries(sol.T).find(([id, T]) => !cut.has(id) && T > s.strength! + 1e-9)
        : undefined;
    if (over) {
      issues.push(issue('accident', 'ropeBroke', { T: fmt(over[1]), max: s.strength! }, over[0]));
      if (!start) start = sol;
      cut.add(over[0]);
      broken.push(over[0]);
      sol = solvePhase(sys, v, locked, cut);
      if (!sol) break;
    }
    if (!start) start = sol;
    for (const r of sol.slack)
      if (!issues.some((i) => i.key === 'ropeSlack' && i.at === r))
        issues.push(issue('note', 'ropeSlack', {}, r));

    // Everything at rest and no acceleration: the system stays as it is.
    const moving = sys.bodies.some(
      (b) => !locked.has(b.id) && (Math.abs(v[b.id]!) > EPS || Math.abs(sol.a[b.id] ?? 0) > EPS),
    );
    if (!moving) {
      if (t === 0 && sol.stuck.length) issues.push(issue('note', 'frictionHolds'));
      phases.push({ ...sol, t0: t, t1: t, q: { ...q }, v: { ...v } });
      break;
    }

    // Next event: a body reaches the end of its travel, a sliding body stops.
    let dt = T_MAX_SIM - t;
    let event: { kind: 'limit' | 'stop'; id: string } | null = null;
    for (const b of sys.bodies) {
      if (locked.has(b.id)) continue;
      const a = sol.a[b.id] ?? 0;
      const v0 = v[b.id]!;
      for (const lim of b.range) {
        const d = lim - q[b.id]!;
        const tt = firstRoot(a / 2, v0, -d);
        if (tt !== null && tt < dt - 1e-12) {
          dt = tt;
          event = { kind: 'limit', id: b.id };
        }
      }
      if (b.mu > 0 && Math.abs(v0) > EPS && a * v0 < 0) {
        const tt = -v0 / a;
        if (tt < dt - 1e-12) {
          dt = tt;
          event = { kind: 'stop', id: b.id };
        }
      }
    }
    phases.push({ ...sol, t0: t, t1: t + dt, q: { ...q }, v: { ...v } });
    for (const b of sys.bodies) {
      if (locked.has(b.id)) continue;
      const a = sol.a[b.id] ?? 0;
      q[b.id] = q[b.id]! + v[b.id]! * dt + (a * dt * dt) / 2;
      v[b.id] = v[b.id]! + a * dt;
    }
    t += dt;
    if (!event) break;
    if (event.kind === 'stop') {
      v[event.id] = 0;
      continue;
    }
    // A load on the floor, a block at the pulley: it stops.
    const b = sys.bodies.find((x) => x.id === event.id)!;
    if (b.kind === 'load' || b.kind === 'block')
      issues.push(
        issue(
          'note',
          b.kind === 'block' ? 'blockAtPulley' : q[b.id]! > 0 ? 'loadOnFloor' : 'loadAtPulley',
          { n: b.n },
          b.id,
        ),
      );
    locked.add(b.id);
    v[b.id] = 0;
    // Ropes through it: slack if the others run towards it, otherwise everything on it stops.
    for (const r of sys.ropes) {
      if (cut.has(r.id) || !(b.id in r.c)) continue;
      const dL = Object.entries(r.c).reduce((acc, [id, c]) => acc + c * (v[id] ?? 0), 0);
      if (dL < -EPS) cut.add(r.id);
      else for (const id of Object.keys(r.c)) v[id] = 0;
    }
    // A slack rope becoming taut again would jerk the system: the experiment ends there.
    if (sys.ropes.every((r) => cut.has(r.id))) {
      // Nothing connects the bodies any more: the rest falls or slides freely until it stops.
      continue;
    }
  }
  return { sys, phases, duration: t, issues, start, broken };
}

/** Smallest positive root of A t² + B t + C = 0 (C < 0 means the target is ahead). */
function firstRoot(A: number, B: number, C: number): number | null {
  if (Math.abs(A) < 1e-14) {
    if (Math.abs(B) < 1e-14) return null;
    const t = -C / B;
    return t > 1e-12 ? t : null;
  }
  const D = B * B - 4 * A * C;
  if (D < 0) return null;
  const r = Math.sqrt(D);
  const roots = [(-B - r) / (2 * A), (-B + r) / (2 * A)]
    .filter((x) => x > 1e-12)
    .sort((x, y) => x - y);
  return roots[0] ?? null;
}

/** Position and velocity of a body at time t. */
export function pulleyStateAt(
  run: PulleyRun,
  id: string,
  t: number,
): { q: number; v: number; a: number } {
  const ph =
    run.phases.find((p) => t >= p.t0 - 1e-12 && t <= p.t1 + 1e-12) ??
    run.phases[run.phases.length - 1];
  if (!ph) return { q: 0, v: 0, a: 0 };
  const dt = Math.max(0, Math.min(t, ph.t1) - ph.t0);
  const a = ph.a[id] ?? 0;
  const v0 = ph.v[id] ?? 0;
  return { q: (ph.q[id] ?? 0) + v0 * dt + (a * dt * dt) / 2, v: v0 + a * dt, a };
}

/** Tension of a rope at time t. */
export function pulleyTensionAt(run: PulleyRun, rope: string, t: number): number {
  const ph =
    run.phases.find((p) => t >= p.t0 - 1e-12 && t < p.t1) ?? run.phases[run.phases.length - 1];
  return ph?.T[rope] ?? 0;
}

/**
 * The hand force that holds the system at rest (all accelerations zero): a statics problem with
 * the unknown tensions and F. Only for hand schemes, without friction.
 */
export function equilibriumForce(s: PulleysState): number | null {
  if (!HAND_SCHEMES.includes(s.scheme)) return null;
  const sys = buildSystem({ ...s, F: 0, pulleyMass: 0 });
  const ropes = sys.ropes;
  const n = sys.bodies.length;
  if (n !== ropes.length + 1) return null;
  const A: number[][] = sys.bodies.map((b) => [
    ...ropes.map((r) => r.c[b.id] ?? 0),
    b.kind === 'hand' ? -1 : 0,
  ]);
  const rhs = sys.bodies.map((b) => (b.kind === 'hand' ? 0 : b.G));
  const x = solveLinear(A, rhs);
  return x ? x[x.length - 1]! : null;
}

/** Rope segments holding the main load (the gain in force). */
export function holdingSegments(s: PulleysState): number {
  return s.scheme === 'movable' ? 2 : s.scheme === 'polyspast' ? s.n : 1;
}

export const PULLEY_LIMITS = { pulleys: 6, loads: 6, ropes: 4 };

export const pulleys: KitLab<PulleysState> = {
  code: 'pulleys',
  specId: 'Ф-08',
  stateSchema,
  limits: PULLEY_LIMITS,
  defaultState: () => ({
    scheme: 'atwood',
    m1: 3,
    m2: 2,
    n: 4,
    mu: 0,
    angle: 30,
    g: G_DEFAULT,
    drop: 1,
    pulleyMass: 0,
  }),

  /**
   * Task values: m1, m2, F, n, mu, angle, g, strength, drop, pulleyMass, lift, time.
   * options.scheme — one of PULLEY_SCHEMES (default atwood).
   */
  fromPreset(p: Preset): PulleysState {
    const v = p.values;
    const scheme = (PULLEY_SCHEMES as readonly string[]).includes(String(p.options.scheme))
      ? (p.options.scheme as PulleyScheme)
      : 'atwood';
    const clampM = (x: number | undefined, d: number) =>
      x === undefined ? d : Math.min(MASS_MAX, Math.max(MASS_MIN, x));
    return {
      scheme,
      m1: clampM(v.m1, 1),
      m2: clampM(v.m2, 1),
      ...(v.F !== undefined ? { F: v.F } : {}),
      n: v.n !== undefined ? Math.min(6, Math.max(2, Math.round(v.n))) : 4,
      mu: v.mu ?? 0,
      angle: v.angle ?? 30,
      g: v.g ?? G_DEFAULT,
      drop: v.drop ?? 1,
      pulleyMass: v.pulleyMass ?? 0,
      ...(v.strength !== undefined ? { strength: v.strength } : {}),
      ...(v.lift !== undefined ? { lift: v.lift } : {}),
      ...(v.time !== undefined ? { time: Math.min(v.time, T_MAX_SIM) } : {}),
    };
  },

  solve(state) {
    const run = runPulleys(state);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    const st = run.start;
    const g = state.g;
    if (st) {
      const main = run.sys.bodies.find((b) => b.n === 1);
      const second = run.sys.bodies.find((b) => b.n === 2);
      if (main) values.a = Math.abs(st.a[main.id] ?? 0);
      if (second) values.a2 = Math.abs(st.a[second.id] ?? 0);
      values.T = st.T.r1 ?? 0;
      if (st.T.r2 !== undefined) values.T2 = st.T.r2;
      const fr = run.sys.bodies.find((b) => b.mu > 0);
      if (fr) values.friction = Math.abs(st.f[fr.id] ?? 0);
      if (state.time !== undefined && main)
        values.path = Math.abs(pulleyStateAt(run, main.id, state.time).q);
    }
    const Feq = equilibriumForce(state);
    if (Feq !== null) {
      values.Feq = Feq;
      values.gain = (state.m1 * g) / Feq;
      if (state.lift !== undefined) {
        values.handPath = state.lift * holdingSegments(state);
        values.work = Feq * values.handPath;
      }
    }

    const m1 = fmt(state.m1);
    const m2 = fmt(state.m2);
    switch (state.scheme) {
      case 'atwood':
        explain.push(
          state.pulleyMass > 0
            ? `a = \\dfrac{(m_1 - m_2) g}{m_1 + m_2 + M/2} = ${fmt(values.a ?? 0)}\\ \\text{м/с}^2`
            : `a = \\dfrac{(m_1 - m_2) g}{m_1 + m_2} = \\dfrac{(${m1} - ${m2}) \\cdot ${g}}{${m1} + ${m2}} = ${fmt(values.a ?? 0)}\\ \\text{м/с}^2`,
          `T = m_2 (g + a) = ${fmt(values.T ?? 0)}\\ \\text{Н}`,
        );
        break;
      case 'table':
      case 'incline':
        explain.push(
          state.scheme === 'table'
            ? `(m_1 + m_2) a = m_2 g - \\mu m_1 g`
            : `(m_1 + m_2) a = m_2 g - m_1 g \\sin\\alpha \\mp \\mu m_1 g \\cos\\alpha`,
          `a = ${fmt(values.a ?? 0)}\\ \\text{м/с}^2,\\quad T = ${fmt(values.T ?? 0)}\\ \\text{Н}`,
        );
        break;
      case 'movableAtwood':
        explain.push(
          `m_1 a_1 = m_1 g - 2T,\\quad m_2 a_2 = m_2 g - T,\\quad 2a_1 + a_2 = 0`,
          `a_1 = ${fmt(values.a ?? 0)},\\ a_2 = ${fmt(values.a2 ?? 0)}\\ \\text{м/с}^2,\\ T = ${fmt(values.T ?? 0)}\\ \\text{Н}`,
        );
        break;
      default: {
        const k = holdingSegments(state);
        if (values.Feq !== undefined)
          explain.push(
            `F = \\dfrac{m g}{${k}} = \\dfrac{${m1} \\cdot ${g}}{${k}} = ${fmt(values.Feq)}\\ \\text{Н}`,
          );
        if (values.handPath !== undefined)
          explain.push(
            `s_{\\text{руки}} = ${k} h = ${k} \\cdot ${fmt(state.lift!)} = ${fmt(values.handPath)}\\ \\text{м}`,
            `A = F s = ${fmt(values.Feq!)} \\cdot ${fmt(values.handPath)} = ${fmt(values.work!)} = m g h\\ \\text{Дж}`,
          );
        if (state.F !== undefined && values.a !== undefined)
          explain.push(`a = ${fmt(values.a)}\\ \\text{м/с}^2`);
      }
    }
    if (values.path !== undefined && state.time !== undefined)
      explain.push(
        `s = \\dfrac{a t^2}{2} = \\dfrac{${fmt(values.a ?? 0)} \\cdot ${fmt(state.time)}^2}{2} = ${fmt(values.path)}\\ \\text{м}`,
      );
    return { values, issues: run.issues, explain };
  },

  asks: {
    a: { unit: 'm/s2', symbol: 'a', digits: 2 },
    a2: { unit: 'm/s2', symbol: 'a₂', digits: 2 },
    T: { unit: 'N', symbol: 'T', digits: 2 },
    T2: { unit: 'N', symbol: 'T₂', digits: 2 },
    Feq: { unit: 'N', symbol: 'F', digits: 2 },
    gain: { unit: '1', symbol: 'k', digits: 2 },
    handPath: { unit: 'm', symbol: 's', digits: 2 },
    work: { unit: 'J', symbol: 'A', digits: 2 },
    path: { unit: 'm', symbol: 's', digits: 2 },
    friction: { unit: 'N', symbol: 'F_тр', digits: 2 },
  },

  mistake(state, ask, answer) {
    const sol = pulleys.solve(state);
    const truth = sol.values[ask];
    const close = (x: number) =>
      Number.isFinite(x) && Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9);
    if (truth === undefined || close(truth)) return null;
    const g = state.g;
    const { m1, m2 } = state;
    if (ask === 'a' || ask === 'a2') {
      if (state.scheme === 'atwood' && (close(((m1 - m2) * g) / m1) || close(((m1 - m2) * g) / m2)))
        return 'massOfOneBody';
      if (close(g)) return 'freeFall';
      if ((state.scheme === 'table' || state.scheme === 'incline') && state.mu > 0) {
        const noMu = pulleys.solve({ ...state, mu: 0 }).values.a;
        if (noMu !== undefined && close(noMu)) return 'frictionIgnored';
      }
    }
    if ((ask === 'T' || ask === 'T2') && (close(m1 * g) || close(m2 * g))) return 'tensionIsWeight';
    if (ask === 'Feq' && holdingSegments(state) > 1 && close(m1 * g)) return 'noForceGain';
    if (ask === 'handPath' && state.lift !== undefined && close(state.lift)) return 'noPathLoss';
    return null;
  },

  assumptions: [
    'labs.kit.assumptions.ropeIdeal',
    'labs.kit.assumptions.pulleyIdeal',
    'labs.kit.assumptions.materialPoint',
  ],
};
