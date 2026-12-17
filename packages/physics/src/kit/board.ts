import {
  INSTRUMENTS,
  issue,
  overLimits,
  readInstrument,
  solveLinear,
  type InstrumentSpec,
  type Issue,
  type KitLab,
  type Preset,
} from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-30 «Свободная плата»: DC circuits on a grid (lab specification, ADR-0017).
 *
 * Elements sit on the edges of a grid of nodes: element k joins node a = (x, y) and node
 * b = (x + 1, y) or (x, y + 1). The circuit is solved exactly by modified nodal analysis:
 * node potentials plus a current unknown for every source and zero-resistance element.
 * Burnt lamps, blown fuses and burnt meters open the circuit, which is solved again.
 */

export const BOARD_KINDS = [
  'wire',
  'battery',
  'resistor',
  'rheostat',
  'lamp',
  'heater',
  'switch',
  'fuse',
  'ammeter',
  'voltmeter',
  'capacitor',
  'button',
  'led',
] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];

export const WIRE_MATERIALS = { copper: 0.017, aluminium: 0.028, nickelin: 0.42, nichrome: 1.1 };
export type WireMaterial = keyof typeof WIRE_MATERIALS;

/** Grid of nodes: x 0…GX−1, y 0…GY−1. */
export const BOARD_GX = 7;
export const BOARD_GY = 4;
export const BOARD_LIMITS = { elements: 30, sources: 4 };

export const BOARD_AMMETER: InstrumentSpec = {
  ...INSTRUMENTS.ammeter,
  polar: true,
  ranges: [...INSTRUMENTS.ammeter.ranges, { max: 10, division: 0.2 }],
};
export const BOARD_VOLTMETER: InstrumentSpec = {
  ...INSTRUMENTS.voltmeter,
  polar: true,
  ranges: [...INSTRUMENTS.voltmeter.ranges, { max: 50, division: 1 }, { max: 250, division: 5 }],
};
/** Resistance of a real (not ideal) ammeter and voltmeter, Ω. */
export const R_AMMETER = 0.1;
export const R_VOLTMETER = 1e4;
/** A lamp burns out above 1,5 of its rated current. */
const LAMP_BURN = 1.5;
/**
 * LED, school piecewise-linear model: no current until the forward voltage (anode − cathode)
 * reaches the threshold of its colour; above it U = U_пор + R_д·I. Reverse breakdown is not
 * modelled. Rated current 20 mA; like a lamp it burns above 1,5 of it.
 */
export const LED_VF = { red: 1.8, green: 2.1, blue: 3 } as const;
export type LedColor = keyof typeof LED_VF;
export const R_LED = 10;
export const LED_IN = 0.02;
export const ledVf = (e: BoardElement) => LED_VF[e.color ?? 'red'];

const elementSchema = z.object({
  id: z.string().min(1).max(8),
  kind: z.enum(BOARD_KINDS),
  x: z
    .number()
    .int()
    .min(0)
    .max(BOARD_GX - 1),
  y: z
    .number()
    .int()
    .min(0)
    .max(BOARD_GY - 1),
  dir: z.enum(['h', 'v']),
  /**
   * Jumper wire (kind `wire` only): its second end is node (x2, y2) anywhere on the board, not the
   * neighbouring node. `dir` is then ignored.
   */
  x2: z
    .number()
    .int()
    .min(0)
    .max(BOARD_GX - 1)
    .optional(),
  y2: z
    .number()
    .int()
    .min(0)
    .max(BOARD_GY - 1)
    .optional(),
  /** «+» at node b instead of a (sources and meters). */
  rev: z.boolean().default(false),
  /** Battery: EMF, V and internal resistance, Ω. */
  emf: z.number().min(0).max(250).optional(),
  r: z.number().min(0).max(100).optional(),
  /** Resistor, rheostat (full), Ω; allowed power, W. */
  R: z.number().min(0).max(1e6).optional(),
  pmax: z.number().positive().max(1e4).optional(),
  /** Rheostat slider 0…1. */
  pos: z.number().min(0).max(1).optional(),
  /** Lamp and heater ratings. */
  un: z.number().positive().max(1000).optional(),
  in: z.number().positive().max(100).optional(),
  pn: z.number().positive().max(1e5).optional(),
  /** Switch: closed (default) or open. Button: pressed (default: released, open). */
  closed: z.boolean().optional(),
  /** LED colour (its threshold voltage, see LED_VF). */
  color: z.enum(['red', 'green', 'blue']).optional(),
  imax: z.number().positive().max(100).optional(),
  range: z.number().int().min(0).max(3).optional(),
  ideal: z.boolean().optional(),
  material: z.enum(['ideal', 'copper', 'aluminium', 'nickelin', 'nichrome']).optional(),
  /** Wire length, m, and cross-section, mm². */
  l: z.number().positive().max(1000).optional(),
  S: z.number().positive().max(100).optional(),
  C: z.number().positive().max(1).optional(),
  /**
   * Capacitor: voltage on its plates (node a − node b), V. It changes in time while the board is
   * on (see stepBoard) and stays when the board is switched off, like a real charged capacitor.
   */
  uc: z.number().min(-1000).max(1000).optional(),
});
export type BoardElement = z.infer<typeof elementSchema>;

const stateSchema = z.object({
  elements: z.array(elementSchema).max(60),
  /** The main switch «Включить»: before it nothing flows and nothing is checked. */
  on: z.boolean().default(true),
  /** Burnt elements stay burnt until «Заменить». */
  burnt: z.array(z.string()).default([]),
});
export type BoardState = z.infer<typeof stateSchema>;

/** A jumper: a flexible wire between any two terminals (not along one edge of the grid). */
export const isJumper = (
  e: Pick<BoardElement, 'kind' | 'x2' | 'y2'>,
): e is BoardElement & { x2: number; y2: number } =>
  e.kind === 'wire' && e.x2 !== undefined && e.y2 !== undefined;
export const nodeA = (e: BoardElement) => `${e.x},${e.y}`;
export const nodeB = (e: BoardElement) =>
  isJumper(e) ? `${e.x2},${e.y2}` : e.dir === 'h' ? `${e.x + 1},${e.y}` : `${e.x},${e.y + 1}`;
export const isSource = (e: BoardElement) => e.kind === 'battery';
export const isLoad = (e: BoardElement) =>
  e.kind === 'resistor' || e.kind === 'lamp' || e.kind === 'heater' || e.kind === 'rheostat';

/** Resistance of an element: a number, 0 (ideal conductor), or null (open). */
export function resistanceOf(e: BoardElement, burnt: ReadonlySet<string>): number | null {
  if (burnt.has(e.id)) return null;
  switch (e.kind) {
    case 'wire': {
      const m = e.material ?? 'ideal';
      return m === 'ideal' ? 0 : (WIRE_MATERIALS[m] * (e.l ?? 1)) / (e.S ?? 1);
    }
    case 'resistor':
      return e.R ?? 10;
    case 'rheostat':
      return (e.R ?? 20) * (e.pos ?? 0.5);
    case 'lamp':
      return (e.un ?? 3.5) / (e.in ?? 0.28);
    case 'heater':
      return (e.un ?? 220) ** 2 / (e.pn ?? 1000);
    case 'switch':
      return e.closed === false ? null : 0;
    case 'button':
      return e.closed === true ? 0 : null;
    case 'led':
      // Conducts only when on (see solveLeds): then it is a threshold plus R_LED, not a resistance.
      return null;
    case 'fuse':
      return 0;
    case 'ammeter':
      return e.ideal === false ? R_AMMETER : 0;
    case 'voltmeter':
      return e.ideal === false ? R_VOLTMETER : null;
    case 'capacitor':
      return null;
    case 'battery':
      return e.r ?? 0;
  }
}

export interface BoardRun {
  /** Potential of every node, V. */
  V: Record<string, number>;
  /** Current through each element from a to b, A. */
  I: Record<string, number>;
  /** Elements burnt during this run (in order). */
  burnt: string[];
  /** Ideal sources in a loop: the current would be infinite. */
  infinite: boolean;
}

/**
 * One linear solve for a fixed set of open elements and LEDs that conduct (null: singular —
 * ideal loop). A capacitor is a branch Va − Vb − r·I = u: with no time step (`cap` undefined)
 * r = 0 and u = U_C, it holds its present voltage like a source; in a time step `cap` gives the
 * companion of i = C·dU/dt (see stepBoard), and its new voltage is Va − Vb.
 */
function mna(
  els: BoardElement[],
  burnt: ReadonlySet<string>,
  reg = 0,
  ledOn: ReadonlySet<string> = new Set(),
  cap?: ReadonlyMap<string, { r: number; u: number }>,
): BoardRun | null {
  const nodes = new Map<string, number>();
  const node = (k: string) => {
    if (!nodes.has(k)) nodes.set(k, nodes.size);
    return nodes.get(k)!;
  };
  for (const e of els) (node(nodeA(e)), node(nodeB(e)));
  const n = nodes.size;
  // Sources and zero-resistance conductors get a current unknown (row: Va − Vb − r·I = s·E).
  const branch: BoardElement[] = [];
  const cond: { e: BoardElement; g: number }[] = [];
  for (const e of els) {
    if (e.kind === 'led') {
      // A conducting LED: like a source of U_пор against the current, with R_LED inside.
      if (ledOn.has(e.id) && !burnt.has(e.id)) branch.push(e);
      continue;
    }
    if (e.kind === 'capacitor') {
      branch.push(e);
      continue;
    }
    const R = resistanceOf(e, burnt);
    if (R === null) continue;
    if (isSource(e) || R === 0) branch.push(e);
    else cond.push({ e, g: 1 / R });
  }
  const m = n + branch.length;
  if (m === 0) return { V: {}, I: {}, burnt: [], infinite: false };
  const A = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  const b = new Array<number>(m).fill(0);
  // Ground: node 0; a tiny conductance to ground keeps floating parts determined.
  for (let i = 0; i < n; i++) A[i]![i]! += i === 0 ? 1 : 1e-12;
  for (const { e, g } of cond) {
    const i = node(nodeA(e));
    const j = node(nodeB(e));
    A[i]![i]! += g;
    A[j]![j]! += g;
    A[i]![j]! -= g;
    A[j]![i]! -= g;
  }
  branch.forEach((e, k) => {
    const row = n + k;
    const i = node(nodeA(e));
    const j = node(nodeB(e));
    A[i]![row]! += 1;
    A[j]![row]! -= 1;
    A[row]![i]! += 1;
    A[row]![j]! -= 1;
    const led = e.kind === 'led';
    const c = e.kind === 'capacitor' ? (cap?.get(e.id) ?? { r: 0, u: e.uc ?? 0 }) : null;
    A[row]![row]! -= (isSource(e) ? (e.r ?? 0) : led ? R_LED : (c?.r ?? 0)) + reg;
    if (isSource(e)) b[row] = (e.rev ? -1 : 1) * (e.emf ?? 4.5);
    if (c) b[row] = c.u;
    // Anode at a unless rev: Va − Vb = U_пор + R_LED·I.
    if (led) b[row] = (e.rev ? -1 : 1) * ledVf(e);
  });
  const x = solveLinear(A, b, 1e-15);
  if (!x) return null;
  const V: Record<string, number> = {};
  for (const [k, i] of nodes) V[k] = x[i]!;
  const I: Record<string, number> = {};
  for (const e of els) I[e.id] = 0;
  for (const { e, g } of cond) I[e.id] = (V[nodeA(e)]! - V[nodeB(e)]!) * g;
  branch.forEach((e, k) => (I[e.id] = x[n + k]!));
  return { V, I, burnt: [], infinite: false };
}

/** Forward voltage of an LED (anode − cathode), V. */
export const ledForward = (run: BoardRun, e: BoardElement) => (e.rev ? -1 : 1) * voltage(run, e);
/** Forward current of an LED (anode → cathode), A. */
export const ledCurrent = (run: BoardRun, e: BoardElement) => (e.rev ? -1 : 1) * (run.I[e.id] ?? 0);

/**
 * Solve with LEDs: start with every LED off, switch on those whose forward voltage passes the
 * threshold and off those whose current would run backwards, until nothing changes.
 */
function solveLeds(
  els: BoardElement[],
  burnt: ReadonlySet<string>,
  reg = 0,
  cap?: ReadonlyMap<string, { r: number; u: number }>,
): BoardRun | null {
  const leds = els.filter((e) => e.kind === 'led' && !burnt.has(e.id));
  let on = new Set<string>();
  let run = mna(els, burnt, reg, on, cap);
  for (let k = 0; run && leds.length && k < 2 * leds.length + 2; k++) {
    const next = new Set<string>();
    for (const e of leds) {
      const conducts = on.has(e.id)
        ? ledCurrent(run, e) > 1e-12
        : ledForward(run, e) > ledVf(e) + 1e-9;
      if (conducts) next.add(e.id);
    }
    if (next.size === on.size && [...next].every((id) => on.has(id))) return run;
    on = next;
    run = mna(els, burnt, reg, on, cap);
  }
  return run;
}

/** Ratio of the load to the limit for elements that burn (>1 — it burns). */
function overload(e: BoardElement, I: number, U: number): number {
  switch (e.kind) {
    case 'lamp':
      return Math.abs(I) / (LAMP_BURN * (e.in ?? 0.28));
    case 'led':
      return Math.abs(I) / (LAMP_BURN * LED_IN);
    case 'fuse':
      return Math.abs(I) / (e.imax ?? 2);
    case 'ammeter': {
      const max = BOARD_AMMETER.ranges[e.range ?? 1]!.max;
      return Math.abs(I) / (BOARD_AMMETER.burnAt! * max);
    }
    case 'voltmeter': {
      const max = BOARD_VOLTMETER.ranges[e.range ?? 1]!.max;
      return Math.abs(U) / (BOARD_VOLTMETER.burnAt! * max);
    }
    default:
      return 0;
  }
}

/** Solves the board, burning overloaded elements one by one (the worst first). */
export function runBoard(s: BoardState): BoardRun {
  // A jumper with both ends in one terminal joins nothing.
  const els = s.elements.filter((e) => nodeA(e) !== nodeB(e));
  const burnt = new Set(s.burnt);
  const newly: string[] = [];
  for (let iter = 0; iter <= els.length; iter++) {
    let run = solveLeds(els, burnt);
    if (!run) {
      // A loop of ideal sources and conductors: regularise to see whether the current is finite.
      run = solveLeds(els, burnt, 1e-9);
      if (!run || Object.values(run.I).some((i) => Math.abs(i) > 1e5))
        return { V: run?.V ?? {}, I: run?.I ?? {}, burnt: newly, infinite: true };
    }
    let worst: BoardElement | null = null;
    let ratio = 1;
    for (const e of els) {
      if (burnt.has(e.id)) continue;
      const k = overload(e, run.I[e.id] ?? 0, voltage(run, e));
      if (k > ratio) ((worst = e), (ratio = k));
    }
    if (!worst) return { ...run, burnt: newly };
    burnt.add(worst.id);
    newly.push(worst.id);
  }
  return { V: {}, I: {}, burnt: newly, infinite: false };
}

export const voltage = (run: BoardRun, e: BoardElement) =>
  (run.V[nodeA(e)] ?? 0) - (run.V[nodeB(e)] ?? 0);

/** Capacitance, F (100 µF unless set). */
export const capacitance = (e: BoardElement) => e.C ?? 1e-4;

/** Longest time step of stepBoard, s. */
const MAX_STEP = 0.002;

/**
 * The board after `dt` seconds: capacitors charge or discharge (i = C·dU/dt). Steps of at most
 * 2 ms by the second-order backward formula (BDF2: i = C(3uₙ − 4uₙ₋₁ + uₙ₋₂)/2h), the first one
 * by backward Euler; both never ring, even when the step is longer than RC. Nothing burns here:
 * overloads are found by runBoard on the new state. Returns the same object when nothing has
 * changed (no capacitors, off, or settled).
 */
export function stepBoard(s: BoardState, dt: number): BoardState {
  if (!s.on || !(dt > 0) || !s.elements.some((e) => e.kind === 'capacitor')) return s;
  const els = s.elements.filter((e) => nodeA(e) !== nodeB(e));
  const burnt = new Set(s.burnt);
  const n = Math.min(1000, Math.ceil(dt / MAX_STEP));
  const h = dt / n;
  const caps = els.filter((e) => e.kind === 'capacitor');
  let u = new Map(caps.map((e) => [e.id, e.uc ?? 0]));
  let prev: Map<string, number> | null = null;
  for (let k = 0; k < n; k++) {
    const comp = new Map(
      caps.map((e) => {
        const C = capacitance(e);
        const u1 = u.get(e.id)!;
        return [
          e.id,
          prev ? { r: (2 * h) / (3 * C), u: (4 * u1 - prev.get(e.id)!) / 3 } : { r: h / C, u: u1 },
        ];
      }),
    );
    const run = solveLeds(els, burnt, 0, comp) ?? solveLeds(els, burnt, 1e-9, comp);
    if (!run) break;
    prev = u;
    u = new Map(caps.map((e) => [e.id, voltage(run, e)]));
  }
  const moved = caps.some((e) => Math.abs(u.get(e.id)! - (e.uc ?? 0)) > 1e-7);
  if (!moved) return s;
  return {
    ...s,
    elements: s.elements.map((e) =>
      u.has(e.id) ? { ...e, uc: Math.max(-1000, Math.min(1000, u.get(e.id)!)) } : e,
    ),
  };
}

/**
 * Where a capacitor is going and how fast, in the board as it is: the voltage it tends to,
 * U∞ (a − b), and the time constant τ = R·C, where R is the resistance the rest of the circuit
 * shows to it. Both come from two solves: the current is (U∞ − U_C)/R, so it changes by −ΔU/R
 * when U_C changes by ΔU. Null when the capacitor has no path to charge or discharge.
 */
export function capacitorTransient(
  s: BoardState,
  id: string,
): { tau: number; final: number } | null {
  const e = s.elements.find((x) => x.id === id);
  if (!e || e.kind !== 'capacitor') return null;
  const at = (u: number) => {
    const run = runBoard({
      ...s,
      on: true,
      elements: s.elements.map((x) => (x.id === id ? { ...x, uc: u } : x)),
    });
    return run.infinite ? null : (run.I[id] ?? 0);
  };
  const u0 = e.uc ?? 0;
  const i0 = at(u0);
  const i1 = at(u0 + 1);
  if (i0 === null || i1 === null) return null;
  const dI = i1 - i0;
  if (Math.abs(dI) < 1e-9) return null;
  const R = -1 / dI;
  return { tau: R * capacitance(e), final: u0 + i0 * R };
}

/** Time constant τ = R·C of a capacitor in the board, s (see capacitorTransient). */
export const capacitorTau = (s: BoardState, id: string) => capacitorTransient(s, id)?.tau ?? null;

/** Current out of the «+» terminal of a source, A. */
export const sourceCurrent = (run: BoardRun, e: BoardElement) =>
  (e.rev ? 1 : -1) * (run.I[e.id] ?? 0);

/** Reading of a meter with its polarity («+» at a unless rev). */
export function meterValue(run: BoardRun, e: BoardElement): number {
  const sign = e.rev ? -1 : 1;
  return e.kind === 'ammeter' ? sign * (run.I[e.id] ?? 0) : sign * voltage(run, e);
}

/** Power of an element, W (sources: given out, positive). */
export function powerOf(run: BoardRun, e: BoardElement): number {
  if (isSource(e)) {
    const I = sourceCurrent(run, e);
    return I * (e.emf ?? 4.5) - I * I * (e.r ?? 0);
  }
  return voltage(run, e) * (run.I[e.id] ?? 0);
}

/** Union-find connectivity over conducting elements. */
function connected(
  els: BoardElement[],
  burnt: ReadonlySet<string>,
  a: string,
  b: string,
  skip: string,
  asWire?: string,
): boolean {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    const p = parent.get(k) ?? k;
    if (p === k) return k;
    const r = find(p);
    parent.set(k, r);
    return r;
  };
  for (const e of els) {
    if (e.id === skip) continue;
    // An LED that is not burnt can conduct: it closes a loop (whether it lights is the solver's).
    // A released button is not a broken circuit either: it is assembled, only waiting for a press.
    // A capacitor passes current while it charges, so it closes a loop too.
    const maybe =
      (e.kind === 'led' || e.kind === 'button' || e.kind === 'capacitor') && !burnt.has(e.id);
    if (e.id !== asWire && !maybe && resistanceOf(e, burnt) === null) continue;
    parent.set(find(nodeA(e)), find(nodeB(e)));
  }
  return find(a) === find(b);
}

/** A source drives a closed loop. */
const hasLoop = (
  els: BoardElement[],
  burnt: ReadonlySet<string>,
  src: BoardElement,
  asWire?: string,
) => connected(els, burnt, nodeA(src), nodeB(src), src.id, asWire);

const r3 = (x: number) => Math.round(x * 1000) / 1000;

function check(s: BoardState): Issue[] {
  const sources = s.elements.filter(isSource).length;
  const out: Issue[] = [...overLimits({ elements: s.elements.length, sources }, BOARD_LIMITS)];
  const seen = new Set<string>();
  for (const e of s.elements) {
    // Jumpers join any two terminals; several may run between the same ones.
    if (isJumper(e)) continue;
    if (e.dir === 'h' ? e.x >= BOARD_GX - 1 : e.y >= BOARD_GY - 1)
      out.push(issue('impossible', 'offBoard', {}, e.id));
    const key = `${e.x},${e.y},${e.dir}`;
    if (seen.has(key)) out.push(issue('impossible', 'twoOnePlace', {}, e.id));
    seen.add(key);
  }
  return out;
}

/** Elements in task order: loads (R₁, R₂…), meters and sources by their position in the list. */
const loads = (s: BoardState) => s.elements.filter(isLoad);

export const board: KitLab<BoardState> = {
  code: 'board',
  specId: 'Ф-30',
  stateSchema,
  limits: BOARD_LIMITS,
  defaultState: () => boardPreset('series', 4.5, 0, [10, 5], true),

  /**
   * Task values: `E` (EMF or the given voltage), `r`, loads `R1`…`R4`; option `scheme`
   * (`series` | `parallel`). The board gets an ammeter in the main line and a voltmeter on the
   * source.
   */
  fromPreset(p: Preset): BoardState {
    const v = p.values;
    const Rs = [1, 2, 3, 4].map((k) => v[`R${k}`]).filter((x): x is number => x !== undefined);
    const scheme = p.options.scheme === 'parallel' ? 'parallel' : 'series';
    const st = boardPreset(scheme, v.E ?? 12, v.r ?? 0, Rs.length ? Rs : [10], true);
    const parsed = stateSchema.safeParse(st);
    return parsed.success ? parsed.data : board.defaultState();
  },

  solve(s) {
    const issues = check(s);
    const values: Record<string, number> = {};
    const explain: string[] = [];
    if (issues.some((i) => i.kind === 'impossible') || !s.on) return { values, issues, explain };

    const run = runBoard(s);
    if (run.infinite) {
      issues.push(issue('impossible', 'infiniteCurrent'));
      return { values, issues, explain };
    }
    const burnt = new Set([...s.burnt, ...run.burnt]);
    const byId = new Map(s.elements.map((e) => [e.id, e]));
    for (const id of run.burnt) {
      const e = byId.get(id)!;
      if (e.kind === 'lamp') issues.push(issue('accident', 'lampBurnt', {}, id));
      else if (e.kind === 'led') issues.push(issue('accident', 'ledBurnt', {}, id));
      else if (e.kind === 'fuse')
        issues.push(issue('accident', 'fuseBlown', { max: e.imax ?? 2 }, id));
      else if (e.kind === 'ammeter') issues.push(issue('accident', 'ammeterBurnt', {}, id));
      else issues.push(issue('accident', 'voltmeterBurnt', {}, id));
    }
    for (const id of s.burnt) if (byId.has(id)) issues.push(issue('note', 'burntElement', {}, id));
    for (const e of s.elements) {
      if (burnt.has(e.id)) continue;
      const I = run.I[e.id] ?? 0;
      if (isSource(e)) {
        const r = e.r ?? 0;
        const Iout = sourceCurrent(run, e);
        if (r > 0 && Math.abs(Iout) > 0.9 * ((e.emf ?? 4.5) / r))
          issues.push(issue('accident', 'shortCircuit', { I: r3(Math.abs(Iout)) }, e.id));
      }
      if (e.pmax !== undefined && isLoad(e)) {
        const P = Math.abs(powerOf(run, e));
        if (P > e.pmax)
          issues.push(issue('accident', 'overheated', { P: r3(P), max: e.pmax }, e.id));
      }
      if (e.kind === 'ammeter' || e.kind === 'voltmeter') {
        const spec = e.kind === 'ammeter' ? BOARD_AMMETER : BOARD_VOLTMETER;
        const rd = readInstrument(spec, meterValue(run, e), e.range ?? 1);
        if (rd.overflow) issues.push(issue('note', 'meterOverflow', {}, e.id));
        if (rd.reversed) issues.push(issue('note', 'meterReversed', {}, e.id));
      }
      if (e.kind === 'led' && ledForward(run, e) < -0.1)
        issues.push(issue('note', 'ledReversed', {}, e.id));
      if (
        e.kind === 'lamp' &&
        Math.abs(I) > (e.in ?? 0.28) * 1.05 &&
        Math.abs(I) <= LAMP_BURN * (e.in ?? 0.28)
      )
        issues.push(issue('note', 'lampOverRated', { k: r3(Math.abs(I) / (e.in ?? 0.28)) }, e.id));
    }
    const srcs = s.elements.filter(isSource);
    // A capacitor discharging through its own loop is a current too, without the source.
    const capFlows = s.elements.some(
      (e) => e.kind === 'capacitor' && Math.abs(run.I[e.id] ?? 0) > 1e-9,
    );
    if (srcs.length && !capFlows && srcs.every((src) => !hasLoop(s.elements, burnt, src)))
      issues.push(issue('note', 'openCircuit'));
    for (const vm of s.elements.filter((e) => e.kind === 'voltmeter' && !burnt.has(e.id)))
      if (
        srcs.some(
          (src) => !hasLoop(s.elements, burnt, src) && hasLoop(s.elements, burnt, src, vm.id),
        )
      )
        issues.push(issue('note', 'voltmeterSeries', {}, vm.id));

    // Source 1 and the loads in their order.
    const src = srcs[0];
    if (src && !burnt.has(src.id)) {
      const I = sourceCurrent(run, src);
      const U = (src.rev ? -1 : 1) * voltage(run, src);
      values.I = I;
      values.U = U;
      if (Math.abs(I) > 1e-12) values.R = U / I;
      if ((src.emf ?? 0) > 0) values.eta = (100 * U) / (src.emf ?? 4.5);
    }
    values.P = s.elements
      .filter((e) => !isSource(e) && !burnt.has(e.id))
      .reduce((a, e) => a + Math.max(0, powerOf(run, e)), 0);
    loads(s).forEach((e, k) => {
      if (k >= 4) return;
      values[`I${k + 1}`] = Math.abs(run.I[e.id] ?? 0);
      values[`U${k + 1}`] = Math.abs(voltage(run, e));
      values[`P${k + 1}`] = Math.abs(powerOf(run, e));
    });
    const am = s.elements.find((e) => e.kind === 'ammeter' && !burnt.has(e.id));
    if (am) values.A = meterValue(run, am);
    const vm = s.elements.find((e) => e.kind === 'voltmeter' && !burnt.has(e.id));
    if (vm) values.V = meterValue(run, vm);

    const fmt = (x: number) => String(Number(x.toPrecision(4))).replace('.', '{,}');
    if (src && values.I !== undefined) {
      explain.push(
        `I = \\dfrac{\\varepsilon}{R + r} = \\dfrac{${fmt(src.emf ?? 4.5)}}{${fmt(values.R ?? 0)} + ${fmt(src.r ?? 0)}} = ${fmt(values.I)}\\ \\text{А}`,
      );
      explain.push(`U = \\varepsilon - Ir = ${fmt(values.U ?? 0)}\\ \\text{В}`);
    }
    const Psrc = srcs.reduce(
      (a, e) => a + (burnt.has(e.id) ? 0 : (e.emf ?? 4.5) * sourceCurrent(run, e)),
      0,
    );
    const caps = s.elements.filter((e) => e.kind === 'capacitor');
    // While a capacitor charges, part of the energy goes into its electric field.
    if (srcs.length)
      explain.push(
        `\\textstyle\\sum \\varepsilon I = ${fmt(Psrc)}\\ \\text{Вт} = \\sum I^2R${caps.length ? ' + \\sum U_C I_C' : ''}`,
      );
    const cap = caps[0];
    if (cap) {
      const U = Math.abs(cap.uc ?? 0);
      const C = capacitance(cap);
      values.UC = U;
      values.q = C * U;
      explain.push(
        `q = CU_C = ${fmt(C)}\\ \\text{Ф} \\cdot ${fmt(U)}\\ \\text{В} = ${fmt(C * U)}\\ \\text{Кл},\\quad W = \\dfrac{CU_C^2}{2} = ${fmt((C * U * U) / 2)}\\ \\text{Дж}`,
      );
    }
    return { values, issues, explain };
  },

  asks: {
    R: { unit: 'Ohm', symbol: 'R', digits: 3 },
    I: { unit: 'A', symbol: 'I', digits: 3 },
    U: { unit: 'V', symbol: 'U', digits: 3 },
    P: { unit: 'W', symbol: 'P', digits: 3 },
    eta: { unit: '%', symbol: 'η', digits: 1 },
    A: { unit: 'A', symbol: 'I_A', digits: 3 },
    V: { unit: 'V', symbol: 'U_V', digits: 3 },
    I1: { unit: 'A', symbol: 'I_1', digits: 3 },
    I2: { unit: 'A', symbol: 'I_2', digits: 3 },
    I3: { unit: 'A', symbol: 'I_3', digits: 3 },
    U1: { unit: 'V', symbol: 'U_1', digits: 3 },
    U2: { unit: 'V', symbol: 'U_2', digits: 3 },
    U3: { unit: 'V', symbol: 'U_3', digits: 3 },
    P1: { unit: 'W', symbol: 'P_1', digits: 3 },
    P2: { unit: 'W', symbol: 'P_2', digits: 3 },
  },

  mistake(s, ask, answer) {
    const sol = board.solve(s);
    const truth = sol.values[ask];
    const close = (x: number | undefined) =>
      x !== undefined &&
      Number.isFinite(x) &&
      Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9) + 1e-9;
    if (truth === undefined || close(truth)) return null;
    const Rs = loads(s).map((e) => resistanceOf(e, new Set()) ?? 0);
    const sum = Rs.reduce((a, r) => a + r, 0);
    const par = 1 / Rs.reduce((a, r) => a + (r > 0 ? 1 / r : 0), 0);
    const src = s.elements.find(isSource);
    const E = src?.emf ?? 0;
    const r = src?.r ?? 0;
    const Rext = sol.values.R;
    if (ask === 'R') {
      if (Rs.length > 1 && close(sum)) return 'seriesForParallel';
      if (Rs.length > 1 && close(par)) return 'parallelForSeries';
    }
    if (ask === 'I' || ask === 'A') {
      if (r > 0 && Rext && close(E / Rext)) return 'noInternal';
      if (Rext && (close(E * Rext) || close(Rext / E))) return 'ohmInverted';
      if (Rs.length > 1 && (close(E / (sum + r)) || close(E / (par + r)))) return 'wrongConnection';
    }
    if ((ask === 'U' || ask === 'V') && r > 0 && close(E)) return 'emfForTerminal';
    if (ask === 'eta' && Rext !== undefined && close((100 * r) / (Rext + r))) return 'etaInverted';
    return null;
  },

  assumptions: [
    'labs.kit.assumptions.boardIdeal',
    'labs.kit.assumptions.boardDc',
    'labs.kit.assumptions.boardLed',
  ],
};

/**
 * A ready board: voltmeter on the source, ammeter in the main line, loads in series along the
 * top or in parallel between the rails (up to 4 loads).
 */
export function boardPreset(
  scheme: 'series' | 'parallel',
  E: number,
  r: number,
  Rs: number[],
  on: boolean,
): BoardState {
  const els: BoardElement[] = [];
  let k = 0;
  const add = (e: Omit<BoardElement, 'id' | 'rev'> & { rev?: boolean }) =>
    els.push({ rev: false, ...e, id: `e${++k}` });
  const wire = (x: number, y: number, dir: 'h' | 'v') => add({ kind: 'wire', x, y, dir });
  const n = Math.min(4, Math.max(1, Rs.length));
  add({ kind: 'battery', x: 1, y: 1, dir: 'v', emf: E, r });
  add({ kind: 'voltmeter', x: 0, y: 1, dir: 'v', range: bestOf(BOARD_VOLTMETER, E) });
  wire(0, 1, 'h');
  wire(0, 2, 'h');
  const loadAt = (R: number, x: number, y: number, dir: 'h' | 'v') =>
    add({ kind: 'resistor', x, y, dir, R });
  if (scheme === 'series') {
    const end = Math.max(2, n + 1);
    for (let i = 0; i < end - 1; i++)
      if (i < n) loadAt(Rs[i]!, 1 + i, 0, 'h');
      else wire(1 + i, 0, 'h');
    wire(end, 0, 'v');
    wire(end, 1, 'v');
    for (let x = 1; x < end; x++) wire(x, 2, 'h');
  } else {
    for (let i = 0; i < n; i++) {
      wire(1 + i, 0, 'h');
      loadAt(Rs[i]!, 2 + i, 0, 'v');
      wire(2 + i, 1, 'v');
      wire(1 + i, 2, 'h');
    }
  }
  // The ammeter's «+» faces the source's «+».
  const est =
    Math.abs(E) /
    Math.max(
      1e-6,
      r +
        (scheme === 'series'
          ? Rs.reduce((a, x) => a + x, 0)
          : 1 / Rs.reduce((a, x) => a + 1 / x, 0)),
    );
  add({ kind: 'ammeter', x: 1, y: 0, dir: 'v', rev: true, range: bestOf(BOARD_AMMETER, est) });
  return { elements: els, on, burnt: [] };
}

function bestOf(spec: InstrumentSpec, v: number): number {
  const i = spec.ranges.findIndex((r) => Math.abs(v) <= r.max);
  return i < 0 ? spec.ranges.length - 1 : i;
}
