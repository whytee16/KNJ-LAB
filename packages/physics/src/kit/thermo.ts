import { isBlocked, issue, type AskSpec, type Issue, type KitLab } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-22 «Первый закон термодинамики и тепловые машины» (ADR-0017).
 *
 * Three scenes on one ideal gas model, in school units (kPa · L = J):
 * - process: one quasi-static step from state 1 — isobaric, isochoric, isothermal, adiabatic or
 *   a straight line on the p–V diagram; work is the area under the path, Q = ΔU + A;
 * - cycle: the rectangle 1–2–3–4 of the bank tasks (isochoric heating, isobaric expansion,
 *   isochoric cooling, isobaric compression), heat received and given away, efficiency and the
 *   Carnot limit between its hottest and coldest states;
 * - engine: a heat engine, a refrigerator or a heat pump as energy flows Q₁ = A + Q₂, from any two
 *   known quantities; an ideal (Carnot) machine takes its efficiency from the temperatures. An
 *   engine better than Carnot, or one that gives more work than heat, is impossible.
 * R = 8,31 Дж/(моль·К), as in the bank tasks. i = 3 for a monatomic gas, 5 for a diatomic one.
 */
export const R_THERMO = 8.31;
const LIM = 1e9;
const n = (def: number, min = 0, max = LIM) => z.number().min(min).max(max).default(def);
const opt = z.number().min(-LIM).max(LIM).optional();

export const THERMO_SCENES = ['process', 'cycle', 'engine'] as const;
export type ThermoScene = (typeof THERMO_SCENES)[number];
export const THERMO_PROCESSES = [
  'isobaric',
  'isochoric',
  'isothermal',
  'adiabatic',
  'linear',
] as const;
export type ThermoProcess = (typeof THERMO_PROCESSES)[number];
export const MACHINES = ['engine', 'fridge', 'pump'] as const;
export type Machine = (typeof MACHINES)[number];

export const thermoStateSchema = z.object({
  scene: z.enum(THERMO_SCENES).default('process'),
  /** Degrees of freedom: 3 — monatomic, 5 — diatomic. */
  i: z.union([z.literal(3), z.literal(5)]).default(3),
  process: z
    .object({
      kind: z.enum(THERMO_PROCESSES).default('isobaric'),
      /** State 1 by p, V, T (the amount follows) or by ν, T, p (the volume follows). */
      by: z.enum(['pV', 'nuT']).default('pV'),
      p1: n(100, 1e-6),
      V1: n(2, 1e-6),
      T1: n(300, 1e-6),
      nu: n(1, 1e-9),
      /** The end of the process: whichever of these the process needs (first given wins). */
      V2: opt,
      p2: opt,
      T2: opt,
      dT: opt,
      /** Work done ON the gas (isothermal and adiabatic compression), J. */
      Aon: opt,
    })
    .prefault({ V2: 5 }),
  cycle: z
    .object({
      p1: n(100, 1e-6),
      p2: n(200, 1e-6),
      V1: n(1, 1e-6),
      V2: n(3, 1e-6),
      T1: n(300, 1e-6),
    })
    .prefault({}),
  engine: z
    .object({
      machine: z.enum(MACHINES).default('engine'),
      /** An ideal (Carnot) machine: its efficiency comes from the temperatures. */
      ideal: z.boolean().default(false),
      Th: opt,
      Tc: opt,
      /** Heat exchanged with the hot (Q1) and the cold (Q2) reservoir, work A, efficiency, %. */
      Q1: opt,
      Q2: opt,
      A: opt,
      eta: opt,
    })
    .prefault({ Q1: 1000, Q2: 600, Th: 500, Tc: 300 }),
});
export type ThermoState = z.infer<typeof thermoStateSchema>;

const ask = (symbol: string, unit: AskSpec['unit'] = '1', digits = 3): AskSpec => ({
  unit,
  symbol,
  digits,
});
export const THERMO_ASKS: Record<string, AskSpec> = {
  A: ask('A'),
  Aon: ask("A'"),
  dU: ask('ΔU'),
  Q: ask('Q'),
  Qgiven: ask('Q_отд'),
  U1: ask('U₁'),
  U2: ask('U₂'),
  T2: ask('T₂'),
  dT: ask('ΔT'),
  p2: ask('p₂'),
  V2: ask('V₂'),
  V1: ask('V₁'),
  nu: ask('ν'),
  Acycle: ask('A'),
  Qin: ask('Q_н'),
  Qout: ask('Q_х'),
  Q12: ask('Q₁₂'),
  Q23: ask('Q₂₃'),
  Q34: ask('Q₃₄'),
  Q41: ask('Q₄₁'),
  etaCycle: ask('η', '%'),
  etaCarnot: ask('η_max', '%'),
  Q1: ask('Q₁'),
  Q2: ask('Q₂'),
  W: ask('A'),
  eta: ask('η', '%'),
  etaMax: ask('η_max', '%'),
  cop: ask('k'),
  copMax: ask('k_max'),
};

export interface ThermoPoint {
  p: number;
  V: number;
}
export interface ThermoSolved {
  values: Record<string, number>;
  issues: Issue[];
  explain: string[];
  /** The path on the p–V diagram (process: 1 → 2; cycle: 1 → 2 → 3 → 4 → 1). */
  path: ThermoPoint[];
}

const fmt = (x: number) => Math.round(x * 1000) / 1000;
const f = (x: number) => String(fmt(x)).replace('.', '{,}').replace('-', '−');

function processSolve(s: ThermoState, out: ThermoSolved) {
  const P = s.process;
  const v = out.values;
  const ex = out.explain;
  const i = s.i;
  const g = (i + 2) / i;
  const p1 = P.p1;
  let V1 = P.V1;
  let nu: number;
  const T1 = P.T1;
  if (P.by === 'nuT') {
    nu = P.nu;
    V1 = (nu * R_THERMO * T1) / p1;
    ex.push(`V_1 = \\dfrac{\\nu R T_1}{p_1} = ${f(V1)}`);
  } else {
    nu = (p1 * V1) / (R_THERMO * T1);
  }
  v.nu = nu;
  v.V1 = V1;
  v.U1 = (i / 2) * p1 * V1;
  const has = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x);
  let p2 = NaN;
  let V2 = NaN;
  let A = 0;
  switch (P.kind) {
    case 'isobaric': {
      p2 = p1;
      if (has(P.V2)) V2 = P.V2;
      else if (has(P.T2)) V2 = (V1 * P.T2) / T1;
      else if (has(P.dT)) V2 = (V1 * (T1 + P.dT)) / T1;
      A = p1 * (V2 - V1);
      ex.push(`A = p\\,(V_2 - V_1) = ${f(p1)} \\cdot (${f(V2)} - ${f(V1)}) = ${f(A)}`);
      break;
    }
    case 'isochoric': {
      V2 = V1;
      if (has(P.p2)) p2 = P.p2;
      else if (has(P.T2)) p2 = (p1 * P.T2) / T1;
      else if (has(P.dT)) p2 = (p1 * (T1 + P.dT)) / T1;
      A = 0;
      ex.push(`V = \\text{const} \\Rightarrow A = 0,\\ Q = \\Delta U`);
      break;
    }
    case 'isothermal': {
      if (has(P.V2)) V2 = P.V2;
      else if (has(P.p2)) V2 = (p1 * V1) / P.p2;
      else if (has(P.Aon)) V2 = V1 * Math.exp(-P.Aon / (p1 * V1));
      p2 = (p1 * V1) / V2;
      A = p1 * V1 * Math.log(V2 / V1);
      ex.push(
        `A = p_1 V_1 \\ln\\dfrac{V_2}{V_1} = ${f(p1 * V1)} \\cdot \\ln\\dfrac{${f(V2)}}{${f(V1)}} = ${f(A)}`,
      );
      ex.push(`T = \\text{const} \\Rightarrow \\Delta U = 0,\\ Q = A`);
      break;
    }
    case 'adiabatic': {
      let T2 = NaN;
      if (has(P.V2)) V2 = P.V2;
      else if (has(P.T2)) T2 = P.T2;
      else if (has(P.dT)) T2 = T1 + P.dT;
      else if (has(P.Aon)) T2 = T1 + P.Aon / ((i / 2) * nu * R_THERMO);
      if (Number.isNaN(V2) && Number.isFinite(T2) && T2 > 0) V2 = V1 * (T1 / T2) ** (1 / (g - 1));
      p2 = p1 * (V1 / V2) ** g;
      A = -(i / 2) * (p2 * V2 - p1 * V1);
      ex.push(
        `Q = 0 \\Rightarrow A = -\\Delta U,\\quad pV^{\\gamma} = \\text{const},\\ \\gamma = ${f(g)}`,
      );
      break;
    }
    case 'linear': {
      if (has(P.p2)) p2 = P.p2;
      if (has(P.V2)) V2 = P.V2;
      A = ((p1 + p2) / 2) * (V2 - V1);
      ex.push(
        `A = \\dfrac{p_1 + p_2}{2}(V_2 - V_1) = \\dfrac{${f(p1)} + ${f(p2)}}{2} \\cdot (${f(V2)} - ${f(V1)}) = ${f(A)}`,
      );
      break;
    }
  }
  if (!Number.isFinite(p2) || !Number.isFinite(V2)) {
    out.issues.push(issue('impossible', 'thermo.needTarget'));
    out.path = [{ p: p1, V: V1 }];
    return;
  }
  if (p2 <= 0 || V2 <= 0) {
    out.issues.push(issue('impossible', 'thermo.badState', { p: fmt(p2), V: fmt(V2) }));
    out.path = [{ p: p1, V: V1 }];
    return;
  }
  const T2 = (p2 * V2) / (nu * R_THERMO);
  const dU = (i / 2) * (p2 * V2 - p1 * V1);
  v.p2 = p2;
  v.V2 = V2;
  v.T2 = T2;
  v.dT = T2 - T1;
  v.A = A;
  v.Aon = -A;
  v.dU = dU;
  v.Q = dU + A;
  v.Qgiven = -(dU + A);
  v.U2 = (i / 2) * p2 * V2;
  if (P.kind !== 'isothermal')
    ex.push(
      `\\Delta U = \\dfrac{${i}}{2}(p_2V_2 - p_1V_1) = \\dfrac{${i}}{2}(${f(p2 * V2)} - ${f(p1 * V1)}) = ${f(dU)}`,
    );
  ex.push(`Q = \\Delta U + A = ${f(dU)} + ${f(A)} = ${f(dU + A)}`);
  // The path, uniform in V (or in p for the isochore).
  const N = 48;
  out.path = Array.from({ length: N + 1 }, (_, k) => {
    const t = k / N;
    if (P.kind === 'isochoric') return { p: p1 + (p2 - p1) * t, V: V1 };
    const V = V1 + (V2 - V1) * t;
    const p =
      P.kind === 'isobaric'
        ? p1
        : P.kind === 'isothermal'
          ? (p1 * V1) / V
          : P.kind === 'adiabatic'
            ? p1 * (V1 / V) ** g
            : p1 + (p2 - p1) * t;
    return { p, V };
  });
}

function cycleSolve(s: ThermoState, out: ThermoSolved) {
  const c = s.cycle;
  const v = out.values;
  const ex = out.explain;
  const h = s.i / 2;
  const { p1, p2, V1, V2 } = c;
  out.path = [
    { p: p1, V: V1 },
    { p: p2, V: V1 },
    { p: p2, V: V2 },
    { p: p1, V: V2 },
    { p: p1, V: V1 },
  ];
  if (p2 <= p1 || V2 <= V1) {
    out.issues.push(issue('impossible', 'thermo.cycleShape'));
    return;
  }
  const Q12 = h * V1 * (p2 - p1);
  const Q23 = (h + 1) * p2 * (V2 - V1);
  const Q34 = -h * V2 * (p2 - p1);
  const Q41 = -(h + 1) * p1 * (V2 - V1);
  const Ac = (p2 - p1) * (V2 - V1);
  const Qin = Q12 + Q23;
  v.Q12 = Q12;
  v.Q23 = Q23;
  v.Q34 = Q34;
  v.Q41 = Q41;
  v.Acycle = Ac;
  v.Qin = Qin;
  v.Qout = -(Q34 + Q41);
  v.etaCycle = (100 * Ac) / Qin;
  // Hottest state 3, coldest state 1: T ∝ pV.
  v.etaCarnot = 100 * (1 - (p1 * V1) / (p2 * V2));
  v.Tmax = (c.T1 * p2 * V2) / (p1 * V1);
  ex.push(`A = (p_2 - p_1)(V_2 - V_1) = ${f(p2 - p1)} \\cdot ${f(V2 - V1)} = ${f(Ac)}`);
  ex.push(
    `Q_н = Q_{12} + Q_{23} = \\tfrac{${s.i}}{2}V_1(p_2 - p_1) + \\tfrac{${s.i + 2}}{2}p_2(V_2 - V_1) = ${f(Q12)} + ${f(Q23)} = ${f(Qin)}`,
  );
  ex.push(`\\eta = \\dfrac{A}{Q_н} = \\dfrac{${f(Ac)}}{${f(Qin)}} = ${f(v.etaCycle)}\\%`);
  ex.push(
    `\\eta_{max} = 1 - \\dfrac{T_1}{T_3} = 1 - \\dfrac{p_1V_1}{p_2V_2} = ${f(v.etaCarnot)}\\% > \\eta`,
  );
}

function engineSolve(s: ThermoState, out: ThermoSolved) {
  const e = s.engine;
  const v = out.values;
  const ex = out.explain;
  out.path = [];
  const has = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x);
  const temps = has(e.Th) && has(e.Tc);
  if (temps && e.Tc! >= e.Th!) {
    out.issues.push(issue('impossible', 'thermo.tempOrder', { th: fmt(e.Th!), tc: fmt(e.Tc!) }));
    return;
  }
  if (temps && (e.Tc! <= 0 || e.Th! <= 0)) {
    out.issues.push(issue('impossible', 'thermo.kelvin'));
    return;
  }
  if (e.ideal && !temps) {
    out.issues.push(issue('impossible', 'thermo.needTemps'));
    return;
  }
  const carnot = temps ? 1 - e.Tc! / e.Th! : undefined;
  if (temps) {
    if (e.machine === 'engine') {
      v.etaMax = 100 * carnot!;
      ex.push(
        `\\eta_{max} = 1 - \\dfrac{T_х}{T_н} = 1 - \\dfrac{${f(e.Tc!)}}{${f(e.Th!)}} = ${f(v.etaMax)}\\%`,
      );
    } else if (e.machine === 'fridge') {
      v.copMax = e.Tc! / (e.Th! - e.Tc!);
      ex.push(`k_{max} = \\dfrac{T_х}{T_н - T_х} = ${f(v.copMax)}`);
    } else {
      v.copMax = e.Th! / (e.Th! - e.Tc!);
      ex.push(`k_{max} = \\dfrac{T_н}{T_н - T_х} = ${f(v.copMax)}`);
    }
  }
  // The unknowns Q1 = A + Q2; the ratio r = A / Q1 (engine), Q2 / A (fridge), Q1 / A (pump).
  let Q1 = e.Q1;
  let Q2 = e.Q2;
  let A = e.A;
  let r: number | undefined =
    e.machine === 'engine' ? (has(e.eta) ? e.eta / 100 : undefined) : undefined;
  if (e.ideal) r = e.machine === 'engine' ? carnot : v.copMax;
  const known = [Q1, Q2, A].filter(has).length + (r !== undefined ? 1 : 0);
  if (known < 2) {
    // The Carnot limit is still worth showing: «find the efficiency of an ideal engine».
    out.issues.push(issue('note', 'thermo.needTwo'));
    return;
  }
  // Ratio relations for each machine.
  const fromRatio = () => {
    if (r === undefined) return;
    if (e.machine === 'engine') {
      if (has(Q1)) A = r * Q1;
      else if (has(A)) Q1 = A / r;
      else if (has(Q2)) Q1 = Q2 / (1 - r);
    } else if (e.machine === 'fridge') {
      if (has(A)) Q2 = r * A;
      else if (has(Q2)) A = Q2 / r;
      else if (has(Q1)) A = Q1 / (r + 1);
    } else {
      if (has(A)) Q1 = r * A;
      else if (has(Q1)) A = Q1 / r;
      else if (has(Q2)) A = Q2 / (r - 1);
    }
  };
  const before = { Q1, Q2, A };
  fromRatio();
  if (has(Q1) && has(Q2) && !has(A)) A = Q1 - Q2;
  if (has(Q1) && has(A) && !has(Q2)) Q2 = Q1 - A;
  if (has(Q2) && has(A) && !has(Q1)) Q1 = Q2 + A;
  if (!has(Q1) || !has(Q2) || !has(A)) {
    out.issues.push(issue('impossible', 'thermo.needTwo'));
    return;
  }
  // Over-determined input must agree: Q1 = A + Q2 and the ratio.
  const close = (a: number, b: number) =>
    Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
  const ratio = e.machine === 'engine' ? A / Q1 : e.machine === 'fridge' ? Q2 / A : Q1 / A;
  if (
    !close(Q1, A + Q2) ||
    (r !== undefined && !close(ratio, r)) ||
    (has(before.Q1) && !close(before.Q1, Q1)) ||
    (has(before.A) && !close(before.A, A)) ||
    (has(before.Q2) && !close(before.Q2, Q2))
  ) {
    out.issues.push(issue('impossible', 'thermo.conflict'));
    return;
  }
  v.Q1 = Q1;
  v.Q2 = Q2;
  v.W = A;
  if (e.machine === 'engine') {
    v.eta = (100 * A) / Q1;
    ex.push(`Q_1 = A + Q_2:\\ ${f(Q1)} = ${f(A)} + ${f(Q2)}`);
    ex.push(`\\eta = \\dfrac{A}{Q_1} = \\dfrac{${f(A)}}{${f(Q1)}} = ${f(v.eta)}\\%`);
    if (Q1 <= 0 || A < 0 || Q2 < 0)
      out.issues.push(issue('impossible', 'thermo.perpetual', { q1: fmt(Q1), a: fmt(A) }));
    else if (carnot !== undefined && A / Q1 > carnot + 1e-9)
      out.issues.push(
        issue('impossible', 'thermo.overCarnot', { eta: fmt(v.eta), max: fmt(v.etaMax!) }),
      );
  } else {
    v.cop = e.machine === 'fridge' ? Q2 / A : Q1 / A;
    ex.push(`Q_1 = Q_2 + A:\\ ${f(Q1)} = ${f(Q2)} + ${f(A)}`);
    ex.push(
      e.machine === 'fridge'
        ? `k = \\dfrac{Q_2}{A} = ${f(v.cop)}`
        : `k = \\dfrac{Q_1}{A} = ${f(v.cop)}`,
    );
    if (A <= 0 || Q2 < 0) out.issues.push(issue('impossible', 'thermo.freeCold'));
    else if (v.copMax !== undefined && v.cop > v.copMax + 1e-9)
      out.issues.push(
        issue('impossible', 'thermo.overCarnotCop', { k: fmt(v.cop), max: fmt(v.copMax) }),
      );
  }
}

export function solveThermo(state: ThermoState): ThermoSolved {
  const out: ThermoSolved = { values: {}, issues: [], explain: [], path: [] };
  if (state.scene === 'process') processSolve(state, out);
  else if (state.scene === 'cycle') cycleSolve(state, out);
  else engineSolve(state, out);
  return out;
}

const near = (a: number, b: number | undefined) =>
  b !== undefined && Number.isFinite(b) && Math.abs(a - b) <= 0.005 * Math.max(Math.abs(b), 1e-9);

const pick = (v: Record<string, number | undefined>, keys: string[]) =>
  Object.fromEntries(
    keys.filter((k) => typeof v[k] === 'number' && Number.isFinite(v[k])).map((k) => [k, v[k]]),
  ) as Record<string, number>;

export const thermo: KitLab<ThermoState> = {
  code: 'thermo',
  specId: 'Ф-22',
  stateSchema: thermoStateSchema,
  limits: {},
  defaultState: () => thermoStateSchema.parse({}),
  fromPreset({ values, options }) {
    const scene = THERMO_SCENES.find((s) => s === options.scene) ?? 'process';
    const raw: Record<string, unknown> = { scene, i: options.i === 5 ? 5 : 3 };
    if (scene === 'process')
      raw.process = {
        kind: THERMO_PROCESSES.find((k) => k === options.kind) ?? 'isobaric',
        by: options.by === 'nuT' ? 'nuT' : 'pV',
        ...pick(values, ['p1', 'V1', 'T1', 'nu', 'V2', 'p2', 'T2', 'dT', 'Aon']),
      };
    else if (scene === 'cycle') raw.cycle = pick(values, ['p1', 'p2', 'V1', 'V2', 'T1']);
    else
      raw.engine = {
        machine: MACHINES.find((m) => m === options.machine) ?? 'engine',
        ideal: options.ideal === true,
        ...pick(values, ['Th', 'Tc', 'Q1', 'Q2', 'A', 'eta']),
      };
    const parsed = thermoStateSchema.safeParse(raw);
    return parsed.success ? parsed.data : thermo.defaultState();
  },
  solve(state) {
    const s = solveThermo(state);
    return { values: s.values, issues: s.issues, explain: s.explain };
  },
  asks: THERMO_ASKS,
  mistake(state, ask, answer) {
    const s = solveThermo(state);
    if (isBlocked(s.issues)) return null;
    const v = s.values;
    const right = v[ask];
    if (right === undefined || near(answer, right)) return null;
    if (
      Math.abs(right) > 1e-9 &&
      near(answer, -right) &&
      ['A', 'Aon', 'dU', 'Q', 'Qgiven', 'Q2', 'W'].includes(ask)
    )
      return 'thermoWorkSign';
    if (Math.abs(right) > 1e-9 && (near(answer, right * 1000) || near(answer, right / 1000)))
      return 'thermoUnits';
    if (state.scene === 'process') {
      const P = state.process;
      const other = state.i === 3 ? 5 : 3;
      if (ask === 'Q' && Math.abs(v.A!) > 1e-9 && near(answer, v.dU)) return 'thermoQasU';
      if (ask === 'Q' && Math.abs(v.dU!) > 1e-9 && near(answer, v.A)) return 'thermoQasA';
      if (ask === 'dU' && Math.abs(v.A!) > 1e-9 && near(answer, v.Q)) return 'thermoUasQ';
      if (['dU', 'Q', 'U1', 'U2'].includes(ask) && near(answer, (right * other) / state.i))
        return 'thermoDegrees';
      if (ask === 'Q' && P.kind === 'isobaric' && near(answer, (other / 2) * v.A! + v.A!))
        return 'thermoDegrees';
      if ((ask === 'A' || ask === 'Aon') && P.kind === 'isothermal') {
        const lin = v.V1! * P.p1 > 0 ? P.p1 * (v.V2! - v.V1!) : NaN;
        if (
          near(Math.abs(answer), Math.abs(lin)) ||
          near(Math.abs(answer), Math.abs(v.p2! * (v.V2! - v.V1!)))
        )
          return 'thermoIsoLinear';
      }
      if (ask === 'A' && P.kind === 'linear') {
        if (near(answer, P.p1 * (v.V2! - v.V1!)) || near(answer, v.p2! * (v.V2! - v.V1!)))
          return 'thermoLinearEnd';
      }
    }
    if (state.scene === 'cycle') {
      if (ask === 'etaCycle' && near(answer, (100 * v.Acycle!) / v.Q23!)) return 'thermoCycleQin';
      if (ask === 'etaCycle' && near(answer, v.etaCarnot)) return 'thermoCycleCarnot';
      if (ask === 'Qin' && near(answer, v.Q23)) return 'thermoCycleQin';
      if (ask === 'Acycle' && near(answer, state.cycle.p2 * (state.cycle.V2 - state.cycle.V1)))
        return 'thermoCycleArea';
    }
    if (state.scene === 'engine') {
      const e = state.engine;
      if ((ask === 'eta' || ask === 'etaMax') && e.Th !== undefined && e.Tc !== undefined) {
        if (near(answer, 100 * (1 - (e.Tc - 273) / (e.Th - 273)))) return 'thermoCelsius';
        if (near(answer, (100 * e.Tc) / e.Th)) return 'thermoEtaInverted';
      }
      if (ask === 'eta' && near(answer, (100 * v.Q2!) / v.Q1!)) return 'thermoEtaInverted';
      if (ask === 'eta' && near(answer, (100 * v.W!) / v.Q2!)) return 'thermoEtaQ2';
      if (ask === 'Q1' && e.machine !== 'engine' && near(answer, v.Q2! - v.W!))
        return 'thermoFridgeSign';
      if ((ask === 'copMax' || ask === 'cop') && e.Th !== undefined && e.Tc !== undefined) {
        const other = e.machine === 'fridge' ? e.Th / (e.Th - e.Tc) : e.Tc / (e.Th - e.Tc);
        if (near(answer, other)) return 'thermoPumpCop';
      }
    }
    return null;
  },
  assumptions: ['labs.kit.assumptions.thermoModel'],
};
