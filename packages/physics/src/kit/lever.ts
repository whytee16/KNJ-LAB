import { issue, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-13 «Рычаги и моменты сил» (lab specification, ADR-0017): a straight lever on a movable support,
 * up to ten weights hung anywhere on it, its own mass (centre in the middle) and a dynamometer
 * pulling at any angle. Moments are taken about the support, counterclockwise positive; the arm of
 * a force is the distance from the support to its line of action, d·sin α. One unknown can be found
 * for equilibrium: the dynamometer force, the mass or the arm of the last weight, or the place of
 * the support. Exact: the moment equation is linear in each unknown.
 */

export const LEVER_WEIGHTS_MAX = 10;
export const LEVER_DIVISIONS = [0.01, 0.05, 0.1, 0.5] as const;
/** Angle the lever turns to when the moments do not balance (it rests on a stop), degrees. */
export const LEVER_STOP_DEG = 12;

const weightSchema = z.object({
  /** Position from the left end, m. */
  x: z.number().min(-100).max(100),
  /** Mass, kg. */
  m: z.number().min(0).max(1000),
});
export type LeverWeight = z.infer<typeof weightSchema>;

export const LEVER_FINDS = ['none', 'm', 'arm', 'pivot'] as const;
export type LeverFind = (typeof LEVER_FINDS)[number];

const stateSchema = z.object({
  /** Length of the lever, m. */
  L: z.number().min(0.2).max(10).default(1),
  /** One division of the scale, m. */
  division: z.number().min(0.001).max(1).default(0.05),
  /** Support, m from the left end. */
  pivot: z.number().min(-100).max(100).default(0.5),
  /** Mass of the lever itself, kg (0 — weightless). */
  beamMass: z.number().min(0).max(1000).default(0),
  g: z.number().min(1).max(30).default(9.8),
  weights: z
    .array(weightSchema)
    .max(LEVER_WEIGHTS_MAX)
    .default([
      { x: 0.3, m: 0.2 },
      { x: 0.9, m: 0.1 },
    ]),
  dyn: z
    .object({
      on: z.boolean().default(false),
      x: z.number().min(-100).max(100).default(0.8),
      /** Angle between the force and the lever, degrees (90 — perpendicular). */
      angle: z.number().min(1).max(179).default(90),
      pull: z.enum(['up', 'down']).default('up'),
      /** Reading, N; empty — the force that keeps the lever level is found. */
      F: z.number().min(0).max(1e6).optional(),
    })
    .default({ on: false, x: 0.8, angle: 90, pull: 'up' }),
  /** Unknown of the last weight or of the support (found for equilibrium). */
  find: z.enum(LEVER_FINDS).default('none'),
});
export type LeverState = z.infer<typeof stateSchema>;

const sinD = (a: number) => Math.sin((a * Math.PI) / 180);
const cosD = (a: number) => Math.cos((a * Math.PI) / 180);
const EPS = 1e-9;

/** Vertical component sign × sin α of the dynamometer force (up is positive). */
const dynLift = (s: LeverState) => (s.dyn.pull === 'up' ? 1 : -1) * sinD(s.dyn.angle);

/** Moment of a weight about the support (counterclockwise positive), N·m. */
export const weightMoment = (w: LeverWeight, pivot: number, g: number) => -w.m * g * (w.x - pivot);

/** Moments of everything except the unknown, N·m. */
function knownMoment(s: LeverState, skipLast: boolean, skipDyn: boolean): number {
  const ws = skipLast ? s.weights.slice(0, -1) : s.weights;
  let M = ws.reduce((t, w) => t + weightMoment(w, s.pivot, s.g), 0);
  M += -s.beamMass * s.g * (s.L / 2 - s.pivot);
  if (s.dyn.on && !skipDyn && s.dyn.F !== undefined)
    M += (s.dyn.x - s.pivot) * s.dyn.F * dynLift(s);
  return M;
}

export interface LeverSolved {
  state: LeverState;
  issues: Issue[];
}

/** Fills in the unknown (dynamometer force, last mass or arm, support) for equilibrium. */
export function leverSolve(s: LeverState): LeverSolved {
  const issues: Issue[] = [];
  const out = (x: number) => x < -EPS || x > s.L + EPS;
  const findF = s.dyn.on && s.dyn.F === undefined;
  if (findF && s.find !== 'none') issues.push(issue('impossible', 'leverTwoUnknowns'));
  if ((s.find === 'm' || s.find === 'arm') && s.weights.length === 0)
    issues.push(issue('impossible', 'leverNoTarget'));
  if (s.find !== 'pivot' && out(s.pivot)) issues.push(issue('impossible', 'leverPivotOut'));
  s.weights.forEach((w, i) => {
    if (out(w.x) && !(s.find === 'arm' && i === s.weights.length - 1))
      issues.push(issue('impossible', 'leverWeightOut', { n: i + 1 }));
  });
  if (s.dyn.on && out(s.dyn.x)) issues.push(issue('impossible', 'leverDynOut'));
  if (issues.length) return { state: s, issues };

  let st = s;
  if (s.find === 'pivot') {
    // Σ mᵢg(xᵢ − p) + Mg(L/2 − p) − F·lift·(x_F − p) = 0, linear in p.
    const lift = s.dyn.on && s.dyn.F !== undefined ? s.dyn.F * dynLift(s) : 0;
    const W = s.weights.reduce((t, w) => t + w.m * s.g, 0) + s.beamMass * s.g;
    const den = W - lift;
    if (Math.abs(den) < EPS) return { state: s, issues: [issue('impossible', 'leverNoPivot')] };
    const num =
      s.weights.reduce((t, w) => t + w.m * s.g * w.x, 0) +
      (s.beamMass * s.g * s.L) / 2 -
      lift * (s.dyn.on ? s.dyn.x : 0);
    const p = num / den;
    if (out(p)) return { state: s, issues: [issue('impossible', 'leverPivotOut')] };
    st = { ...s, pivot: p };
  } else if (s.find === 'm' || s.find === 'arm') {
    const t = s.weights[s.weights.length - 1]!;
    const M = knownMoment(s, true, false);
    if (s.find === 'm') {
      const d = t.x - s.pivot;
      if (Math.abs(d) < EPS)
        return { state: s, issues: [issue('impossible', 'leverTargetAtPivot')] };
      const m = M / (s.g * d);
      if (m < -EPS) return { state: s, issues: [issue('impossible', 'leverMassNegative')] };
      st = { ...s, weights: [...s.weights.slice(0, -1), { ...t, m: Math.max(0, m) }] };
    } else {
      if (t.m <= 0) return { state: s, issues: [issue('impossible', 'leverTargetAtPivot')] };
      const x = s.pivot + M / (t.m * s.g);
      if (out(x)) return { state: s, issues: [issue('impossible', 'leverArmOut')] };
      st = { ...s, weights: [...s.weights.slice(0, -1), { ...t, x }] };
    }
  }
  if (findF) {
    const lift = (st.dyn.x - st.pivot) * dynLift(st);
    if (Math.abs(lift) < EPS) return { state: s, issues: [issue('impossible', 'leverDynNoArm')] };
    const F = -knownMoment(st, false, true) / lift;
    if (F < -EPS) return { state: s, issues: [issue('impossible', 'leverDynPush')] };
    st = { ...st, dyn: { ...st.dyn, F: Math.max(0, F) } };
  }
  return { state: st, issues };
}

/** Net moment about the support, N·m (counterclockwise positive). */
export const netMoment = (s: LeverState) => knownMoment(s, false, false);

/** Tilt of the lever: 0 when balanced, ±LEVER_STOP_DEG on the stop (positive — left end down). */
export function leverTilt(s: LeverState): number {
  const M = netMoment(s);
  const scale =
    s.weights.reduce((t, w) => t + w.m * s.g * Math.abs(w.x - s.pivot), 0) +
    s.beamMass * s.g * Math.abs(s.L / 2 - s.pivot) +
    (s.dyn.on ? (s.dyn.F ?? 0) * Math.abs(s.dyn.x - s.pivot) : 0);
  if (Math.abs(M) <= 1e-9 * Math.max(scale, 1e-9)) return 0;
  return Math.sign(M) * LEVER_STOP_DEG;
}

const fmt = (x: number) => String(Number(x.toPrecision(4))).replace('.', '{,}');
const close = (a: number, b: number | undefined, rel = 0.01) =>
  b !== undefined && Number.isFinite(b) && Math.abs(a - b) <= rel * Math.max(Math.abs(b), 1e-12);

/** A scale division (5 or 1 cm first, as on a school lever) that puts every given arm on a mark (a lever of up to ~100 marks). */
function divisionFor(arms: number[], L: number): number {
  for (const d of [0.05, 0.01, 0.1, 0.5]) {
    if (L / d > 120 || L / d < 4) continue;
    if (arms.every((a) => Math.abs(a / d - Math.round(a / d)) < 1e-6)) return d;
  }
  return L <= 1.2 ? 0.01 : 0.05;
}

/** Weight `i` on side `side` (L/R) at arm `d` from the support. */
function place(pivot: number, side: string, d: number) {
  return side === 'L' ? pivot - d : pivot + d;
}

export const lever: KitLab<LeverState> = {
  code: 'lever',
  specId: 'Ф-13',
  stateSchema,
  limits: {},
  /** Free mode: 200 g on 20 cm balances 100 g on 40 cm. */
  defaultState: () => stateSchema.parse({}),

  /**
   * Task values: weights `m1…m4` (kg) or `p1…p4` (N) at arms `d1…d4` (m) from the support, or at
   * positions `x1…x4` from the left end; `L`, `pivot` (from the left end), `M` (mass of the lever),
   * `g`; the dynamometer `F` at arm `dF` (or position `xF`) and angle `angle`. Options: `sides`
   * («LR», «LRR»…, weight 1 on the left by default), `dyn` (on), `dynSide` (L/R), `pull` (up/down),
   * `find` (m/arm/pivot). The last weight is the unknown of `find`; a missing `F` is found.
   */
  fromPreset(p: Preset): LeverState {
    const v = p.values;
    const o = p.options;
    const g = v.g ?? 9.8;
    const find = (LEVER_FINDS as readonly string[]).includes(String(o.find))
      ? (o.find as LeverFind)
      : 'none';
    const sides = typeof o.sides === 'string' ? o.sides.toUpperCase() : '';
    // Weights in order; the last one may miss its mass (find m) or its arm (find arm).
    const list: { m: number; d?: number; x?: number; side: string }[] = [];
    for (let i = 1; i <= 4; i++) {
      const m = v[`m${i}`] ?? (v[`p${i}`] !== undefined ? v[`p${i}`]! / g : undefined);
      const d = v[`d${i}`];
      const x = v[`x${i}`];
      if (m === undefined && d === undefined && x === undefined) break;
      list.push({ m: m ?? 1, d, x, side: sides[i - 1] ?? (i === 1 ? 'L' : 'R') });
    }
    const dynOn = o.dyn === true || o.dyn === 'on' || v.F !== undefined || v.dF !== undefined;
    const dynSide = o.dynSide === 'L' ? 'L' : 'R';
    // Extents of the lever on each side of the support.
    const arm = (side: string) =>
      Math.max(
        0,
        ...list.filter((w) => w.side === side && w.d !== undefined).map((w) => w.d!),
        ...(dynOn && v.dF !== undefined && dynSide === side ? [v.dF] : []),
      );
    const hasX = list.some((w) => w.x !== undefined) || v.xF !== undefined;
    const pivot = v.pivot ?? (hasX ? (v.L ?? 1) / 2 : arm('L'));
    let L = v.L ?? (hasX ? 1 : Math.max(0.2, arm('L') + arm('R')));
    // An unknown arm can be longer than everything else: room is left for it.
    if (find === 'arm' && v.L === undefined) L = 10;
    const weights = list.map((w, i) => ({
      m: w.m,
      x:
        w.x ??
        (w.d !== undefined
          ? place(pivot, w.side, w.d)
          : i === list.length - 1 && find === 'arm'
            ? pivot
            : place(pivot, w.side, 0)),
    }));
    const pull =
      o.pull === 'up' || o.pull === 'down'
        ? o.pull
        : dynSide === (list[0]?.side ?? 'L')
          ? 'up'
          : 'down';
    const parsed = stateSchema.safeParse({
      L,
      pivot: find === 'pivot' ? L / 2 : pivot,
      beamMass: v.M ?? 0,
      g,
      division: divisionFor(
        [...weights.map((w) => w.x - pivot), (v.xF ?? pivot) - pivot, v.dF ?? 0],
        L,
      ),
      weights,
      dyn: {
        on: dynOn,
        x: v.xF ?? (dynOn ? place(pivot, dynSide, v.dF ?? L - pivot) : L),
        angle: v.angle ?? 90,
        pull,
        ...(v.F !== undefined ? { F: v.F } : {}),
      },
      find,
    });
    if (!parsed.success) return lever.defaultState();
    let s = parsed.data;
    if (find === 'arm' && v.L === undefined) {
      // Shrink the lever to what the answer needs.
      const r = leverSolve(s);
      if (r.issues.length === 0) {
        const xs = [...r.state.weights.map((w) => w.x), r.state.pivot];
        if (s.dyn.on) xs.push(s.dyn.x);
        const right = Math.max(...xs);
        s = { ...s, L: Math.min(10, Math.max(0.2, Number((right * 1.15).toPrecision(2)))) };
      }
    }
    return s;
  },

  solve(s0) {
    const { state: s, issues } = leverSolve(s0);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    if (issues.some((i) => i.kind === 'impossible')) return { values, issues, explain };

    const moments: number[] = s.weights.map((w) => weightMoment(w, s.pivot, s.g));
    s.weights.forEach((w, i) => {
      values[`a${i + 1}`] = Math.abs(w.x - s.pivot);
      values[`Mw${i + 1}`] = Math.abs(moments[i]!);
    });
    const beamM = -s.beamMass * s.g * (s.L / 2 - s.pivot);
    if (s.beamMass > 0) {
      moments.push(beamM);
      values.Mbeam = Math.abs(beamM);
    }
    let Fy = -s.weights.reduce((t, w) => t + w.m * s.g, 0) - s.beamMass * s.g;
    let Fx = 0;
    if (s.dyn.on && s.dyn.F !== undefined) {
      const F = s.dyn.F;
      const d = s.dyn.x - s.pivot;
      const MF = d * F * dynLift(s);
      moments.push(MF);
      values.F = F;
      values.armF = Math.abs(d * sinD(s.dyn.angle));
      values.MF = Math.abs(MF);
      Fy += F * dynLift(s);
      Fx += F * cosD(s.dyn.angle);
    }
    values.M1 = moments.filter((m) => m > 0).reduce((t, m) => t + m, 0);
    values.M2 = -moments.filter((m) => m < 0).reduce((t, m) => t + m, 0);
    values.M = values.M1 - values.M2;
    values.N = Math.hypot(Fx, Fy);
    values.pivot = s.pivot;
    const mass = s.weights.reduce((t, w) => t + w.m, 0) + s.beamMass;
    if (mass > 0)
      values.xc = (s.weights.reduce((t, w) => t + w.m * w.x, 0) + (s.beamMass * s.L) / 2) / mass;
    const last = s.weights[s.weights.length - 1];
    if (last) {
      values.m = last.m;
      values.P = last.m * s.g;
      values.arm = Math.abs(last.x - s.pivot);
    }
    if (s.dyn.on && values.F! > 0 && s.weights.length === 1 && s.beamMass === 0)
      values.gain = (s.weights[0]!.m * s.g) / values.F!;

    const tilt = leverTilt(s);
    if (tilt !== 0) issues.push(issue('note', tilt > 0 ? 'leverTurnsLeft' : 'leverTurnsRight'));
    if (s.dyn.on && Math.abs(s.dyn.angle - 90) > 1e-6) issues.push(issue('note', 'leverAngleArm'));

    // Explanation: the rule of moments with the arms that take part.
    const terms = s.weights.map((w, i) => `${fmt(w.m * s.g)}\\cdot ${fmt(values[`a${i + 1}`]!)}`);
    if (s.find === 'pivot')
      explain.push(
        `x_{\\text{оп}} = \\dfrac{\\sum m_i g x_i}{\\sum m_i g} = ${fmt(s.pivot)}\\ \\text{м}`,
      );
    explain.push(`M = F\\,l,\\quad M_{\\circlearrowleft} = M_{\\circlearrowright}`);
    if (terms.length) explain.push(terms.join(' ,\\ ') + `\\ \\text{(Н·м)}`);
    if (s.beamMass > 0)
      explain.push(
        `M_{\\text{рычага}} = Mg\\,\\left|\\tfrac{L}{2} - x_{\\text{оп}}\\right| = ${fmt(Math.abs(beamM))}\\ \\text{Н·м}`,
      );
    if (values.F !== undefined)
      explain.push(
        Math.abs(s.dyn.angle - 90) > 1e-6
          ? `l_F = d\\sin\\alpha = ${fmt(values.armF!)}\\ \\text{м},\\ F = ${fmt(values.F)}\\ \\text{Н}`
          : `F = \\dfrac{M}{l_F} = ${fmt(values.F)}\\ \\text{Н}`,
      );
    if (s.find === 'm') explain.push(`m = ${fmt(values.m!)}\\ \\text{кг}`);
    if (s.find === 'arm') explain.push(`l = ${fmt(values.arm!)}\\ \\text{м}`);
    explain.push(
      `M_{\\circlearrowleft} = ${fmt(values.M1)},\\ M_{\\circlearrowright} = ${fmt(values.M2)}\\ \\text{Н·м}`,
    );
    return { values, issues, explain };
  },

  asks: {
    F: { unit: 'N', symbol: 'F', digits: 3 },
    P: { unit: 'N', symbol: 'P', digits: 3 },
    m: { unit: 'kg', symbol: 'm', digits: 3 },
    arm: { unit: 'm', symbol: 'l', digits: 4 },
    pivot: { unit: 'm', symbol: 'x', digits: 4 },
    Mw1: { unit: 'N*m', symbol: 'M', digits: 3 },
    MF: { unit: 'N*m', symbol: 'M', digits: 3 },
    M1: { unit: 'N*m', symbol: 'M', digits: 3 },
    N: { unit: 'N', symbol: 'N', digits: 3 },
    armF: { unit: 'm', symbol: 'l', digits: 4 },
    gain: { unit: '1', symbol: 'k', digits: 2 },
  },

  mistake(s0, ask, answer) {
    const sol = lever.solve(s0);
    const v = sol.values;
    const truth = v[ask];
    if (truth === undefined || close(answer, truth)) return null;
    const { state: s } = leverSolve(s0);
    if ((ask === 'F' || ask === 'P' || ask === 'N') && close(answer, truth / s.g)) return 'forgotG';
    if (ask === 'm' && close(answer, truth * s.g)) return 'forgotG';
    if (ask === 'Mw1' && s.weights[0]) {
      const F = s.weights[0].m * s.g;
      const a = v.a1!;
      if (close(answer, F / a) || close(answer, a / F)) return 'momentDivide';
    }
    if (ask === 'pivot' && close(answer, s.L - truth)) return 'leverPivotOtherEnd';
    if (ask === 'arm' && Math.abs(s.pivot) > EPS) {
      const x = s.weights[s.weights.length - 1]!.x;
      if (close(answer, x) || close(answer, s.L - x)) return 'leverArmFromEnd';
    }
    if (ask === 'F' && s.dyn.on && Math.abs(s.dyn.angle - 90) > 1e-6) {
      const sn = Math.abs(sinD(s.dyn.angle));
      const cs = Math.abs(cosD(s.dyn.angle));
      if (close(answer, truth * sn)) return 'leverAngleIgnored';
      if (cs > 1e-6 && close(answer, (truth * sn) / cs)) return 'leverCosine';
    }
    if (s.beamMass > 0) {
      const w = lever.solve({ ...s0, beamMass: 0 }).values[ask];
      if (w !== undefined && close(answer, w)) return 'leverBeamForgot';
    }
    // Arms measured from the left end instead of the support.
    if (Math.abs(s0.pivot) > EPS && s0.find !== 'pivot' && ['F', 'P', 'm'].includes(ask)) {
      const w = lever.solve({ ...s0, pivot: 0 }).values[ask];
      if (w !== undefined && close(answer, w)) return 'leverArmFromEnd';
    }
    // The proportion turned over: with two forces F·F′ = W², l·l′ = a².
    const pair = (s.weights.length === 2 && !s.dyn.on) || (s.weights.length === 1 && s.dyn.on);
    if (pair && s.beamMass === 0 && truth > 0) {
      const W1 = s.weights[0]!.m * s.g;
      const other = s.dyn.on && ask !== 'F' ? v.F! : W1;
      const arm0 = s.dyn.on ? v.armF! : v.a1!;
      if ((ask === 'F' || ask === 'P') && close(answer, (other * other) / truth))
        return 'leverInverse';
      if (ask === 'm' && close(answer, (other * other) / (truth * s.g * s.g)))
        return 'leverInverse';
      if (ask === 'arm' && close(answer, (arm0 * arm0) / truth)) return 'leverInverse';
    }
    return null;
  },

  assumptions: ['labs.kit.assumptions.leverIdeal'],
};
