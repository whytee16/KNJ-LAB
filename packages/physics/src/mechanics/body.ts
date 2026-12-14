import { cosD, sinD, type ForceVec } from './types.ts';

export interface SupportedBodySpec {
  m: number;
  g: number;
  /** Acceleration of the support (elevator floor) upwards, m/s². */
  a: number;
}

export interface SupportedBodyResult {
  /** Gravity mg (the same in any elevator). */
  Fg: number;
  /** Normal force from the scales = weight shown by the scales: P = m(g + a), never negative. */
  N: number;
  P: number;
  /** P / (mg): overload factor; 0 — weightlessness. */
  overload: number;
  /** The support falls faster than free fall: the body would leave the floor. */
  detached: boolean;
  forces: ForceVec[];
}

/**
 * A body standing on scales on the floor of an elevator that accelerates with a (up is positive).
 * Newton's second law: N − mg = ma ⇒ N = m(g + a); the scales show the weight P = N.
 */
export function solveSupportedBody(s: SupportedBodySpec): SupportedBodyResult {
  const Fg = s.m * s.g;
  const raw = s.m * (s.g + s.a);
  const N = Math.max(0, raw);
  return {
    Fg,
    N,
    P: N,
    overload: Fg ? N / Fg : 0,
    detached: raw < -1e-9,
    forces: [
      { body: 'person', kind: 'gravity', x: 0, y: -Fg },
      ...(N > 1e-12 ? [{ body: 'person', kind: 'normal' as const, x: 0, y: N }] : []),
    ],
  };
}

/** Motion of the elevator from rest with constant acceleration a: height and speed at time τ. */
export function elevatorAt(a: number, tau: number, duration: number, v0 = 0) {
  const t = Math.min(Math.max(tau, 0), duration);
  return { y: v0 * t + (a * t * t) / 2, v: v0 + a * t };
}

export interface PulledBodySpec {
  m: number;
  g: number;
  /** Pull (or push) force, N, at the angle beta to the horizon: > 0 — up, < 0 — pressing down. */
  F: number;
  beta: number;
  /** A horizontal force against the pull, N (a second hand, a counter rope). */
  F2?: number;
  /** Static and kinetic friction coefficients (equal in the school model). */
  muS: number;
  muK: number;
  /** Initial speed along the pull, m/s (≥ 0): the body slides already. */
  v0?: number;
}

export interface PulledBodyResult {
  /** Normal force N = mg − F·sinβ (0 when the body leaves the table). */
  N: number;
  /** Horizontal drive: F·cosβ − F2. */
  drive: number;
  /** Greatest static friction μ_s·N and the sliding friction μ_k·N. */
  fStaticMax: number;
  fKinetic: number;
  /** The pull lifts the body off the table: F·sinβ > mg. */
  detached: boolean;
  /** Phase 1 (only with v0 > 0): sliding with the kinetic friction, acceleration a1, until tStop. */
  a1: number;
  tStop: number | null;
  /** Phase 2 (from rest): moves or stays; acceleration and friction then. */
  moves: boolean;
  a: number;
  /** Friction (magnitude) in phase 2: static (= |drive|) at rest, kinetic when sliding. */
  friction: number;
  forces: ForceVec[];
}

/**
 * A body on a horizontal table pulled by a force at an angle (the «body» solver, ADR-0010).
 * N = mg − F·sinβ. At rest the static friction balances the drive while |drive| ≤ μ_s·N — it is
 * not μN; otherwise the body slides with a = (drive ∓ μ_k·N)/m. A body that already slides first
 * moves with the kinetic friction against its velocity until it stops.
 */
export function solvePulledBody(s: PulledBodySpec): PulledBodyResult {
  const Fy = s.F * sinD(s.beta);
  const Fx = s.F * cosD(s.beta);
  const raw = s.m * s.g - Fy;
  const detached = raw < -1e-9;
  const N = Math.max(0, raw);
  const drive = Fx - (s.F2 ?? 0);
  const fStaticMax = s.muS * N;
  const fKinetic = s.muK * N;
  const v0 = Math.max(0, s.v0 ?? 0);
  let a1 = 0;
  let tStop: number | null = null;
  if (v0 > 0) {
    a1 = (drive - fKinetic) / s.m;
    if (a1 < 0) tStop = v0 / -a1;
  }
  const atRest = v0 === 0 || tStop !== null;
  const moves = !atRest || Math.abs(drive) > fStaticMax + 1e-12;
  const a = !atRest ? a1 : moves ? (drive - Math.sign(drive) * fKinetic) / s.m : 0;
  const friction = !atRest || moves ? fKinetic : Math.abs(drive);
  // Forces at the end state (phase 2), scene coordinates: x along the pull, y up.
  const dir = !atRest ? -1 : moves ? -Math.sign(drive) : drive === 0 ? 0 : -Math.sign(drive);
  const forces: ForceVec[] = [
    { body: 'block', kind: 'gravity', x: 0, y: -s.m * s.g },
    ...(N > 1e-12 ? [{ body: 'block', kind: 'normal' as const, x: 0, y: N }] : []),
    ...(s.F ? [{ body: 'block', kind: 'applied' as const, x: Fx, y: Fy }] : []),
    ...(s.F2 ? [{ body: 'block', kind: 'applied' as const, x: -s.F2, y: 0, index: 2 }] : []),
    ...(friction > 1e-12
      ? [{ body: 'block', kind: 'friction' as const, x: dir * friction, y: 0 }]
      : []),
  ];
  return { N, drive, fStaticMax, fKinetic, detached, a1, tStop, moves, a, friction, forces };
}

export interface SlopeBodySpec {
  m: number;
  g: number;
  /** Slope angle to the horizon, degrees (0…90). */
  alpha: number;
  /**
   * Applied force, N, and its angle above the slope line pointing up the slope, degrees: 0 — along
   * the slope upwards, −α — a horizontal push into the hill, 180 — along the slope downwards.
   */
  F: number;
  phi: number;
  muS: number;
  muK: number;
  /** Initial velocity along the slope, m/s: > 0 — up, < 0 — down. */
  v0?: number;
}

export interface SlopeBodyResult {
  /** N = mg·cosα − F·sinφ (0 when the force lifts the body off the slope). */
  N: number;
  /** Drive along the slope (up positive): F·cosφ − mg·sinα. */
  drive: number;
  fStaticMax: number;
  fKinetic: number;
  detached: boolean;
  /** Phase 1 (only with v0 ≠ 0): sliding against the velocity, signed acceleration a1, until tStop. */
  a1: number;
  tStop: number | null;
  /** Phase 2 (from rest): moves or stays; signed acceleration (up positive), friction magnitude. */
  moves: boolean;
  a: number;
  friction: number;
  forces: ForceVec[];
}

/**
 * A body on an inclined plane (the «body» solver, ADR-0010), axis along the slope, up positive.
 * At rest the static friction balances the drive while |drive| ≤ μ_s·N — a body on a slope with
 * tgα ≤ μ stays. A body pushed up first slows down with a = −(g·sinα + μg·cosα) (friction and
 * gravity together), stops, and then either stays or slides down with the smaller g(sinα − μcosα).
 */
export function solveSlopeBody(s: SlopeBodySpec): SlopeBodyResult {
  const raw = s.m * s.g * cosD(s.alpha) - s.F * sinD(s.phi);
  const detached = raw < -1e-9;
  const N = Math.max(0, raw);
  const drive = s.F * cosD(s.phi) - s.m * s.g * sinD(s.alpha);
  const fStaticMax = s.muS * N;
  const fKinetic = s.muK * N;
  const v0 = s.v0 ?? 0;
  let a1 = 0;
  let tStop: number | null = null;
  if (v0 !== 0) {
    a1 = (drive - Math.sign(v0) * fKinetic) / s.m;
    if (Math.sign(a1) === -Math.sign(v0) && a1 !== 0) tStop = Math.abs(v0 / a1);
  }
  const atRest = v0 === 0 || tStop !== null;
  const moves = !atRest || Math.abs(drive) > fStaticMax + 1e-12;
  const a = !atRest ? a1 : moves ? (drive - Math.sign(drive) * fKinetic) / s.m : 0;
  const friction = !atRest || moves ? fKinetic : Math.abs(drive);
  // Scene coordinates: the slope rises to the right; u — up the slope, n — the outward normal.
  const u = { x: cosD(s.alpha), y: sinD(s.alpha) };
  const n = { x: -sinD(s.alpha), y: cosD(s.alpha) };
  const along = (k: number) => ({ x: k * u.x, y: k * u.y });
  const dir = !atRest ? -Math.sign(v0) : -Math.sign(drive);
  const Fu = s.F * cosD(s.phi);
  const Fn = s.F * sinD(s.phi);
  const forces: ForceVec[] = [
    { body: 'block', kind: 'gravity', x: 0, y: -s.m * s.g },
    ...(N > 1e-12 ? [{ body: 'block', kind: 'normal' as const, x: N * n.x, y: N * n.y }] : []),
    ...(s.F
      ? [
          {
            body: 'block',
            kind: 'applied' as const,
            x: Fu * u.x + Fn * n.x,
            y: Fu * u.y + Fn * n.y,
          },
        ]
      : []),
    ...(friction > 1e-12 && dir !== 0
      ? [{ body: 'block', kind: 'friction' as const, ...along(dir * friction) }]
      : []),
  ];
  return { N, drive, fStaticMax, fKinetic, detached, a1, tStop, moves, a, friction, forces };
}
