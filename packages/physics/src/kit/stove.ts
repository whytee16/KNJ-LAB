import { issue, SUBSTANCES, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-24 «Печь и нагреватель» (lab specification, ADR-0017): a heater or a fuel burner warms a
 * substance in a pot or a crucible through all its phases. Heat arrives at a constant rate
 * η·P (or η·q·m_т / τ_горения); the temperature grows piecewise with plateaus at melting and
 * boiling. Exact: every stage is a closed formula.
 */

export const FUELS = {
  wood: 1.0e7,
  coal: 2.7e7,
  gas: 4.4e7,
  petrol: 4.6e7,
  kerosene: 4.6e7,
  alcohol: 2.7e7,
} as const;
export type FuelKind = keyof typeof FUELS | 'other';

export const STOVE_CONTENTS = [
  'water',
  'ice',
  'tin',
  'lead',
  'aluminium',
  'copper',
  'iron',
] as const;
export type StoveContent = (typeof STOVE_CONTENTS)[number];
export const STOVE_VESSELS = ['none', 'aluminium', 'iron'] as const;
export type StoveVessel = (typeof STOVE_VESSELS)[number];
export const STOVE_TARGETS = ['none', 'temp', 'melt', 'boil'] as const;
export type StoveTarget = (typeof STOVE_TARGETS)[number];

type Metal = 'tin' | 'lead' | 'aluminium' | 'copper' | 'iron';
const isMetal = (c: StoveContent): c is Metal => c !== 'water' && c !== 'ice';

const stateSchema = z.object({
  heat: z.enum(['electric', 'fuel']).default('electric'),
  /** Electric heater power, W, and heating time, s. */
  P: z.number().min(0).max(1e7).default(1000),
  time: z.number().min(0).max(1e6).default(1200),
  fuel: z.enum(['wood', 'coal', 'gas', 'petrol', 'kerosene', 'alcohol', 'other']).default('gas'),
  /** Specific heat of combustion, J/kg (for «other» or to override the table). */
  q: z.number().positive().max(1e9).optional(),
  /** Fuel mass, kg, and the time it burns, s. */
  mf: z.number().min(0).max(1e4).default(0.02),
  tBurn: z.number().positive().max(1e6).default(600),
  /** Efficiency 0…1. */
  eta: z.number().min(0.01).max(1).default(1),
  /** The efficiency is the unknown: found from the target being reached exactly at the end. */
  etaUnknown: z.boolean().default(false),
  vessel: z.enum(STOVE_VESSELS).default('aluminium'),
  mv: z.number().min(0).max(100).default(0.3),
  content: z.enum(STOVE_CONTENTS).default('ice'),
  m: z.number().min(0.001).max(1e5).default(0.5),
  t0: z.number().min(-100).max(2000).default(-20),
  target: z.enum(STOVE_TARGETS).default('none'),
  tTarget: z.number().min(-100).max(3000).optional(),
  cw: z.number().positive().default(4200),
  ci: z.number().positive().default(2100),
  lambda: z.number().positive().default(3.4e5),
  L: z.number().positive().default(2.3e6),
  /** Metal content: specific heat and heat of fusion (table by default). */
  c: z.number().positive().max(1e5).optional(),
  lm: z.number().positive().max(1e7).optional(),
});
export type StoveState = z.infer<typeof stateSchema>;

export type StageKind = 'heatIce' | 'melt' | 'heatWater' | 'boil' | 'heatSolid' | 'heatLiquid';
export interface Stage {
  kind: StageKind;
  /** Temperature at the start and the end of the stage, °C. */
  T0: number;
  T1: number;
  /** Heat the stage takes, J (Infinity for the last open stage). */
  Q: number;
}

export const fuelHeat = (s: StoveState) => s.q ?? (s.fuel === 'other' ? 0 : FUELS[s.fuel]);
/** Heat delivered to the pot per second, W. */
export const powerIn = (s: StoveState) =>
  s.heat === 'electric' ? s.eta * s.P : (s.eta * fuelHeat(s) * s.mf) / s.tBurn;
/** How long the heat flows, s. */
export const heatingTime = (s: StoveState) => (s.heat === 'electric' ? s.time : s.tBurn);

const meltOf = (k: Metal) => SUBSTANCES[k].melt;
const vesselC = (s: StoveState) => (s.vessel === 'none' ? 0 : SUBSTANCES[s.vessel].c * s.mv);
const vesselMelt = (s: StoveState) => (s.vessel === 'none' ? Infinity : SUBSTANCES[s.vessel].melt);

/** The stages from the start state; the pot heats together with the content. */
export function stages(s: StoveState): Stage[] {
  const Cv = vesselC(s);
  const out: Stage[] = [];
  if (!isMetal(s.content)) {
    let T = s.t0;
    if (s.content === 'ice') {
      if (T < 0) out.push({ kind: 'heatIce', T0: T, T1: 0, Q: (s.m * s.ci + Cv) * -T });
      out.push({ kind: 'melt', T0: 0, T1: 0, Q: s.m * s.lambda });
      T = 0;
    }
    out.push({ kind: 'heatWater', T0: T, T1: 100, Q: (s.m * s.cw + Cv) * (100 - T) });
    out.push({ kind: 'boil', T0: 100, T1: 100, Q: s.m * s.L });
  } else {
    const c = s.c ?? SUBSTANCES[s.content].c;
    const lm = s.lm ?? SUBSTANCES[s.content].lambda;
    const melt = meltOf(s.content);
    out.push({ kind: 'heatSolid', T0: s.t0, T1: melt, Q: (s.m * c + Cv) * (melt - s.t0) });
    out.push({ kind: 'melt', T0: melt, T1: melt, Q: s.m * lm });
    out.push({ kind: 'heatLiquid', T0: melt, T1: Infinity, Q: Infinity });
  }
  // The pot melts first: the heating stops there.
  const Tv = vesselMelt(s);
  const cut: Stage[] = [];
  for (const st of out) {
    if (st.T0 >= Tv) break;
    if (st.T1 > Tv) {
      const share = (Tv - st.T0) / (st.T1 - st.T0);
      cut.push({
        ...st,
        T1: Tv,
        Q: Number.isFinite(st.Q) ? st.Q * share : capacity(s) * (Tv - st.T0),
      });
      break;
    }
    cut.push(st);
  }
  return cut;
}

/** Heat capacity of the content and the pot in a heating stage, J/°C. */
function capacity(s: StoveState): number {
  const c = isMetal(s.content) ? (s.c ?? SUBSTANCES[s.content].c) : s.cw;
  return s.m * c + vesselC(s);
}

export interface StovePoint {
  T: number;
  stage: StageKind | 'stopped';
  /** Molten (or melted ice) and boiled-off mass, kg. */
  melted: number;
  boiled: number;
}

/** State after the content got heat Q, J. */
export function stoveAt(s: StoveState, Q: number, list = stages(s)): StovePoint {
  let rest = Q;
  let melted = 0;
  let boiled = 0;
  for (const st of list) {
    if (rest <= st.Q) {
      const k = st.Q > 0 && Number.isFinite(st.Q) ? rest / st.Q : 0;
      const T =
        st.T1 === st.T0
          ? st.T0
          : Number.isFinite(st.Q)
            ? st.T0 + (st.T1 - st.T0) * k
            : st.T0 + rest / capacity(s);
      if (st.kind === 'melt') melted = s.m * k;
      if (st.kind === 'boil') boiled = s.m * k;
      return { T, stage: st.kind, melted, boiled };
    }
    rest -= st.Q;
    if (st.kind === 'melt') melted = s.m;
    if (st.kind === 'boil') boiled = s.m;
  }
  const last = list[list.length - 1];
  return { T: last?.T1 ?? s.t0, stage: 'stopped', melted, boiled };
}

/** Heat from the start to the target (null: no target or unreachable). */
export function heatToTarget(s: StoveState, list = stages(s)): number | null {
  let Q = 0;
  for (const st of list) {
    if (s.target === 'temp' && s.tTarget !== undefined && st.T1 >= s.tTarget && st.T1 > st.T0)
      return (
        Q +
        (Number.isFinite(st.Q)
          ? (st.Q * (s.tTarget - st.T0)) / (st.T1 - st.T0)
          : capacity(s) * (s.tTarget - st.T0))
      );
    if (s.target === 'temp' && s.tTarget !== undefined && st.T0 === st.T1 && st.T0 >= s.tTarget)
      return Q;
    Q += st.Q;
    if (s.target === 'melt' && st.kind === 'melt') return Q;
    if (s.target === 'boil' && st.kind === 'boil') return Q;
  }
  return null;
}

function check(s: StoveState): Issue[] {
  const out: Issue[] = [];
  if (s.content === 'ice' && s.t0 > 0) out.push(issue('impossible', 'iceAbove0', { t: s.t0 }));
  if (s.content === 'water' && (s.t0 < 0 || s.t0 > 100))
    out.push(issue('impossible', 'waterRange', { t: s.t0 }));
  if (isMetal(s.content) && s.t0 > meltOf(s.content))
    out.push(issue('impossible', 'metalMolten', { t: s.t0, melt: meltOf(s.content) }));
  if (s.t0 >= vesselMelt(s))
    out.push(issue('impossible', 'vesselMolten', { t: s.t0, melt: vesselMelt(s) }));
  if (s.target === 'temp' && s.tTarget !== undefined && s.tTarget < s.t0)
    out.push(issue('impossible', 'targetBelow', { t: s.tTarget, t0: s.t0 }));
  if (s.target === 'melt' && s.content === 'water') out.push(issue('impossible', 'nothingToMelt'));
  if (s.target === 'boil' && isMetal(s.content)) out.push(issue('impossible', 'metalBoil'));
  return out;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const fmt = (x: number) => String(Number(x.toPrecision(4))).replace('.', '{,}');

export const stove: KitLab<StoveState> = {
  code: 'stove',
  specId: 'Ф-24',
  stateSchema,
  limits: {},
  /** Free mode (and an empty saved state): ice at −20 °C in an aluminium pot boils partly. */
  defaultState: () => stateSchema.parse({}),

  /**
   * Task values: `P`, `time`, `mf`, `tBurn`, `q`, `eta` (0…1), `m`, `t0`, `tTarget`, `mv`, `cw`,
   * `ci`, `lambda`, `L`, `c`, `lm`; options `heat`, `fuel`, `content`, `vessel` (none by default
   * in tasks), `target`, `etaUnknown`.
   */
  fromPreset(p: Preset): StoveState {
    const v = p.values;
    const o = p.options;
    const pick = (keys: string[]) =>
      Object.fromEntries(keys.filter((k) => v[k] !== undefined).map((k) => [k, v[k]]));
    // Tasks start from 1 kg of water at 20 °C heated for 10 min, without a pot.
    const parsed = stateSchema.safeParse({
      content: 'water',
      m: 1,
      t0: 20,
      time: 600,
      vessel: 'none',
      mv: 0,
      ...pick([
        'P',
        'time',
        'mf',
        'tBurn',
        'q',
        'eta',
        'm',
        't0',
        'tTarget',
        'mv',
        'cw',
        'ci',
        'lambda',
        'L',
        'c',
        'lm',
      ]),
      ...(typeof o.heat === 'string' ? { heat: o.heat } : {}),
      ...(typeof o.fuel === 'string' ? { fuel: o.fuel } : {}),
      ...(typeof o.content === 'string' ? { content: o.content } : {}),
      ...(typeof o.vessel === 'string' ? { vessel: o.vessel } : {}),
      ...(typeof o.target === 'string' ? { target: o.target } : {}),
      etaUnknown: o.etaUnknown === true,
    });
    return parsed.success ? parsed.data : stove.defaultState();
  },

  solve(s) {
    const issues = check(s);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    if (issues.some((i) => i.kind === 'impossible')) return { values, issues, explain };

    const list = stages(s);
    const Qneed = s.target === 'none' ? null : heatToTarget(s, list);
    if (s.target !== 'none' && Qneed === null) {
      issues.push(issue('impossible', 'targetUnreachable'));
      return { values, issues, explain };
    }
    const time = heatingTime(s);
    // Unknown efficiency: the target is reached exactly when the heating ends.
    const supplied = s.heat === 'electric' ? s.P * time : fuelHeat(s) * s.mf;
    const eta = s.etaUnknown && Qneed !== null ? Qneed / supplied : s.eta;
    if (s.etaUnknown && Qneed !== null) {
      if (!(eta > 0) || eta > 1) {
        issues.push(issue('impossible', 'etaOver100', { eta: r3(eta * 100) }));
        return { values, issues, explain };
      }
      values.eta = 100 * eta;
    }
    const st = { ...s, eta };
    const Pin = powerIn(st);
    if (Pin <= 0) issues.push(issue('note', 'noHeat'));
    const total = list.reduce((a, x) => a + x.Q, 0);
    const Qgot = Math.min(Pin * time, total);
    const end = stoveAt(st, Qgot, list);
    values.tEnd = end.T;
    values.Q = Qgot;
    values.melted = end.melted;
    values.boiled = end.boiled;
    values.waterLeft = s.content === 'water' || s.content === 'ice' ? s.m - end.boiled : 0;
    if (Qneed !== null) {
      values.Qneed = Qneed;
      if (Pin > 0) values.tau = Qneed / Pin;
      if (s.heat === 'fuel' && fuelHeat(s) > 0) values.mFuel = Qneed / (eta * fuelHeat(s));
    }

    if (Pin * time > total * (1 + 1e-9)) {
      const last = list[list.length - 1]!;
      if (last.kind === 'boil') issues.push(issue('accident', 'boiledDry'));
      else issues.push(issue('accident', 'vesselMelts', { melt: vesselMelt(s) }));
    } else if (Qneed !== null && Pin * time < Qneed * (1 - 1e-9) && !s.etaUnknown) {
      issues.push(issue('note', 'targetNotReached', { t: r3(end.T) }));
    }
    if (end.melted > 0 && end.melted < s.m - 1e-9 && end.stage === 'melt')
      issues.push(issue('note', 'meltingNow', { m: r3(end.melted) }));
    if (end.boiled > 0 && end.boiled < s.m - 1e-9 && end.stage === 'boil')
      issues.push(issue('note', 'boilingNow', { m: r3(end.boiled) }));

    explain.push(
      s.heat === 'electric'
        ? `P_{\\text{пол}} = \\eta P = ${fmt(Pin)}\\ \\text{Вт}`
        : `P_{\\text{пол}} = \\dfrac{\\eta q m_{\\text{т}}}{\\tau} = ${fmt(Pin)}\\ \\text{Вт}`,
    );
    for (const x of list) {
      if (!Number.isFinite(x.Q)) break;
      explain.push(`\\text{${STAGE_TEX[x.kind]}}: Q = ${fmt(x.Q)}\\ \\text{Дж}`);
    }
    if (Qneed !== null) explain.push(`Q = ${fmt(Qneed)}\\ \\text{Дж}`);
    if (values.tau !== undefined)
      explain.push(`\\tau = \\dfrac{Q}{\\eta P} = ${fmt(values.tau)}\\ \\text{с}`);
    return { values, issues, explain };
  },

  asks: {
    tEnd: { unit: 'C', symbol: 't', digits: 1 },
    Q: { unit: 'J', symbol: 'Q', digits: 0 },
    Qneed: { unit: 'J', symbol: 'Q', digits: 0 },
    tau: { unit: 's', symbol: 'τ', digits: 1 },
    mFuel: { unit: 'kg', symbol: 'm_т', digits: 4 },
    eta: { unit: '%', symbol: 'η', digits: 1 },
    melted: { unit: 'kg', symbol: 'm_{раст}', digits: 3 },
    boiled: { unit: 'kg', symbol: 'm_{пар}', digits: 3 },
    waterLeft: { unit: 'kg', symbol: 'm', digits: 3 },
  },

  mistake(s, ask, answer) {
    const sol = stove.solve(s);
    const truth = sol.values[ask];
    const close = (x: number | undefined) =>
      x !== undefined &&
      Number.isFinite(x) &&
      Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9) + 1e-9;
    if (truth === undefined || close(truth)) return null;
    const eta = s.etaUnknown ? (sol.values.eta ?? 100) / 100 : s.eta;
    const list = stages(s);
    const Qn = sol.values.Qneed;
    if (Qn === undefined) return null;
    // Heat with only the sensible (or only the latent) stages up to the target.
    const upTo = (keep: (k: StageKind) => boolean) => {
      let q = 0;
      let rest = Qn;
      for (const st of list) {
        const take = Math.min(rest, st.Q);
        if (keep(st.kind)) q += take;
        rest -= take;
        if (rest <= 0) break;
      }
      return q;
    };
    const latent = (k: StageKind) => k === 'melt' || k === 'boil';
    const QnoLatent = upTo((k) => !latent(k));
    const QnoHeating = upTo(latent);
    const QnoVessel = heatToTarget({ ...s, vessel: 'none' }) ?? Qn;
    const scale = ask === 'Qneed' ? 1 : truth / Qn;
    if (ask === 'tau' || ask === 'mFuel') {
      if (eta < 1 && close(truth * eta)) return 'etaIgnored';
      if (eta < 1 && close(truth * eta * eta)) return 'etaTwice';
    }
    if (ask === 'eta' && close(10000 / truth)) return 'etaUpsideDown';
    if (ask === 'Qneed' || ask === 'tau' || ask === 'mFuel') {
      if (QnoLatent > 0 && QnoLatent < Qn && close(QnoLatent * scale)) return 'latentIgnored';
      if (QnoHeating > 0 && QnoHeating < Qn && close(QnoHeating * scale)) return 'heatingIgnored';
      if (QnoVessel < Qn && close(QnoVessel * scale)) return 'vesselIgnored';
    }
    return null;
  },

  assumptions: ['labs.kit.assumptions.stoveRate', 'labs.kit.assumptions.calPressure'],
};

const STAGE_TEX: Record<StageKind, string> = {
  heatIce: 'нагрев льда',
  melt: 'плавление',
  heatWater: 'нагрев воды',
  boil: 'кипение',
  heatSolid: 'нагрев металла',
  heatLiquid: 'нагрев расплава',
};
