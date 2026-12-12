import { issue, overLimits, SUBSTANCES, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-23 «Калориметр: теплообмен и фазовые переходы» (lab specification, wave 0).
 *
 * Exact heat balance with phase changes. Every body has an enthalpy H(T) (ice at 0 °C is the
 * reference); water substance has jumps λ·m at 0 °C and L·m at 100 °C. The total enthalpy is
 * conserved (an ideal calorimeter, open, 1 atm): the final state is where ΣH(T) equals the initial
 * sum — either a temperature off the plateaus, or 0 °C with part of the ice melted, or 100 °C with
 * part of the steam left. An unknown specific heat (or the calorimeter's heat capacity) is found
 * from a measured final temperature by bisection over the same solver.
 */

export const BODY_KINDS = [
  'water',
  'ice',
  'steam',
  'aluminium',
  'copper',
  'iron',
  'lead',
  'tin',
  'brass',
  'oil',
  'other',
] as const;
export type BodyKind = (typeof BODY_KINDS)[number];
const H2O: readonly BodyKind[] = ['water', 'ice', 'steam'];
export const isH2O = (k: BodyKind) => H2O.includes(k);

export const BODY_MASS_MIN = 0.001;
export const BODY_MASS_MAX = 5;
/** Capacity of the calorimeter, m³ (10 L: the bank mixes up to 5 kg of water). */
const CAPACITY = 10e-3;
const RHO_OTHER = 7800;

const bodySchema = z.object({
  id: z.string().min(1).max(8),
  kind: z.enum(BODY_KINDS),
  m: z.number().min(BODY_MASS_MIN).max(BODY_MASS_MAX),
  t: z.number().min(-100).max(2000),
  /** Specific heat of «other» (and of oil/metals when a task gives its own); empty = unknown. */
  c: z.number().positive().max(1e5).optional(),
});
export type CalBody = z.infer<typeof bodySchema>;

const stateSchema = z.object({
  bodies: z.array(bodySchema).max(12),
  /** Heat capacity of the calorimeter, J/°C (0 — ideal). */
  calC: z.number().min(0).max(1e5).default(0),
  /** The calorimeter's own heat capacity is the unknown (found from tMeasured). */
  calUnknown: z.boolean().default(false),
  /** Initial temperature of the calorimeter; empty — that of the first liquid. */
  calT: z.number().min(-100).max(2000).optional(),
  /** Measured final temperature (inverse tasks). */
  tMeasured: z.number().min(-100).max(2000).optional(),
  cw: z.number().positive().default(4200),
  ci: z.number().positive().default(2100),
  cs: z.number().positive().default(2000),
  lambda: z.number().positive().default(3.4e5),
  L: z.number().positive().default(2.3e6),
});
export type CalorimeterState = z.infer<typeof stateSchema>;

export const CAL_LIMITS = { bodies: 6 };

/** Specific heat of a body (null: unknown). */
export function specificHeat(s: CalorimeterState, b: CalBody): number | null {
  if (b.c !== undefined) return b.c;
  switch (b.kind) {
    case 'water':
      return s.cw;
    case 'ice':
      return s.ci;
    case 'steam':
      return s.cs;
    case 'other':
      return null;
    default:
      return SUBSTANCES[b.kind].c;
  }
}

const meltOf = (k: BodyKind): number | undefined =>
  k === 'other' || k === 'oil' || k === 'brass' || isH2O(k)
    ? undefined
    : (SUBSTANCES[k] as { melt?: number }).melt;

const rhoOf = (k: BodyKind): number =>
  k === 'steam' ? 0 : k === 'other' ? RHO_OTHER : SUBSTANCES[k].rho;

/** Enthalpy of 1 kg of water substance at T in a phase (ice at 0 °C is 0). */
function hWater(s: CalorimeterState, T: number, phase: 'ice' | 'water' | 'steam'): number {
  if (phase === 'ice') return s.ci * T;
  if (phase === 'water') return s.lambda + s.cw * T;
  return s.lambda + 100 * s.cw + s.L + s.cs * (T - 100);
}
const phaseAt = (T: number): 'ice' | 'water' | 'steam' =>
  T < 0 ? 'ice' : T > 100 ? 'steam' : 'water';

export interface CalResult {
  tFinal: number;
  /** Water substance at the end, kg. */
  ice: number;
  water: number;
  steam: number;
  /** Heat received (+) or given (−) by each body and the calorimeter, J. */
  heat: { id: string; Q: number }[];
}

interface Sys {
  /** Non-water bodies and the calorimeter: total heat capacity and initial enthalpy. */
  cap: number;
  H0: number;
  mW: number;
  parts: { id: string; cap: number; t0: number; water?: { m: number; h0: number } }[];
}

function system(s: CalorimeterState, calC: number, cOf: (b: CalBody) => number): Sys {
  const parts: Sys['parts'] = [];
  let cap = 0;
  let H0 = 0;
  let mW = 0;
  for (const b of s.bodies) {
    if (isH2O(b.kind)) {
      const ph = b.kind === 'ice' ? 'ice' : b.kind === 'steam' ? 'steam' : 'water';
      const h0 = b.m * hWater(s, b.t, ph);
      mW += b.m;
      H0 += h0;
      parts.push({ id: b.id, cap: 0, t0: b.t, water: { m: b.m, h0 } });
    } else {
      const c = cOf(b);
      cap += b.m * c;
      H0 += b.m * c * b.t;
      parts.push({ id: b.id, cap: b.m * c, t0: b.t });
    }
  }
  if (calC > 0) {
    const liquid = s.bodies.find((b) => b.kind === 'water' || b.kind === 'oil') ?? s.bodies[0];
    const t0 = s.calT ?? liquid?.t ?? 20;
    cap += calC;
    H0 += calC * t0;
    parts.push({ id: 'cal', cap: calC, t0 });
  }
  return { cap, H0, mW, parts };
}

/** The final state for given capacities (null — nothing to mix). */
function balance(s: CalorimeterState, sys: Sys): CalResult | null {
  const { cap, H0, mW } = sys;
  if (cap <= 0 && mW <= 0) return null;
  const F = (T: number, ph: 'ice' | 'water' | 'steam') => cap * T + mW * hWater(s, T, ph);
  let T: number;
  let ice = 0;
  let water = 0;
  let steam = 0;
  if (mW > 0 && F(0, 'ice') <= H0 && H0 <= F(0, 'water')) {
    T = 0;
    water = (mW * (H0 - F(0, 'ice'))) / (F(0, 'water') - F(0, 'ice'));
    ice = mW - water;
  } else if (mW > 0 && F(100, 'water') <= H0 && H0 <= F(100, 'steam')) {
    T = 100;
    steam = (mW * (H0 - F(100, 'water'))) / (F(100, 'steam') - F(100, 'water'));
    water = mW - steam;
  } else {
    // Off the plateaus ΣH is continuous and increasing: bisection.
    let lo = -300;
    let hi = 3000;
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2;
      if (F(mid, phaseAt(mid)) < H0) lo = mid;
      else hi = mid;
    }
    T = (lo + hi) / 2;
    const ph = phaseAt(T);
    if (ph === 'ice') ice = mW;
    else if (ph === 'water') water = mW;
    else steam = mW;
  }
  const hEnd =
    mW > 0
      ? (ice * hWater(s, T, 'ice') +
          water * hWater(s, T, 'water') +
          steam * hWater(s, T, 'steam')) /
        mW
      : 0;
  const heat = sys.parts.map((p) => ({
    id: p.id,
    Q: p.water ? p.water.m * hEnd - p.water.h0 : p.cap * (T - p.t0),
  }));
  return { tFinal: T, ice, water, steam, heat };
}

/** Solves the mixture; `unknown` overrides an unknown specific heat or calorimeter capacity. */
export function mixCalorimeter(s: CalorimeterState, unknown?: number): CalResult | null {
  const calC = s.calUnknown ? (unknown ?? 0) : s.calC;
  return balance(
    s,
    system(s, calC, (b) => specificHeat(s, b) ?? unknown ?? 0),
  );
}

/** Which quantity is unknown: the specific heat of an «other» body or the calorimeter's C. */
export function unknownOf(s: CalorimeterState): { kind: 'c'; id: string } | { kind: 'C' } | null {
  const b = s.bodies.find((x) => specificHeat(s, x) === null);
  if (b) return { kind: 'c', id: b.id };
  return s.calUnknown ? { kind: 'C' } : null;
}

/** The unknown that makes the final temperature equal to tMeasured (bisection), or null. */
export function solveUnknown(s: CalorimeterState): number | null {
  if (s.tMeasured === undefined || !unknownOf(s)) return null;
  const f = (x: number) => (mixCalorimeter(s, x)?.tFinal ?? NaN) - s.tMeasured!;
  let lo = 0;
  let hi = 1e6;
  let flo = f(lo);
  const fhi = f(hi);
  if (!Number.isFinite(flo) || !Number.isFinite(fhi) || flo * fhi > 0) return null;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (fm === 0) return mid;
    if (fm * flo < 0) hi = mid;
    else ((lo = mid), (flo = fm));
  }
  return (lo + hi) / 2;
}

/** «Так быть не может» before mixing. */
function check(s: CalorimeterState): Issue[] {
  const out: Issue[] = [...overLimits({ bodies: s.bodies.length }, CAL_LIMITS)];
  for (const b of s.bodies) {
    if (b.kind === 'ice' && b.t > 0) out.push(issue('impossible', 'iceAbove0', { t: b.t }, b.id));
    if (b.kind === 'water' && (b.t < 0 || b.t > 100))
      out.push(issue('impossible', 'waterRange', { t: b.t }, b.id));
    if (b.kind === 'steam' && b.t < 100)
      out.push(issue('impossible', 'steamBelow100', { t: b.t }, b.id));
    const melt = meltOf(b.kind);
    if (melt !== undefined && b.t >= melt)
      out.push(issue('impossible', 'metalMolten', { t: b.t, melt }, b.id));
  }
  const volume = s.bodies.reduce((v, b) => v + (rhoOf(b.kind) ? b.m / rhoOf(b.kind) : 0), 0);
  if (volume > CAPACITY)
    out.push(
      issue('impossible', 'doesNotFit', { v: Math.round(volume * 1e4) / 10, max: CAPACITY * 1000 }),
    );
  if (s.bodies.filter((b) => specificHeat(s, b) === null).length + (s.calUnknown ? 1 : 0) > 1)
    out.push(issue('impossible', 'twoUnknowns'));
  return out;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const fmt = (x: number) => String(Number(x.toPrecision(4))).replace('.', '{,}');

const defaultBodies = (): CalBody[] => [
  { id: 'b1', kind: 'water', m: 0.2, t: 20 },
  { id: 'b2', kind: 'copper', m: 0.1, t: 100 },
];

export const calorimeter: KitLab<CalorimeterState> = {
  code: 'calorimeter',
  specId: 'Ф-23',
  stateSchema,
  limits: CAL_LIMITS,
  defaultState: () => stateSchema.parse({ bodies: defaultBodies() }),

  /**
   * Task values: body k is `m<k>`, `t<k>` and optionally `c<k>`, its kind is option `kind<k>`
   * (k = 1…6); `calC`, `calT`, `tMeasured`, `cw`, `ci`, `lambda`, `L`; option `calUnknown`.
   */
  fromPreset(p: Preset): CalorimeterState {
    const v = p.values;
    const bodies: CalBody[] = [];
    for (let k = 1; k <= 6; k++) {
      const kind = p.options[`kind${k}`];
      if (!(BODY_KINDS as readonly unknown[]).includes(kind)) continue;
      const m = v[`m${k}`];
      if (m === undefined) continue;
      bodies.push({
        id: `b${k}`,
        kind: kind as BodyKind,
        m: Math.min(BODY_MASS_MAX, Math.max(BODY_MASS_MIN, m)),
        t: v[`t${k}`] ?? (kind === 'steam' ? 100 : kind === 'ice' ? 0 : 20),
        ...(v[`c${k}`] !== undefined ? { c: v[`c${k}`] } : {}),
      });
    }
    const pick = (k: string) => (v[k] !== undefined ? { [k]: v[k] } : {});
    const parsed = stateSchema.safeParse({
      bodies: bodies.length ? bodies : defaultBodies(),
      calUnknown: p.options.calUnknown === true,
      ...pick('calC'),
      ...pick('calT'),
      ...pick('tMeasured'),
      ...pick('cw'),
      ...pick('ci'),
      ...pick('cs'),
      ...pick('lambda'),
      ...pick('L'),
    });
    return parsed.success ? parsed.data : calorimeter.defaultState();
  },

  solve(s) {
    const issues = check(s);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    if (issues.some((i) => i.kind === 'impossible')) return { values, issues, explain };

    const unk = unknownOf(s);
    let x: number | undefined;
    if (unk) {
      const found = solveUnknown(s);
      if (found === null) {
        if (s.tMeasured !== undefined)
          issues.push(issue('impossible', 'measuredUnreachable', { t: s.tMeasured }));
        return { values, issues, explain };
      }
      x = found;
      if (unk.kind === 'c') values.c = found;
      else values.C = found;
    }
    const res = mixCalorimeter(s, x);
    if (!res) return { values, issues, explain };

    values.tFinal = res.tFinal;
    const ice0 = s.bodies.filter((b) => b.kind === 'ice').reduce((a, b) => a + b.m, 0);
    const steam0 = s.bodies.filter((b) => b.kind === 'steam').reduce((a, b) => a + b.m, 0);
    if (ice0 > 0) values.melted = ice0 - res.ice;
    if (steam0 > 0) values.condensed = steam0 - res.steam;
    values.iceLeft = res.ice;
    values.steamLeft = res.steam;
    values.Q = res.heat.reduce((a, h) => a + Math.max(0, h.Q), 0);
    values.Qgiven = res.heat.reduce((a, h) => a + Math.max(0, -h.Q), 0);

    if (res.ice > 1e-9 && res.water > 1e-9)
      issues.push(issue('note', 'iceRemains', { m: r3(res.ice) }));
    if (res.steam > 1e-9 && res.water > 1e-9)
      issues.push(issue('note', 'steamRemains', { m: r3(res.steam) }));
    if (ice0 < res.ice - 1e-9) issues.push(issue('note', 'waterFroze', { m: r3(res.ice - ice0) }));

    // «Как считала модель»: the balance in words of the textbook.
    const giv = res.heat.filter((h) => h.Q < -1e-9).map((h) => h.id);
    const got = res.heat.filter((h) => h.Q > 1e-9).map((h) => h.id);
    explain.push(
      `Q_{\\text{отд}} = Q_{\\text{пол}}:\\ ${fmt(values.Qgiven)}\\ \\text{Дж} = ${fmt(values.Q)}\\ \\text{Дж}\\ (${giv.length}\\to${got.length})`,
    );
    if (res.tFinal === 0 && res.ice > 1e-9)
      explain.push(
        `t = 0\\ ^\\circ\\text{C},\\ \\text{растаяло } ${fmt(values.melted ?? 0)}\\ \\text{кг льда}`,
      );
    else if (res.tFinal === 100 && res.steam > 1e-9)
      explain.push(
        `t = 100\\ ^\\circ\\text{C},\\ \\text{осталось } ${fmt(res.steam)}\\ \\text{кг пара}`,
      );
    else explain.push(`t = ${fmt(res.tFinal)}\\ ^\\circ\\text{C}`);
    if (values.c !== undefined)
      explain.push(
        `c = \\dfrac{Q_{\\text{пол}}}{m\\,\\Delta t} = ${fmt(values.c)}\\ \\text{Дж/(кг·°C)}`,
      );
    if (values.C !== undefined) explain.push(`C_{\\text{к}} = ${fmt(values.C)}\\ \\text{Дж/°C}`);
    return { values, issues, explain };
  },

  asks: {
    tFinal: { unit: 'C', symbol: 't', digits: 1 },
    melted: { unit: 'kg', symbol: 'm_{раст}', digits: 3 },
    condensed: { unit: 'kg', symbol: 'm_{конд}', digits: 3 },
    iceLeft: { unit: 'kg', symbol: 'm_{л}', digits: 3 },
    c: { unit: 'J/kgC', symbol: 'c', digits: 0 },
    C: { unit: 'J/C', symbol: 'C', digits: 0 },
    Q: { unit: 'J', symbol: 'Q', digits: 0 },
  },

  mistake(s, ask, answer) {
    const sol = calorimeter.solve(s);
    const truth = sol.values[ask];
    const close = (x: number | undefined) =>
      x !== undefined &&
      Number.isFinite(x) &&
      Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9) + 1e-9;
    if (truth === undefined || close(truth)) return null;
    if (ask === 'tFinal') {
      const ts = s.bodies.map((b) => b.t);
      if (ts.length > 1 && close(ts.reduce((a, t) => a + t, 0) / ts.length)) return 'tempMean';
      if (s.calC > 0 && close(calorimeter.solve({ ...s, calC: 0 }).values.tFinal))
        return 'calorimeterIgnored';
      if (s.bodies.some((b) => b.kind === 'ice')) {
        // As if the ice were water at its temperature: λ forgotten.
        const asWater = mixCalorimeter({
          ...s,
          bodies: s.bodies.map((b) => (b.kind === 'ice' ? { ...b, kind: 'other', c: s.cw } : b)),
        });
        if (asWater && close(asWater.tFinal)) return 'meltIgnored';
        if (truth === 0 && answer < 0) return 'notAllMelts';
      }
    }
    if (ask === 'melted') {
      const ice0 = s.bodies.filter((b) => b.kind === 'ice').reduce((a, b) => a + b.m, 0);
      if (close(ice0)) return 'iceAllMelted';
    }
    return null;
  },

  assumptions: ['labs.kit.assumptions.calIdeal', 'labs.kit.assumptions.calPressure'],
};
