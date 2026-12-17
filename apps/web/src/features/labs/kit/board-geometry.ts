import {
  BOARD_GX,
  BOARD_GY,
  isJumper,
  isSource,
  LED_IN,
  ledCurrent,
  powerOf,
  runBoard,
  sourceCurrent,
  type BoardElement,
  type BoardKind,
  type BoardRun,
  type BoardState,
} from '@knj/physics';

/**
 * Geometry of the 3D circuit studio over the Ф-30 board (ADR-0017): where nodes, edges and
 * slots are in the scene, and small derived facts for the studio panels. Drawing only: every
 * current, voltage and power comes from the board model (`runBoard`).
 */

/** Scene units between two neighbouring nodes. */
export const EDGE = 1.8;
/** Top face of the board plate. */
export const TOP = 0.3;
/** Height of the terminals where leads and wires meet a node. */
export const LEAD_Y = TOP + 0.3;

export type Slot = { x: number; y: number; dir: 'h' | 'v' };
export type V3 = [number, number, number];

/** Node (x, y) in the scene: the diagram's «up» goes away from the viewer. */
export const nodeAt = (x: number, y: number, h = TOP): V3 => [
  (x - (BOARD_GX - 1) / 2) * EDGE,
  h,
  ((BOARD_GY - 1) / 2 - y) * EDGE,
];

/** A slot, or an element that may be a jumper (second end at any node x2, y2). */
type Placed = Slot & { x2?: number; y2?: number };

/** Ends of an edge (or of a jumper): node a and node b. */
export const edgeEnds = (s: Placed, h = TOP): [V3, V3] => [
  nodeAt(s.x, s.y, h),
  s.x2 !== undefined && s.y2 !== undefined
    ? nodeAt(s.x2, s.y2, h)
    : s.dir === 'h'
      ? nodeAt(s.x + 1, s.y, h)
      : nodeAt(s.x, s.y + 1, h),
];

/**
 * A jumper's flexible wire from terminal a to terminal b: a smooth arch over the board, higher
 * for a longer wire, so it clears the parts standing on the edges below it.
 */
export function jumperPath(a: V3, b: V3, n = 24): V3[] {
  const d = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const lift = 0.45 + 0.16 * d;
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // Rises steeply from the terminal, flattens on top (a sine arch rather than a parabola).
    const up = Math.sin(Math.PI * t) ** 0.6;
    out.push([
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t + lift * up,
      a[2] + (b[2] - a[2]) * t,
    ]);
  }
  return out;
}

/** The terminal nearest to a point on the board, within half an edge. */
export function nearestNode(px: number, pz: number): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let dist = EDGE * 0.5;
  for (let x = 0; x < BOARD_GX; x++)
    for (let y = 0; y < BOARD_GY; y++) {
      const p = nodeAt(x, y);
      const d = Math.hypot(p[0] - px, p[2] - pz);
      if (d < dist) {
        best = { x, y };
        dist = d;
      }
    }
  return best;
}

/** Middle of an edge and its turn about the vertical axis (local x runs from a to b). */
export function edgeFrame(s: Placed): { at: V3; turn: number } {
  const [a, b] = edgeEnds(s);
  return {
    at: [(a[0] + b[0]) / 2, TOP, (a[2] + b[2]) / 2],
    // h: a→b along +x; v: a→b along −z (away from the viewer).
    turn: s.dir === 'h' ? 0 : Math.PI / 2,
  };
}

export const slotKey = (s: Slot) => `${s.x},${s.y},${s.dir}`;

/** Every edge of the board. */
export function allSlots(): Slot[] {
  const out: Slot[] = [];
  for (let x = 0; x < BOARD_GX; x++)
    for (let y = 0; y < BOARD_GY; y++) {
      if (x < BOARD_GX - 1) out.push({ x, y, dir: 'h' });
      if (y < BOARD_GY - 1) out.push({ x, y, dir: 'v' });
    }
  return out;
}

/** Edges without an element (the one being moved counts as free; jumpers take no edge). */
export function freeSlots(state: BoardState, except?: string): Slot[] {
  const taken = new Set(state.elements.filter((e) => e.id !== except && !isJumper(e)).map(slotKey));
  return allSlots().filter((s) => !taken.has(slotKey(s)));
}

/** The free edge whose middle is nearest to a point on the board, within half an edge. */
export function nearestSlot(px: number, pz: number, free: Slot[]): Slot | null {
  let best: Slot | null = null;
  let dist = EDGE * 0.5;
  for (const s of free) {
    const { at } = edgeFrame(s);
    const d = Math.hypot(at[0] - px, at[2] - pz);
    if (d < dist) {
      best = s;
      dist = d;
    }
  }
  return best;
}

/** Next free id «e{n}» of a new element. */
export const nextId = (state: BoardState) =>
  `e${Math.max(0, ...state.elements.map((e) => Number(e.id.slice(1)) || 0)) + 1}`;

/** Defaults of a new element of a kind (the same in 2D and 3D). */
export function fresh(kind: BoardKind): Partial<BoardElement> {
  switch (kind) {
    case 'battery':
      return { emf: 4.5, r: 0.5 };
    case 'resistor':
      return { R: 10 };
    case 'rheostat':
      return { R: 20, pos: 0.5 };
    case 'lamp':
      return { un: 3.5, in: 0.28 };
    case 'heater':
      return { un: 12, pn: 24 };
    case 'switch':
      return { closed: true };
    case 'fuse':
      return { imax: 2 };
    case 'ammeter':
    case 'voltmeter':
      return { range: 1, ideal: true };
    case 'capacitor':
      // 1000 µF: with a 1 kΩ resistor τ = RC = 1 s, a charge the eye can follow.
      return { C: 1e-3, uc: 0 };
    case 'led':
      return { color: 'red' };
    case 'button':
      return { closed: false };
    default:
      return {};
  }
}

/** LED colours: the lens and its light (picture only; the threshold is in the model). */
export const LED_COLOR = { red: '#ff3b2f', green: '#2fe06a', blue: '#3a7bff' } as const;

/** Rated power of a lamp or a heater, W. */
export const ratedPower = (e: BoardElement) =>
  e.kind === 'lamp' ? (e.un ?? 3.5) * (e.in ?? 0.28) : (e.pn ?? 24);

/**
 * Lamp or heater brightness 0…1: power over the rated one; LED: forward current over the rated
 * 20 mA (from the model run).
 */
export function glowOf(e: BoardElement, run: BoardRun | null, burnt: boolean): number {
  if (!run || burnt) return 0;
  if (e.kind === 'led') return Math.min(1, Math.max(0, ledCurrent(run, e)) / LED_IN);
  if (e.kind !== 'lamp' && e.kind !== 'heater') return 0;
  return Math.min(1, Math.abs(powerOf(run, e)) / ratedPower(e));
}

/** Resistor colour code: two digits, a multiplier (10ⁿ, n from −2) and a gold 5 % band. */
export const BAND_COLORS = [
  '#1b1b1b', // 0 black
  '#7a4a24', // 1 brown
  '#c8322c', // 2 red
  '#e57a26', // 3 orange
  '#e8c547', // 4 yellow
  '#3c8f4a', // 5 green
  '#2f63b8', // 6 blue
  '#7d4fb3', // 7 violet
  '#8c8c8c', // 8 grey
  '#f2f2f2', // 9 white
] as const;
export const GOLD = '#c9a43b';
export const SILVER = '#c4c7cc';
export const BAND_NAMES = [
  'black',
  'brown',
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'violet',
  'grey',
  'white',
] as const;
export type BandName = (typeof BAND_NAMES)[number] | 'gold' | 'silver';

/** Bands of a resistance rounded to two significant digits: [first, second, multiplier]. */
export function resistorBands(R: number): [BandName, BandName, BandName] {
  if (!(R > 0)) return ['black', 'black', 'black'];
  let n = Math.floor(Math.log10(R)) - 1;
  let d = Math.round(R / 10 ** n);
  if (d >= 100) {
    d = Math.round(d / 10);
    n += 1;
  }
  if (n < -2) {
    d = Math.max(1, Math.round(d * 10 ** (n + 2)));
    n = -2;
  }
  if (n > 9) {
    d = 99;
    n = 9;
  }
  const mult: BandName = n === -1 ? 'gold' : n === -2 ? 'silver' : BAND_NAMES[n]!;
  return [BAND_NAMES[Math.floor(d / 10) % 10]!, BAND_NAMES[d % 10]!, mult];
}

export const bandColor = (b: BandName) =>
  b === 'gold' ? GOLD : b === 'silver' ? SILVER : BAND_COLORS[BAND_NAMES.indexOf(b)]!;

/**
 * Speed of the conditional charges along an element, edges per second at ×1. Grows with the
 * current, so a brighter lamp has faster charges; this is a picture of the current's size and
 * direction, not the real drift speed of electrons (a fraction of a millimetre per second).
 */
export function chargeSpeed(I: number): number {
  const a = Math.abs(I);
  if (a < 1e-6) return 0;
  return Math.sign(I) * Math.min(2.4, 0.25 + 1.6 * Math.sqrt(a));
}

/** Steps of the experiment «лампа, резистор и ключ», checked on the board itself. */
export interface ExperimentSteps {
  battery: boolean;
  resistor: boolean;
  lamp: boolean;
  switch: boolean;
  closed: boolean;
  lit: boolean;
}

export function experimentSteps(state: BoardState, run: BoardRun | null): ExperimentSteps {
  const has = (k: BoardKind) => state.elements.some((e) => e.kind === k);
  const src = state.elements.find(isSource);
  const I = run && src && !state.burnt.includes(src.id) ? Math.abs(sourceCurrent(run, src)) : 0;
  const lit = state.elements.some(
    (e) => e.kind === 'lamp' && glowOf(e, run, state.burnt.includes(e.id)) > 0.02,
  );
  return {
    battery: has('battery'),
    resistor: has('resistor') || has('rheostat'),
    lamp: has('lamp'),
    switch: has('switch'),
    closed: I > 1e-6,
    lit,
  };
}

/** The ready circuit of the experiment: battery, switch, resistor and lamp in one loop. */
export function lampCircuit(): BoardState {
  const els: BoardElement[] = [];
  let k = 0;
  const add = (e: Omit<BoardElement, 'id' | 'rev'>) =>
    els.push({ rev: false, ...e, id: `e${++k}` });
  add({ kind: 'battery', x: 1, y: 1, dir: 'v', emf: 4.5, r: 0.5 });
  add({ kind: 'wire', x: 1, y: 2, dir: 'h' });
  add({ kind: 'switch', x: 2, y: 2, dir: 'h', closed: true });
  add({ kind: 'wire', x: 3, y: 2, dir: 'h' });
  add({ kind: 'resistor', x: 4, y: 1, dir: 'v', R: 5 });
  add({ kind: 'wire', x: 4, y: 0, dir: 'v' });
  add({ kind: 'lamp', x: 3, y: 0, dir: 'h', un: 3.5, in: 0.28 });
  add({ kind: 'wire', x: 2, y: 0, dir: 'h' });
  add({ kind: 'wire', x: 1, y: 0, dir: 'h' });
  add({ kind: 'wire', x: 1, y: 0, dir: 'v' });
  return { elements: els, on: true, burnt: [] };
}

/**
 * The ready circuit «зарядка конденсатора»: battery, key (open), 1 kΩ and 1000 µF (τ ≈ 1 s), a
 * voltmeter on the capacitor and a discharge branch, a 1 kΩ resistor with a push button.
 */
export function rcCircuit(): BoardState {
  const els: BoardElement[] = [];
  let k = 0;
  const add = (e: Omit<BoardElement, 'id' | 'rev'> & { rev?: boolean }) =>
    els.push({ rev: false, ...e, id: `e${++k}` });
  add({ kind: 'battery', x: 1, y: 1, dir: 'v', emf: 4.5, r: 0.5 });
  add({ kind: 'wire', x: 1, y: 2, dir: 'h' });
  add({ kind: 'switch', x: 2, y: 2, dir: 'h', closed: false });
  add({ kind: 'resistor', x: 3, y: 2, dir: 'h', R: 1000 });
  add({ kind: 'capacitor', x: 4, y: 1, dir: 'v', C: 1e-3, uc: 0 });
  add({ kind: 'wire', x: 4, y: 0, dir: 'v' });
  add({ kind: 'wire', x: 3, y: 0, dir: 'h' });
  add({ kind: 'wire', x: 2, y: 0, dir: 'h' });
  add({ kind: 'wire', x: 1, y: 0, dir: 'h' });
  add({ kind: 'wire', x: 1, y: 0, dir: 'v' });
  // Voltmeter on the capacitor.
  add({ kind: 'wire', x: 4, y: 2, dir: 'h' });
  add({ kind: 'wire', x: 4, y: 1, dir: 'h' });
  add({ kind: 'voltmeter', x: 5, y: 1, dir: 'v', range: 1, ideal: true });
  // Discharge: hold the button and the capacitor empties through 1 kΩ.
  add({ kind: 'wire', x: 5, y: 2, dir: 'h' });
  add({ kind: 'button', x: 6, y: 1, dir: 'v', closed: false });
  add({ kind: 'resistor', x: 5, y: 1, dir: 'h', R: 1000 });
  return { elements: els, on: true, burnt: [] };
}

/**
 * Lamp power against the resistance of one resistor, the rest of the board as it is: the
 * board is solved again for every R (lamps that would burn give 0, as on the real board).
 */
export function lampPowerCurve(
  state: BoardState,
  lampId: string,
  resistorId: string,
  Rmax: number,
  n = 60,
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const R = Math.max(0.1, (Rmax * i) / n);
    const s: BoardState = {
      ...state,
      on: true,
      elements: state.elements.map((e) => (e.id === resistorId ? { ...e, R } : e)),
    };
    const run = runBoard(s);
    const lamp = s.elements.find((e) => e.id === lampId);
    const P =
      !lamp || run.infinite || run.burnt.includes(lampId) ? 0 : Math.abs(powerOf(run, lamp));
    out.push({ x: R, y: P });
  }
  return out;
}

/** Camera of the studio framing the assembled circuit (the whole board when it is empty). */
export function fitFrame(state: BoardState): { camera: V3; target: V3; width: number } {
  const pts = state.elements.flatMap((e) => edgeEnds(e));
  const all = pts.length >= 2 ? pts : [nodeAt(0, 0), nodeAt(BOARD_GX - 1, BOARD_GY - 1)];
  const xs = all.map((p) => p[0]);
  const zs = all.map((p) => p[2]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const width = Math.max(x1 - x0, (z1 - z0) * 1.6) + 2.6;
  const target: V3 = [cx, 0.75, cz + 0.1];
  return { camera: [cx, target[1] + 2.7, cz + 4.9], target, width };
}
