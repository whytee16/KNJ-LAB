import {
  BOARD_AMMETER,
  BOARD_VOLTMETER,
  PARALLEL,
  type BoardElement,
  type BoardState,
  type CircuitParams,
} from '@knj/physics';

/**
 * The circuit of the «Закон Ома» lab laid out on the Ф-30 board, so that the 3D studio shows it
 * with the same parts as the circuit studio. The numbers on screen come from the lab's own model
 * (`circuit.compute`); the board only draws the parts and moves the charges.
 *
 *   y=3   ┌─wire─ switch ─ ammeter ─wire─┐     (back of the table)
 *   y=2   battery    (parallel: ─ R2 ─)    │
 *   y=1   └─wire─ R2 ─── R1 ───wire────────┘     series: R2 and R1 one after another
 *   y=0              [voltmeter]                  in front of R1, on two leads to its ends
 */
export function ohmBoard(p: CircuitParams, closed: boolean): BoardState {
  const els: BoardElement[] = [];
  const add = (id: string, e: Omit<BoardElement, 'id' | 'rev'>) =>
    els.push({ rev: false, ...e, id });
  add('src', { kind: 'battery', x: 1, y: 2, dir: 'v', emf: p.emf, r: p.r });
  add('w1', { kind: 'wire', x: 1, y: 3, dir: 'h' });
  add('key', { kind: 'switch', x: 2, y: 3, dir: 'h', closed });
  add('A', { kind: 'ammeter', x: 3, y: 3, dir: 'h', ideal: true, range: 3 });
  add('w2', { kind: 'wire', x: 4, y: 3, dir: 'h' });
  add('w3', { kind: 'wire', x: 5, y: 2, dir: 'v' });
  add('w4', { kind: 'wire', x: 5, y: 1, dir: 'v' });
  add('w5', { kind: 'wire', x: 4, y: 1, dir: 'h' });
  add('R1', { kind: 'resistor', x: 3, y: 1, dir: 'h', R: p.R1 });
  // The voltmeter stands in front of R1, on two leads to its ends.
  add('V1', { kind: 'wire', x: 3, y: 0, dir: 'v' });
  add('V2', { kind: 'wire', x: 4, y: 0, dir: 'v' });
  add('V', { kind: 'voltmeter', x: 3, y: 0, dir: 'h', ideal: true, range: 3 });
  if (p.mode === PARALLEL) {
    add('w6', { kind: 'wire', x: 2, y: 1, dir: 'h' });
    add('w7', { kind: 'wire', x: 2, y: 1, dir: 'v' });
    add('w8', { kind: 'wire', x: 2, y: 2, dir: 'h' });
    add('R2', { kind: 'resistor', x: 3, y: 2, dir: 'h', R: p.R2 });
    add('w9', { kind: 'wire', x: 4, y: 2, dir: 'h' });
  } else {
    add('R2', { kind: 'resistor', x: 2, y: 1, dir: 'h', R: p.R2 });
  }
  add('w11', { kind: 'wire', x: 1, y: 1, dir: 'h' });
  add('w12', { kind: 'wire', x: 1, y: 1, dir: 'v' });
  return { elements: els, on: true, burnt: [] };
}

/**
 * What the board solver gets: the ideal ammeter is a conductor and the ideal voltmeter takes no
 * current, so no meter can «burn» at the lab's large currents (up to 48 A) and the charges follow
 * exactly the lab's ideal circuit.
 */
export function ohmSolverState(s: BoardState): BoardState {
  return {
    ...s,
    elements: s.elements
      .filter((e) => e.kind !== 'voltmeter')
      .map((e) => (e.kind === 'ammeter' ? { ...e, kind: 'wire' as const } : e)),
  };
}

/** Needle of a dial: the reading over the smallest scale that holds it (0…1). */
export function dialNeedle(kind: 'ammeter' | 'voltmeter', value: number): number {
  const spec = kind === 'ammeter' ? BOARD_AMMETER : BOARD_VOLTMETER;
  const max = spec.ranges.find((r) => Math.abs(value) <= r.max)?.max ?? spec.ranges.at(-1)!.max;
  return Math.min(1, Math.abs(value) / max);
}
