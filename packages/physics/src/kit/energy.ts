import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * «Работа, энергия, мощность» (ADR-0017; wave 2, the number in the specification is to be set).
 *
 * SI units, g = 10 or 9,8 м/с² as the task says. Three scenes:
 * - work: the work A = Fs·cos α of a force along a displacement, its power A/t or Fv·cos α; or
 *   lifting a load m to a height h (evenly, or with an acceleration a): A = m(g + a)h, the power
 *   from the time, from the lifting speed or the time from the motor's power and efficiency;
 * - energy: conservation of mechanical energy along a path — a throw (up, down or at an angle:
 *   the speed depends only on the heights), a slope with friction and a flat run until it stops, a
 *   pendulum on a string and a spring that shoots a ball. With a measured end speed the missing
 *   energy is the work of resistance;
 * - brake: the work–energy theorem A = Δ(mv²/2) for a body that speeds up or slows down over a
 *   distance s under a force F: from v₁ and any of v₂ or (s, F) the rest follows.
 */
const LIM = 1e9;
const num = (def: number, min = -LIM, max = LIM) => z.number().min(min).max(max).default(def);
const opt = (min = -LIM, max = LIM) => z.number().min(min).max(max).optional();

export const ENERGY_SCENES = ['work', 'energy', 'brake'] as const;
export type EnergyScene = (typeof ENERGY_SCENES)[number];
export const ENERGY_PATHS = ['throw', 'slope', 'pendulum', 'spring'] as const;
export type EnergyPath = (typeof ENERGY_PATHS)[number];

export const energyStateSchema = z.object({
  scene: z.enum(ENERGY_SCENES).default('energy'),
  /** Free-fall acceleration of the task: 10 or 9,8 м/с². */
  g: z.union([z.literal(10), z.literal(9.8)]).default(10),
  work: z
    .object({
      mode: z.enum(['force', 'lift']).default('force'),
      F: num(50, 0),
      /** Angle between the force and the displacement, degrees. */
      alpha: num(0, 0, 180),
      s: num(10, 0),
      /** Time of the work (force) or of the lift, s; the speed of the body (force) or of the lift. */
      t: opt(1e-9),
      v: opt(0),
      m: num(50, 1e-9),
      h: num(10, 0),
      /** Acceleration of the lift, м/с² (0 — evenly). */
      a: num(0, -LIM),
      /** Power of the motor, W (lift: the time follows) and its efficiency, %. */
      P: opt(1e-9),
      eta: num(100, 1e-6, 100),
    })
    .prefault({ t: 5 }),
  energy: z
    .object({
      path: z.enum(ENERGY_PATHS).default('throw'),
      m: num(1, 1e-9),
      // Throw.
      h0: num(20, 0),
      v0: num(0, 0),
      h1: num(0, 0),
      /** A measured speed at the end (the rest of the energy went to resistance). */
      vReal: opt(0),
      // Slope: height, length, friction on it and on the flat run after it.
      h: num(5, 0),
      l: num(10, 1e-9),
      mu: num(0, 0),
      muFlat: opt(0),
      // Pendulum: the string and the angle (or the height the bob is raised to).
      L: num(1, 1e-9),
      angle: num(60, 0, 90),
      hBob: opt(0),
      // Spring: stiffness, compression (m), shot horizontally or straight up.
      k: num(200, 1e-9),
      x: num(0.1, 0),
      up: z.boolean().default(false),
    })
    .prefault({}),
  brake: z
    .object({
      m: num(1000, 1e-9),
      v1: num(20, 0),
      /** Any of: the end speed, or the distance and the force (braking). */
      v2: opt(0),
      s: opt(1e-9),
      F: opt(1e-9),
    })
    .prefault({ v2: 0, F: 5000 }),
});
export type EnergyState = z.infer<typeof energyStateSchema>;

const ask = (symbol: string, unit: AskSpec['unit'] = '1', digits = 3): AskSpec => ({
  unit,
  symbol,
  digits,
});
export const ENERGY_ASKS: Record<string, AskSpec> = {
  A: ask('A', 'J'),
  P: ask('N', 'W'),
  Pin: ask('N_затр', 'W'),
  t: ask('t', 's'),
  vLift: ask('v', 'm/s'),
  Fpull: ask('F', 'N'),
  Ep0: ask('E_p', 'J'),
  Ek0: ask('E_k', 'J'),
  E: ask('E', 'J'),
  v1: ask('v', 'm/s'),
  Ek1: ask("E_k'", 'J'),
  Ep1: ask("E_p'", 'J'),
  hmax: ask('h_max', 'm'),
  hEqual: ask('h', 'm'),
  loss: ask('Q', 'J'),
  Ares: ask('A_сопр', 'J'),
  Afr: ask('A_тр', 'J'),
  sStop: ask('s', 'm'),
  T: ask('T', 'N'),
  Espring: ask('E_p', 'J'),
  hUp: ask('h', 'm'),
  v2: ask('v₂', 'm/s'),
  s: ask('s', 'm'),
  F: ask('F', 'N'),
  mu: ask('μ'),
};

export interface EnergySolved {
  values: Record<string, number>;
  issues: Issue[];
  explain: string[];
}

const fmt = (x: number) => Math.round(x * 1000) / 1000;
const f = (x: number) => String(fmt(x)).replace('.', '{,}').replace('-', '−');
const rad = (deg: number) => (deg * Math.PI) / 180;
/** cos of a whole angle in degrees, exact for the textbook ones (90° gives 0, not 6e-17). */
const cosd = (deg: number) =>
  deg === 90 ? 0 : deg === 60 ? 0.5 : deg === 120 ? -0.5 : Math.cos(rad(deg));

function workSolve(s: EnergyState, out: EnergySolved) {
  const W = s.work;
  const v = out.values;
  const ex = out.explain;
  const g = s.g;
  if (W.mode === 'force') {
    const c = cosd(W.alpha);
    v.A = W.F * W.s * c;
    ex.push(
      `A = Fs\\cos\\alpha = ${f(W.F)}\\cdot${f(W.s)}\\cdot\\cos ${f(W.alpha)}° = ${f(v.A)}\\ \\text{Дж}`,
    );
    if (W.t !== undefined) {
      v.P = v.A / W.t;
      ex.push(`N = \\dfrac{A}{t} = \\dfrac{${f(v.A)}}{${f(W.t)}} = ${f(v.P)}\\ \\text{Вт}`);
    } else if (W.v !== undefined) {
      v.P = W.F * W.v * c;
      v.t = W.v > 0 ? W.s / W.v : NaN;
      if (!Number.isFinite(v.t)) delete v.t;
      ex.push(
        `N = Fv\\cos\\alpha = ${f(W.F)}\\cdot${f(W.v)}\\cdot\\cos ${f(W.alpha)}° = ${f(v.P)}\\ \\text{Вт}`,
      );
    }
    if (W.alpha > 90) out.issues.push(issue('note', 'energy.negativeWork'));
    return;
  }
  const Fpull = W.m * (g + W.a);
  if (Fpull < 0) {
    out.issues.push(issue('impossible', 'energy.freeFall'));
    return;
  }
  v.Fpull = Fpull;
  v.A = Fpull * W.h;
  v.Ep = W.m * g * W.h;
  ex.push(
    W.a === 0
      ? `A = mgh = ${f(W.m)}\\cdot${f(g)}\\cdot${f(W.h)} = ${f(v.A)}\\ \\text{Дж}`
      : `A = m(g + a)h = ${f(W.m)}\\cdot(${f(g)} + ${f(W.a)})\\cdot${f(W.h)} = ${f(v.A)}\\ \\text{Дж}`,
  );
  const k = W.eta / 100;
  if (W.t !== undefined) {
    v.t = W.t;
    v.P = v.A / W.t;
    v.vLift = W.h / W.t;
    ex.push(`N = \\dfrac{A}{t} = \\dfrac{${f(v.A)}}{${f(W.t)}} = ${f(v.P)}\\ \\text{Вт}`);
  } else if (W.P !== undefined) {
    v.P = W.P * k;
    v.t = v.A / v.P;
    v.vLift = Fpull > 0 ? v.P / Fpull : 0;
    ex.push(
      W.eta < 100
        ? `t = \\dfrac{A}{\\eta N} = \\dfrac{${f(v.A)}}{${f(k)}\\cdot${f(W.P)}} = ${f(v.t)}\\ \\text{с}`
        : `t = \\dfrac{A}{N} = \\dfrac{${f(v.A)}}{${f(W.P)}} = ${f(v.t)}\\ \\text{с}`,
      `v = \\dfrac{\\eta N}{m(g + a)} = ${f(v.vLift)}\\ \\text{м/с}`,
    );
  } else if (W.v !== undefined && W.v > 0) {
    v.vLift = W.v;
    v.P = Fpull * W.v;
    v.t = W.h / W.v;
    ex.push(`N = Fv = m(g + a)v = ${f(Fpull)}\\cdot${f(W.v)} = ${f(v.P)}\\ \\text{Вт}`);
  }
  if (v.P !== undefined) {
    v.Pin = v.P / k;
    if (W.eta < 100)
      ex.push(
        `N_{затр} = \\dfrac{N}{\\eta} = \\dfrac{${f(v.P)}}{${f(k)}} = ${f(v.Pin)}\\ \\text{Вт}`,
      );
  }
}

/** A sampled point of the path: position for the picture and the energies there. */
export interface EnergyPoint {
  x: number;
  y: number;
  Ep: number;
  Ek: number;
  /** Energy lost to friction or resistance so far. */
  Q: number;
}

function energySolve(s: EnergyState, out: EnergySolved, path: EnergyPoint[]) {
  const P = s.energy;
  const v = out.values;
  const ex = out.explain;
  const g = s.g;
  const m = P.m;
  const N = 48;
  if (P.path === 'throw') {
    v.Ep0 = m * g * P.h0;
    v.Ek0 = (m * P.v0 * P.v0) / 2;
    v.E = v.Ep0 + v.Ek0;
    v.hmax = P.h0 + (P.v0 * P.v0) / (2 * g);
    v.hEqual = v.E / (2 * m * g);
    ex.push(
      `E = mgh_0 + \\dfrac{mv_0^2}{2} = ${f(v.Ep0)} + ${f(v.Ek0)} = ${f(v.E)}\\ \\text{Дж}`,
      `h_{max} = h_0 + \\dfrac{v_0^2}{2g} = ${f(v.hmax)}\\ \\text{м}`,
    );
    if (P.h1 > v.hmax + 1e-9) {
      out.issues.push(issue('impossible', 'energy.tooHigh', { h: fmt(P.h1), max: fmt(v.hmax) }));
      return;
    }
    v.Ep1 = m * g * P.h1;
    v.Ek1 = v.E - v.Ep1;
    v.v1 = Math.sqrt(Math.max(0, (2 * v.Ek1) / m));
    ex.push(
      `v = \\sqrt{v_0^2 + 2g(h_0 - h_1)} = \\sqrt{${f(P.v0)}^2 + 2\\cdot${f(g)}\\cdot${f(P.h0 - P.h1)}} = ${f(v.v1)}\\ \\text{м/с}`,
    );
    let Qend = 0;
    if (P.vReal !== undefined) {
      if (P.vReal > v.v1 + 1e-9) {
        out.issues.push(
          issue('impossible', 'energy.realFaster', { v: fmt(P.vReal), max: fmt(v.v1) }),
        );
        return;
      }
      const EkReal = (m * P.vReal * P.vReal) / 2;
      v.loss = v.Ek1 - EkReal;
      v.Ares = -v.loss;
      v.Ek1 = EkReal;
      Qend = v.loss;
      ex.push(
        `Q = E - \\left(mgh_1 + \\dfrac{mv^2}{2}\\right) = ${f(v.E)} - ${f(v.Ep1 + EkReal)} = ${f(v.loss)}\\ \\text{Дж}`,
      );
    }
    // Thrown up: to the top and down to h₁ (the speeds do not depend on the direction).
    const up = v.hmax - P.h0;
    const down = v.hmax - P.h1;
    const route = up + down;
    for (let i = 0; i <= N; i++) {
      const d = route > 0 ? (route * i) / N : 0;
      const y = route > 0 ? (d <= up ? P.h0 + d : v.hmax - (d - up)) : P.h0;
      const Q = (Qend * i) / N;
      path.push({ x: i / N, y, Ep: m * g * y, Ek: Math.max(0, v.E - m * g * y - Q), Q });
    }
    return;
  }
  if (P.path === 'slope') {
    if (P.h > P.l + 1e-12) {
      out.issues.push(issue('impossible', 'energy.slopeShape', { h: fmt(P.h), l: fmt(P.l) }));
      return;
    }
    const base = Math.sqrt(Math.max(0, P.l * P.l - P.h * P.h));
    v.Ep0 = m * g * P.h;
    v.Ek0 = (m * P.v0 * P.v0) / 2;
    v.E = v.Ep0 + v.Ek0;
    v.Afr = -P.mu * m * g * base;
    v.Ek1 = v.E + v.Afr;
    if (v.Ek1 < -1e-9 || (P.v0 === 0 && P.h > 0 && P.mu * base >= P.h - 1e-12 && P.mu > 0)) {
      out.issues.push(issue('impossible', 'energy.stuck'));
      return;
    }
    v.v1 = Math.sqrt(Math.max(0, (2 * v.Ek1) / m));
    v.loss = -v.Afr;
    ex.push(
      `A_{тр} = -\\mu mg\\cos\\alpha\\cdot l = -\\mu mg\\sqrt{l^2 - h^2} = ${f(v.Afr)}\\ \\text{Дж}`,
      `v = \\sqrt{v_0^2 + 2gh - 2\\mu g\\sqrt{l^2 - h^2}} = ${f(v.v1)}\\ \\text{м/с}`,
    );
    const muF = P.muFlat;
    let run = 0;
    if (muF !== undefined && muF > 0) {
      run = v.Ek1 / (muF * m * g);
      v.sStop = run;
      ex.push(
        `s = \\dfrac{mv^2/2}{\\mu' mg} = \\dfrac{${f(v.Ek1)}}{${f(muF)}\\cdot${f(m)}\\cdot${f(g)}} = ${f(run)}\\ \\text{м}`,
      );
    }
    const total = base + run;
    for (let i = 0; i <= N; i++) {
      const d = (total * i) / N;
      if (d <= base || total === base) {
        const r = base > 0 ? Math.min(1, d / base) : 1;
        const y = P.h * (1 - r);
        const Q = P.mu * m * g * base * r;
        path.push({ x: d, y, Ep: m * g * y, Ek: Math.max(0, v.E - m * g * y - Q), Q });
      } else {
        const Q = P.mu * m * g * base + muF! * m * g * (d - base);
        path.push({ x: d, y: 0, Ep: 0, Ek: Math.max(0, v.E - Q), Q });
      }
    }
    return;
  }
  if (P.path === 'pendulum') {
    let h: number;
    let c: number;
    if (P.hBob !== undefined) {
      if (P.hBob > P.L + 1e-12) {
        out.issues.push(issue('impossible', 'energy.bobHigh', { h: fmt(P.hBob), l: fmt(P.L) }));
        return;
      }
      h = P.hBob;
      c = 1 - h / P.L;
    } else {
      c = cosd(P.angle);
      h = P.L * (1 - c);
    }
    v.Ep0 = m * g * h;
    v.E = v.Ep0;
    v.Ek1 = v.E;
    v.v1 = Math.sqrt(2 * g * h);
    v.T = m * g * (3 - 2 * c);
    v.hmax = h;
    ex.push(
      `h = L(1 - \\cos\\alpha) = ${f(h)}\\ \\text{м}`,
      `v = \\sqrt{2gh} = \\sqrt{2\\cdot${f(g)}\\cdot${f(h)}} = ${f(v.v1)}\\ \\text{м/с}`,
      `T = mg + \\dfrac{mv^2}{L} = mg(3 - 2\\cos\\alpha) = ${f(v.T)}\\ \\text{Н}`,
    );
    const a0 = Math.acos(Math.min(1, Math.max(-1, c)));
    for (let i = 0; i <= N; i++) {
      const a = a0 * (1 - i / N);
      const y = P.L * (1 - Math.cos(a));
      path.push({
        x: -P.L * Math.sin(a),
        y,
        Ep: m * g * y,
        Ek: Math.max(0, v.E - m * g * y),
        Q: 0,
      });
    }
    return;
  }
  // Spring.
  v.Espring = (P.k * P.x * P.x) / 2;
  v.E = v.Espring;
  ex.push(
    `E_p = \\dfrac{kx^2}{2} = \\dfrac{${f(P.k)}\\cdot${f(P.x)}^2}{2} = ${f(v.Espring)}\\ \\text{Дж}`,
  );
  if (P.up) {
    v.hUp = v.E / (m * g);
    ex.push(`h = \\dfrac{kx^2}{2mg} = ${f(v.hUp)}\\ \\text{м}`);
  } else {
    v.v1 = Math.sqrt((2 * v.E) / m);
    v.Ek1 = v.E;
    ex.push(`v = x\\sqrt{\\dfrac{k}{m}} = ${f(v.v1)}\\ \\text{м/с}`);
  }
  for (let i = 0; i <= N; i++) {
    const r = i / N;
    // The first half: the spring unbends; the second: the ball flies up (or on).
    const xs = r < 0.5 ? P.x * (1 - 2 * r) : 0;
    const Es = (P.k * xs * xs) / 2;
    const y = P.up && r > 0.5 ? v.hUp! * (2 * r - 1) : 0;
    path.push({ x: r, y, Ep: Es + m * g * y, Ek: Math.max(0, v.E - Es - m * g * y), Q: 0 });
  }
}

function brakeSolve(s: EnergyState, out: EnergySolved) {
  const B = s.brake;
  const v = out.values;
  const ex = out.explain;
  const m = B.m;
  const Ek1 = (m * B.v1 * B.v1) / 2;
  v.Ek0 = Ek1;
  let v2 = B.v2;
  if (v2 === undefined) {
    if (B.s === undefined || B.F === undefined) {
      out.issues.push(issue('impossible', 'energy.needBrake'));
      return;
    }
    const Ek2 = Ek1 - B.F * B.s;
    if (Ek2 < 0) {
      out.issues.push(issue('note', 'energy.stopsBefore', { s: fmt(Ek1 / B.F) }));
      v2 = 0;
    } else v2 = Math.sqrt((2 * Ek2) / m);
  }
  v.v2 = v2;
  v.Ek1 = (m * v2 * v2) / 2;
  v.A = v.Ek1 - Ek1;
  ex.push(
    `A = \\dfrac{mv_2^2}{2} - \\dfrac{mv_1^2}{2} = ${f(v.Ek1)} - ${f(Ek1)} = ${f(v.A)}\\ \\text{Дж}`,
  );
  if (Math.abs(v.A) < 1e-12) return;
  if (B.s !== undefined && (B.v2 !== undefined || v2 > 0)) {
    v.s = B.s;
    v.F = Math.abs(v.A) / B.s;
    if (B.F !== undefined && B.v2 !== undefined && Math.abs(B.F - v.F) > 1e-6 * Math.max(1, v.F))
      out.issues.push(issue('impossible', 'energy.brakeConflict'));
    ex.push(
      `F = \\dfrac{|A|}{s} = \\dfrac{${f(Math.abs(v.A))}}{${f(B.s)}} = ${f(v.F)}\\ \\text{Н}`,
    );
  } else if (B.F !== undefined) {
    v.F = B.F;
    v.s = Math.abs(v.A) / B.F;
    ex.push(
      `s = \\dfrac{|A|}{F} = \\dfrac{${f(Math.abs(v.A))}}{${f(B.F)}} = ${f(v.s)}\\ \\text{м}`,
    );
  }
  if (v.F !== undefined) {
    v.mu = v.F / (m * s.g);
    if (v.A < 0) ex.push(`\\mu = \\dfrac{F}{mg} = ${f(v.mu)}`);
  }
}

export function solveEnergy(state: EnergyState): EnergySolved & { path: EnergyPoint[] } {
  const out: EnergySolved = { values: {}, issues: [], explain: [] };
  const path: EnergyPoint[] = [];
  if (state.scene === 'work') workSolve(state, out);
  else if (state.scene === 'energy') energySolve(state, out, path);
  else brakeSolve(state, out);
  return { ...out, path };
}

const near = (a: number, b: number | undefined) =>
  b !== undefined && Number.isFinite(b) && Math.abs(a - b) <= 0.005 * Math.max(Math.abs(b), 1e-6);

const pick = (values: Record<string, number>, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => values[k] !== undefined).map((k) => [k, values[k]]));

export const energy: KitLab<EnergyState> = {
  code: 'energy',
  // The number in the lab specification is not known yet (ROADMAP, wave 2).
  specId: '',
  stateSchema: energyStateSchema,
  limits: {},
  defaultState: () => energyStateSchema.parse({}),
  fromPreset({ values, options }) {
    const scene = ENERGY_SCENES.find((s) => s === options.scene) ?? 'energy';
    const raw: Record<string, unknown> = { scene, g: options.g === 9.8 ? 9.8 : 10 };
    if (scene === 'work')
      raw.work = {
        mode: options.mode === 'lift' ? 'lift' : 'force',
        ...pick(values, ['F', 'alpha', 's', 't', 'v', 'm', 'h', 'a', 'P', 'eta']),
      };
    else if (scene === 'energy')
      raw.energy = {
        path: ENERGY_PATHS.find((p) => p === options.path) ?? 'throw',
        up: options.up === true,
        ...pick(values, [
          'm',
          'h0',
          'v0',
          'h1',
          'vReal',
          'h',
          'l',
          'mu',
          'muFlat',
          'L',
          'angle',
          'hBob',
          'k',
          'x',
        ]),
      };
    else raw.brake = pick(values, ['m', 'v1', 'v2', 's', 'F']);
    const parsed = energyStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : energy.defaultState();
  },
  solve(state) {
    const s = solveEnergy(state);
    return { values: s.values, issues: s.issues, explain: s.explain };
  },
  asks: ENERGY_ASKS,
  mistake(state, ask, answer) {
    const s = solveEnergy(state);
    if (isBlocked(s.issues)) return null;
    const v = s.values;
    const right = v[ask];
    if (right === undefined || near(answer, right)) return null;
    const g = state.g;
    if (Math.abs(right) > 1e-9 && near(answer, -right)) return 'enSign';
    if (
      Math.abs(right) > 1e-9 &&
      [100, 1000, 10000].some((k) => near(answer, right * k) || near(answer, right / k))
    )
      return 'enUnits';
    if (
      Math.abs(right) > 1e-9 &&
      (near(answer, (right * 9.8) / 10) || near(answer, (right * 10) / 9.8))
    )
      return 'enGravity';
    if (['v1', 'v2', 'vLift'].includes(ask) && near(answer, right * right)) return 'enSqrt';
    if (state.scene === 'work') {
      const W = state.work;
      if (W.mode === 'force' && W.alpha !== 0 && ask === 'A') {
        if (near(answer, W.F * W.s) || near(answer, W.F * W.s * Math.sin(rad(W.alpha))))
          return 'enCos';
      }
      if (W.mode === 'lift' && W.a !== 0 && (ask === 'A' || ask === 'Fpull')) {
        const base = ask === 'A' ? W.m * g * W.h : W.m * g;
        if (near(answer, base) || near(answer, ask === 'A' ? W.m * W.a * W.h : W.m * W.a))
          return 'enLiftAccel';
      }
      if (ask === 'P' && W.t !== undefined && near(answer, v.A! * W.t)) return 'enPowerTime';
      if (ask === 't' && v.P !== undefined && near(answer, v.A! * v.P)) return 'enPowerTime';
      if (ask === 'Pin' && v.P !== undefined && near(answer, v.P * (W.eta / 100)))
        return 'enEtaInverted';
    }
    if (state.scene === 'energy') {
      const P = state.energy;
      if ((ask === 'Ek0' || ask === 'Ek1') && near(answer, 2 * right)) return 'enHalf';
      if (P.path === 'throw') {
        if (ask === 'v1' && P.v0 > 0 && near(answer, Math.sqrt(2 * g * (P.h0 - P.h1))))
          return 'enV0';
        if (ask === 'v1' && near(answer, P.v0 + Math.sqrt(2 * g * Math.max(0, P.h0 - P.h1))))
          return 'enAddSpeeds';
        if (ask === 'hmax' && P.h0 > 0 && near(answer, right - P.h0)) return 'enStartHeight';
        if (ask === 'hEqual' && near(answer, 2 * right)) return 'enHalf';
        if (ask === 'Ek1' && P.h1 > 0 && near(answer, P.m * g * P.h0)) return 'enEndHeight';
      }
      if (P.path === 'slope' && (ask === 'v1' || ask === 'Afr' || ask === 'loss') && P.mu > 0) {
        const Al = P.mu * P.m * g * P.l;
        if (ask !== 'v1' && near(Math.abs(answer), Al)) return 'enFrictionCos';
        if (
          ask === 'v1' &&
          near(answer, Math.sqrt(Math.max(0, P.v0 * P.v0 + 2 * g * P.h - 2 * P.mu * g * P.l)))
        )
          return 'enFrictionCos';
        if (ask === 'v1' && near(answer, Math.sqrt(P.v0 * P.v0 + 2 * g * P.h)))
          return 'enFrictionForgot';
      }
      if (P.path === 'pendulum') {
        if (
          ask === 'v1' &&
          P.hBob === undefined &&
          P.angle !== 90 &&
          near(answer, Math.sqrt(2 * g * P.L))
        )
          return 'enPendulumHeight';
        if (ask === 'T' && (near(answer, P.m * g) || near(answer, 2 * P.m * g))) return 'enTension';
      }
      if (P.path === 'spring' && (ask === 'Espring' || ask === 'v1' || ask === 'hUp')) {
        const E2 = P.k * P.x * P.x;
        if (ask === 'Espring' && (near(answer, E2) || near(answer, P.k * P.x)))
          return 'enSpringHalf';
        if (ask === 'v1' && near(answer, Math.sqrt(E2 / P.m) * Math.SQRT2)) return 'enSpringHalf';
        if (ask === 'hUp' && near(answer, E2 / (P.m * g))) return 'enSpringHalf';
      }
    }
    if (state.scene === 'brake') {
      const B = state.brake;
      if (ask === 's' && v.F !== undefined && near(answer, (B.m * B.v1) / (2 * v.F)))
        return 'enSqrt';
      if (
        (ask === 'F' || ask === 's' || ask === 'A') &&
        near(Math.abs(answer), 2 * Math.abs(right))
      )
        return 'enHalf';
      if (ask === 'mu' && B.s !== undefined && near(answer, B.v1 / (2 * g * B.s))) return 'enSqrt';
    }
    return null;
  },
  assumptions: ['labs.kit.assumptions.energyModel'],
};
