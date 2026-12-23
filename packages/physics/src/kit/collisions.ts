import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * «Импульс и столкновения» (ADR-0017; wave 2, the number in the specification is to be set).
 *
 * Bodies on one straight line, velocities with a sign (to the right is «+»), SI units. Three scenes:
 * - collide: body 1 runs into body 2 or into a wall. Elastic (momentum and energy conserved),
 *   inelastic (they stick together) or partly elastic with a coefficient of restitution e:
 *   u₁ − u₂ = −e(v₁ − v₂). With a contact time the mean forces follow from Δp = FΔt;
 * - split: one body of mass m₁ + m₂ moving with v breaks into two — a shot and a recoil, a jump
 *   from a boat, a shell that bursts, a rocket that throws out its gas at once. Piece 1 flies off
 *   with u₁, piece 2 gets u₂ = ((m₁ + m₂)v − m₁u₁)/m₂;
 * - push: a force acts on a body for a time — constant or growing evenly from zero (the impulse is
 *   then half of Fₘₐₓt). From any two of F, Δt and the final velocity.
 * Friction and air resistance are neglected; collisions and bursts are instant.
 */
const LIM = 1e9;
const num = (def: number, min = -LIM, max = LIM) => z.number().min(min).max(max).default(def);
const opt = (min = -LIM) => z.number().min(min).max(LIM).optional();

export const COLLISION_SCENES = ['collide', 'split', 'push'] as const;
export type CollisionScene = (typeof COLLISION_SCENES)[number];
export const COLLISION_KINDS = ['elastic', 'inelastic', 'partial'] as const;
export type CollisionKind = (typeof COLLISION_KINDS)[number];

export const collisionsStateSchema = z.object({
  scene: z.enum(COLLISION_SCENES).default('collide'),
  collide: z
    .object({
      kind: z.enum(COLLISION_KINDS).default('inelastic'),
      /** Body 2 is a wall: it does not move whatever hits it. */
      wall: z.boolean().default(false),
      m1: num(2, 1e-9),
      v1: num(3),
      m2: num(1, 1e-9),
      v2: num(0),
      /** Coefficient of restitution of a partly elastic collision. */
      e: num(0.5, 0, 1),
      /** Contact time, s (for the mean force). */
      dt: opt(1e-9),
    })
    .prefault({}),
  split: z
    .object({
      m1: num(0.01, 1e-9),
      m2: num(4, 1e-9),
      /** Velocity of the whole body before the split. */
      v: num(0),
      /** Velocity of piece 1 after the split. */
      u1: num(600),
    })
    .prefault({}),
  push: z
    .object({
      /** The force grows evenly from zero to F (a ramp) instead of being constant. */
      ramp: z.boolean().default(false),
      m: num(2, 1e-9),
      v0: num(0),
      /** The force along the line (its largest value for a ramp), N; any two of F, t, v. */
      F: opt(),
      t: opt(1e-9),
      v: opt(),
    })
    .prefault({ F: 10, t: 2 }),
});
export type CollisionsState = z.infer<typeof collisionsStateSchema>;

const ask = (symbol: string, unit: AskSpec['unit'] = '1', digits = 3): AskSpec => ({
  unit,
  symbol,
  digits,
});
export const COLLISIONS_ASKS: Record<string, AskSpec> = {
  p1: ask('p₁'),
  p2: ask('p₂'),
  p: ask('p'),
  pAbs: ask('|p|'),
  u1: ask('u₁', 'm/s'),
  u2: ask('u₂', 'm/s'),
  speed1: ask('|u₁|', 'm/s'),
  speed2: ask('|u₂|', 'm/s'),
  u: ask('u', 'm/s'),
  speedU: ask('|u|', 'm/s'),
  dp1: ask('Δp₁'),
  dp1Abs: ask('|Δp₁|'),
  dp2: ask('Δp₂'),
  F1: ask('F', 'N'),
  F1Abs: ask('|F|', 'N'),
  Ek: ask('E_k', 'J'),
  EkAfter: ask("E_k'", 'J'),
  Q: ask('Q', 'J'),
  lossShare: ask('δ', '%'),
  energy: ask('ΔE', 'J'),
  dp: ask('Δp'),
  dpAbs: ask('|Δp|'),
  v: ask('v', 'm/s'),
  F: ask('F', 'N'),
  FAbs: ask('|F|', 'N'),
  t: ask('t', 's'),
};

export interface CollisionsSolved {
  values: Record<string, number>;
  issues: Issue[];
  explain: string[];
}

const fmt = (x: number) => Math.round(x * 1000) / 1000;
const f = (x: number) => String(fmt(x)).replace('.', '{,}').replace('-', '−');
/** A signed number in a formula: (−3). */
const fs = (x: number) => (x < 0 ? `(${f(x)})` : f(x));

function collideSolve(s: CollisionsState, out: CollisionsSolved) {
  const c = s.collide;
  const v = out.values;
  const ex = out.explain;
  const { m1, v1, m2 } = c;
  const v2 = c.wall ? 0 : c.v2;
  // Body 1 is on the left: they meet only if it is faster to the right.
  if (v1 <= v2) {
    out.issues.push(
      issue('impossible', c.wall ? 'collisions.noWall' : 'collisions.noMeet', {
        v1: fmt(v1),
        v2: fmt(v2),
      }),
    );
    return;
  }
  v.p1 = m1 * v1;
  v.Ek = (m1 * v1 * v1) / 2;
  ex.push(`p_1 = m_1v_1 = ${f(m1)}\\cdot${fs(v1)} = ${f(v.p1)}\\ \\text{кг·м/с}`);
  const e = c.kind === 'elastic' ? 1 : c.kind === 'inelastic' ? 0 : c.e;
  let u1: number;
  let u2: number;
  if (c.wall) {
    u1 = e === 0 ? 0 : -e * v1;
    u2 = 0;
    ex.push(
      c.kind === 'inelastic'
        ? `u_1 = 0\\ \\text{(тело остановилось у стены)}`
        : `u_1 = -e\\,v_1 = ${f(u1)}\\ \\text{м/с}`,
    );
  } else {
    v.p2 = m2 * v2;
    v.p = v.p1 + v.p2;
    v.pAbs = Math.abs(v.p);
    v.Ek += (m2 * v2 * v2) / 2;
    ex.push(
      `p = m_1v_1 + m_2v_2 = ${f(m1)}\\cdot${fs(v1)} + ${f(m2)}\\cdot${fs(v2)} = ${f(v.p)}\\ \\text{кг·м/с}`,
    );
    const M = m1 + m2;
    // Momentum: m₁u₁ + m₂u₂ = p; restitution: u₂ − u₁ = e(v₁ − v₂).
    u1 = (v.p - m2 * e * (v1 - v2)) / M;
    u2 = (v.p + m1 * e * (v1 - v2)) / M;
    if (c.kind === 'inelastic') {
      v.u = u1;
      v.speedU = Math.abs(u1);
      ex.push(
        `u = \\dfrac{m_1v_1 + m_2v_2}{m_1 + m_2} = \\dfrac{${f(v.p)}}{${f(M)}} = ${f(u1)}\\ \\text{м/с}`,
      );
    } else if (c.kind === 'elastic') {
      ex.push(
        `u_1 = \\dfrac{(m_1 - m_2)v_1 + 2m_2v_2}{m_1 + m_2} = ${f(u1)}\\ \\text{м/с},\\quad u_2 = \\dfrac{(m_2 - m_1)v_2 + 2m_1v_1}{m_1 + m_2} = ${f(u2)}\\ \\text{м/с}`,
      );
    } else {
      ex.push(
        `m_1u_1 + m_2u_2 = ${f(v.p)},\\quad u_2 - u_1 = e(v_1 - v_2) = ${f(e * (v1 - v2))}`,
        `u_1 = ${f(u1)}\\ \\text{м/с},\\quad u_2 = ${f(u2)}\\ \\text{м/с}`,
      );
    }
    v.u2 = u2;
    v.speed2 = Math.abs(u2);
    v.dp2 = m2 * (u2 - v2);
  }
  v.u1 = u1;
  v.speed1 = Math.abs(u1);
  v.dp1 = m1 * (u1 - v1);
  v.dp1Abs = Math.abs(v.dp1);
  ex.push(
    `\\Delta p_1 = m_1(u_1 - v_1) = ${f(m1)}\\cdot(${f(u1)} - ${fs(v1)}) = ${f(v.dp1)}\\ \\text{кг·м/с}`,
  );
  v.EkAfter = (m1 * u1 * u1) / 2 + (c.wall ? 0 : (m2 * u2 * u2) / 2);
  v.Q = Math.max(0, v.Ek - v.EkAfter);
  v.lossShare = v.Ek > 0 ? (100 * v.Q) / v.Ek : 0;
  ex.push(
    `Q = E_k - E_k' = ${f(v.Ek)} - ${f(v.EkAfter)} = ${f(v.Q)}\\ \\text{Дж}\\ (${f(v.lossShare)}\\ \\%)`,
  );
  if (c.dt !== undefined) {
    v.F1 = v.dp1 / c.dt;
    v.F1Abs = Math.abs(v.F1);
    ex.push(
      `F = \\dfrac{\\Delta p_1}{\\Delta t} = \\dfrac{${f(v.dp1)}}{${f(c.dt)}} = ${f(v.F1)}\\ \\text{Н}`,
    );
  }
}

function splitSolve(s: CollisionsState, out: CollisionsSolved) {
  const { m1, m2, v: v0, u1 } = s.split;
  const v = out.values;
  const ex = out.explain;
  const M = m1 + m2;
  v.p = M * v0;
  v.pAbs = Math.abs(v.p);
  v.u1 = u1;
  v.speed1 = Math.abs(u1);
  v.p1 = m1 * u1;
  const u2 = (v.p - v.p1) / m2;
  v.u2 = u2;
  v.speed2 = Math.abs(u2);
  v.p2 = m2 * u2;
  v.dp1 = m1 * (u1 - v0);
  v.dp1Abs = Math.abs(v.dp1);
  v.dp2 = m2 * (u2 - v0);
  v.Ek = (M * v0 * v0) / 2;
  v.EkAfter = (m1 * u1 * u1) / 2 + (m2 * u2 * u2) / 2;
  v.energy = v.EkAfter - v.Ek;
  ex.push(
    `(m_1 + m_2)v = m_1u_1 + m_2u_2:\\quad ${f(M)}\\cdot${fs(v0)} = ${f(m1)}\\cdot${fs(u1)} + ${f(m2)}\\,u_2`,
    `u_2 = \\dfrac{(m_1 + m_2)v - m_1u_1}{m_2} = \\dfrac{${f(v.p)} - ${fs(v.p1)}}{${f(m2)}} = ${f(u2)}\\ \\text{м/с}`,
    `\\Delta E = E_k' - E_k = ${f(v.EkAfter)} - ${f(v.Ek)} = ${f(v.energy)}\\ \\text{Дж}`,
  );
  if (Math.abs(u2) > 1e-9 && Math.sign(u2) !== Math.sign(u1) && Math.abs(v0) < 1e-12)
    out.issues.push(issue('note', 'collisions.recoil'));
}

function pushSolve(s: CollisionsState, out: CollisionsSolved) {
  const P = s.push;
  const v = out.values;
  const ex = out.explain;
  const k = P.ramp ? 0.5 : 1;
  const known = [P.F, P.t, P.v].filter((x) => x !== undefined).length;
  if (known < 2) {
    out.issues.push(issue('impossible', 'collisions.needTwo'));
    return;
  }
  let F = P.F;
  let t = P.t;
  let vEnd = P.v;
  if (F !== undefined && t !== undefined) {
    vEnd = P.v0 + (k * F * t) / P.m;
    if (P.v !== undefined && Math.abs(P.v - vEnd) > 1e-6 * Math.max(1, Math.abs(vEnd)))
      out.issues.push(issue('impossible', 'collisions.conflict'));
  } else if (vEnd !== undefined && t !== undefined) {
    F = (P.m * (vEnd - P.v0)) / (k * t);
  } else if (vEnd !== undefined && F !== undefined) {
    if (Math.abs(F) < 1e-12 || Math.sign(F) !== Math.sign(vEnd - P.v0)) {
      out.issues.push(issue('impossible', 'collisions.wrongWay'));
      return;
    }
    t = (P.m * (vEnd - P.v0)) / (k * F);
  }
  v.v = vEnd!;
  v.F = F!;
  v.FAbs = Math.abs(F!);
  v.t = t!;
  v.dp = P.m * (vEnd! - P.v0);
  v.dpAbs = Math.abs(v.dp);
  v.p1 = P.m * P.v0;
  v.p2 = P.m * vEnd!;
  v.Ek = (P.m * P.v0 * P.v0) / 2;
  v.EkAfter = (P.m * vEnd! * vEnd!) / 2;
  ex.push(
    P.ramp
      ? `\\Delta p = \\tfrac12 F_{max}\\,t = \\tfrac12\\cdot${fs(F!)}\\cdot${f(t!)} = ${f(v.dp)}\\ \\text{кг·м/с}`
      : `\\Delta p = F\\,t = ${fs(F!)}\\cdot${f(t!)} = ${f(v.dp)}\\ \\text{кг·м/с}`,
    `v = v_0 + \\dfrac{\\Delta p}{m} = ${f(P.v0)} + \\dfrac{${f(v.dp)}}{${f(P.m)}} = ${f(vEnd!)}\\ \\text{м/с}`,
  );
  if (Math.abs(P.v0) > 1e-12 && Math.sign(vEnd!) === -Math.sign(P.v0))
    out.issues.push(issue('note', 'collisions.turnedBack'));
}

export function solveCollisions(state: CollisionsState): CollisionsSolved {
  const out: CollisionsSolved = { values: {}, issues: [], explain: [] };
  if (state.scene === 'collide') collideSolve(state, out);
  else if (state.scene === 'split') splitSolve(state, out);
  else pushSolve(state, out);
  return out;
}

const near = (a: number, b: number | undefined) =>
  b !== undefined && Number.isFinite(b) && Math.abs(a - b) <= 0.005 * Math.max(Math.abs(b), 1e-6);

const pick = (values: Record<string, number>, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => values[k] !== undefined).map((k) => [k, values[k]]));

export const collisions: KitLab<CollisionsState> = {
  code: 'collisions',
  // The number in the lab specification is not known yet (ROADMAP, wave 2).
  specId: '',
  stateSchema: collisionsStateSchema,
  limits: {},
  defaultState: () => collisionsStateSchema.parse({}),
  fromPreset({ values, options }) {
    const scene = COLLISION_SCENES.find((s) => s === options.scene) ?? 'collide';
    const raw: Record<string, unknown> = { scene };
    if (scene === 'collide')
      raw.collide = {
        kind: COLLISION_KINDS.find((k) => k === options.kind) ?? 'inelastic',
        wall: options.wall === true,
        ...pick(values, ['m1', 'v1', 'm2', 'v2', 'e', 'dt']),
      };
    else if (scene === 'split') raw.split = pick(values, ['m1', 'm2', 'v', 'u1']);
    else raw.push = { ramp: options.ramp === true, ...pick(values, ['m', 'v0', 'F', 't', 'v']) };
    const parsed = collisionsStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : collisions.defaultState();
  },
  solve(state) {
    const s = solveCollisions(state);
    return { values: s.values, issues: s.issues, explain: s.explain };
  },
  asks: COLLISIONS_ASKS,
  mistake(state, ask, answer) {
    const s = solveCollisions(state);
    if (isBlocked(s.issues)) return null;
    const v = s.values;
    const right = v[ask];
    if (right === undefined || near(answer, right)) return null;
    if (Math.abs(right) > 1e-9 && near(answer, -right)) return 'collSign';
    if (Math.abs(right) > 1e-9 && (near(answer, right * 1000) || near(answer, right / 1000)))
      return 'collGrams';
    if (state.scene === 'collide') {
      const c = state.collide;
      const v2 = c.wall ? 0 : c.v2;
      const sumAbs = c.m1 * Math.abs(c.v1) + c.m2 * Math.abs(v2);
      if ((ask === 'p' || ask === 'pAbs') && Math.abs(v2) > 1e-9 && near(answer, sumAbs))
        return 'collVectorSum';
      if (['u', 'speedU', 'u1', 'speed1'].includes(ask) && c.kind === 'inelastic') {
        if (near(answer, c.v1) || near(answer, v.p! / c.m1)) return 'collForgotMass';
        if (Math.abs(v2) > 1e-9 && near(Math.abs(answer), sumAbs / (c.m1 + c.m2)))
          return 'collVectorSum';
      }
      if (c.kind === 'elastic' && !c.wall) {
        if ((ask === 'u2' || ask === 'speed2') && near(Math.abs(answer), Math.abs(v.u1!)))
          return 'collSwapped';
        if ((ask === 'u1' || ask === 'speed1') && near(Math.abs(answer), Math.abs(v.u2!)))
          return 'collSwapped';
        const stuck = v.p! / (c.m1 + c.m2);
        if (
          ['u1', 'u2', 'speed1', 'speed2'].includes(ask) &&
          near(Math.abs(answer), Math.abs(stuck))
        )
          return 'collElasticAsInelastic';
      }
      if (
        (ask === 'dp1' || ask === 'dp1Abs' || ask === 'F1' || ask === 'F1Abs') &&
        c.kind !== 'inelastic'
      ) {
        const half = ask.startsWith('F') && c.dt ? (c.m1 * c.v1) / c.dt : c.m1 * c.v1;
        if (near(Math.abs(answer), Math.abs(half))) return 'collBounce';
      }
      if (ask === 'lossShare' && !c.wall && near(answer, (100 * c.m1) / (c.m1 + c.m2)))
        return 'collLossShare';
      if (ask === 'Q' && near(answer, 0)) return 'collEnergyKept';
      if (['p', 'pAbs', 'p1'].includes(ask) && near(Math.abs(answer), v.Ek!))
        return 'collEnergyAsMomentum';
    }
    if (state.scene === 'split') {
      const p = state.split;
      if (
        (ask === 'u2' || ask === 'speed2') &&
        near(Math.abs(answer), Math.abs((p.m1 * p.u1) / (p.m1 + p.m2)))
      )
        return 'collWholeMass';
      if ((ask === 'u2' || ask === 'speed2') && Math.abs(p.v) > 1e-9) {
        if (near(Math.abs(answer), Math.abs((p.m1 * p.u1) / p.m2))) return 'collForgotMotion';
        if (near(Math.abs(answer), Math.abs((p.m2 * p.v - p.m1 * p.u1) / p.m2)))
          return 'collWholeMass';
      }
    }
    if (state.scene === 'push') {
      const P = state.push;
      if (P.ramp && P.F !== undefined && P.t !== undefined) {
        if (ask === 'dp' || ask === 'dpAbs') {
          if (near(Math.abs(answer), Math.abs(P.F * P.t))) return 'collRampHalf';
        }
        if (ask === 'v' && near(answer, P.v0 + (P.F * P.t) / P.m)) return 'collRampHalf';
      }
      if (ask === 'v' && P.F !== undefined && P.t !== undefined && near(answer, (P.F * P.t) / P.m))
        return 'collForgotV0';
      if (
        ask === 'v' &&
        P.F !== undefined &&
        P.t !== undefined &&
        near(answer, P.v0 - (P.F * P.t) / P.m)
      )
        return 'collSign';
    }
    return null;
  },
  assumptions: ['labs.kit.assumptions.collisionsModel'],
};
