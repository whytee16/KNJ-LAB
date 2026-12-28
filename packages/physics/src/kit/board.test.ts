import { checkLabTask } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import {
  board,
  boardPreset,
  capacitorTau,
  capacitorTransient,
  isSource,
  powerOf,
  runBoard,
  stepBoard,
  type BoardElement,
  type BoardState,
} from './board.ts';

const keys = (s: BoardState) => board.solve(s).issues.map((i) => i.key);
const near = (a: number | undefined, b: number, rel = 1e-3) =>
  expect(Math.abs((a ?? NaN) - b)).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(b)));

/** A loop: source on the left column, elements along the top, wires back. */
function loop(source: Partial<BoardElement>, top: Partial<BoardElement>[]): BoardState {
  const els: BoardElement[] = [];
  let k = 0;
  const add = (e: Partial<BoardElement>) =>
    els.push({
      id: `e${++k}`,
      kind: 'wire',
      x: 0,
      y: 0,
      dir: 'h',
      rev: false,
      ...e,
    } as BoardElement);
  add({ kind: 'battery', x: 0, y: 0, dir: 'v', emf: 12, r: 0, ...source });
  top.forEach((e, i) => add({ x: i, y: 1, dir: 'h', ...e }));
  const end = top.length;
  add({ kind: 'wire', x: end, y: 0, dir: 'v' });
  for (let x = 0; x < end; x++) add({ kind: 'wire', x, y: 0, dir: 'h' });
  return { elements: els, on: true, burnt: [] };
}

describe('board (Ф-30)', () => {
  it('series and parallel presets match Ohm law', () => {
    const s = board.solve(boardPreset('series', 12, 0, [2, 4], true)).values;
    near(s.R, 6);
    near(s.I, 2);
    near(s.A, 2);
    near(s.V, 12);
    near(s.U1, 4);
    near(s.U2, 8);
    const p = board.solve(boardPreset('parallel', 12, 0, [3, 6, 6], true)).values;
    near(p.R, 1.5);
    near(p.I, 8);
    near(p.I1, 4);
    near(p.I3, 2);
  });

  it('full circuit law, terminal voltage and efficiency', () => {
    const v = board.solve(boardPreset('series', 12, 1, [5], true)).values;
    near(v.I, 2);
    near(v.U, 10);
    near(v.eta, 100 * (10 / 12));
    near(v.P, 20);
  });

  it('an unbalanced bridge (mixed circuit) gives the textbook 1,4 Ω', () => {
    // T = (0,1) top, B = (0,0)/(1,0) bottom; C = (1,1), D = (1,2); R5 joins C and D.
    const e = (
      id: string,
      kind: BoardElement['kind'],
      x: number,
      y: number,
      dir: 'h' | 'v',
      p = {},
    ) => ({ id, kind, x, y, dir, rev: false, ...p }) as BoardElement;
    const s: BoardState = {
      on: true,
      burnt: [],
      elements: [
        e('s', 'battery', 0, 0, 'v', { rev: true, emf: 10, r: 0 }),
        e('r1', 'resistor', 0, 1, 'h', { R: 1 }),
        e('r3', 'resistor', 1, 0, 'v', { R: 2 }),
        e('w0', 'wire', 0, 0, 'h'),
        e('w1', 'wire', 0, 1, 'v'),
        e('r2', 'resistor', 0, 2, 'h', { R: 2 }),
        e('w2', 'wire', 1, 2, 'h'),
        e('w3', 'wire', 2, 1, 'v'),
        e('r4', 'resistor', 2, 0, 'v', { R: 1 }),
        e('w4', 'wire', 1, 0, 'h'),
        e('r5', 'resistor', 1, 1, 'v', { R: 1 }),
      ],
    };
    const v = board.solve(s).values;
    near(v.R, 1.4, 1e-6);
    near(v.I, 10 / 1.4, 1e-6);
    const run = runBoard(s);
    const Psrc = s.elements.filter(isSource).reduce((a, x) => a + powerOf(run, x), 0);
    const Pload = s.elements.filter((x) => !isSource(x)).reduce((a, x) => a + powerOf(run, x), 0);
    near(Psrc, Pload, 1e-9);
  });

  it('energy is conserved with two real sources', () => {
    const s = loop({ emf: 9, r: 1 }, [
      { kind: 'resistor', R: 4 },
      { kind: 'battery', emf: 3, r: 0.5, rev: true },
      { kind: 'lamp', un: 6, in: 1 },
    ]);
    const run = runBoard(s);
    const Psrc = s.elements.filter(isSource).reduce((a, e) => a + powerOf(run, e), 0);
    const Pload = s.elements.filter((e) => !isSource(e)).reduce((a, e) => a + powerOf(run, e), 0);
    near(Psrc, Pload, 1e-9);
    expect(Psrc).toBeGreaterThan(0);
  });

  it('an ideal source in short circuit, or two ideal sources in parallel, is impossible', () => {
    expect(keys(loop({ emf: 12, r: 0 }, [{ kind: 'wire' }]))).toContain('infiniteCurrent');
    const two = boardPreset('series', 12, 0, [5], true);
    two.elements.push({
      id: 'b2',
      kind: 'battery',
      x: 0,
      y: 1,
      dir: 'v',
      rev: false,
      emf: 9,
      r: 0,
    });
    two.elements = two.elements.filter((e) => e.kind !== 'voltmeter');
    expect(keys(two)).toContain('infiniteCurrent');
  });

  it('a real source shorted: current ε/r and an accident', () => {
    const s = loop({ emf: 4.5, r: 0.5 }, [{ kind: 'wire' }]);
    const sol = board.solve(s);
    near(sol.values.I, 9);
    expect(sol.issues.map((i) => i.key)).toContain('shortCircuit');
  });

  it('a lamp over 1,5 of its rated current burns and opens the circuit', () => {
    const s = loop({ emf: 12, r: 0 }, [{ kind: 'lamp', un: 3.5, in: 0.28 }]);
    const sol = board.solve(s);
    expect(sol.issues.map((i) => i.key)).toContain('lampBurnt');
    near(sol.values.I, 0);
    expect(sol.issues.map((i) => i.key)).toContain('openCircuit');
    // A rated lamp just glows.
    expect(keys(loop({ emf: 3.5, r: 0 }, [{ kind: 'lamp', un: 3.5, in: 0.28 }]))).not.toContain(
      'lampBurnt',
    );
  });

  it('an ammeter in parallel with a lamp burns; a fuse blows', () => {
    // An ammeter right across a source: almost no resistance, almost all the current.
    const s = loop({ emf: 4.5, r: 0.5 }, [{ kind: 'ammeter', range: 0 }]);
    expect(keys(s)).toContain('ammeterBurnt');
    const f = loop({ emf: 6, r: 0 }, [
      { kind: 'fuse', imax: 1 },
      { kind: 'resistor', R: 2 },
    ]);
    expect(keys(f)).toContain('fuseBlown');
  });

  it('a voltmeter in series shows nearly the EMF and the circuit has no current', () => {
    const s = loop({ emf: 12, r: 0 }, [
      { kind: 'lamp', un: 12, in: 0.5 },
      { kind: 'voltmeter', range: 1 },
    ]);
    const sol = board.solve(s);
    expect(sol.issues.map((i) => i.key)).toContain('voltmeterSeries');
    near(Math.abs(sol.values.V ?? 0), 12);
    near(sol.values.I, 0);
  });

  it('a jumper joins any two terminals and closes the circuit', () => {
    // Battery at the left column (0,0)–(0,1), a 6 Ω resistor far away at (4,2)–(5,2).
    const els: BoardElement[] = [
      { id: 'b', kind: 'battery', x: 0, y: 0, dir: 'v', rev: false, emf: 12, r: 0 },
      { id: 'R', kind: 'resistor', x: 4, y: 2, dir: 'h', rev: false, R: 6 },
      { id: 'j1', kind: 'wire', x: 0, y: 0, dir: 'h', rev: false, x2: 4, y2: 2 },
    ];
    const open: BoardState = { elements: els, on: true, burnt: [] };
    expect(keys(open)).toContain('openCircuit');
    const jumper2: BoardElement = {
      id: 'j2',
      kind: 'wire',
      x: 5,
      y: 2,
      dir: 'h',
      rev: false,
      x2: 0,
      y2: 1,
    };
    const closed: BoardState = { ...open, elements: [...els, jumper2] };
    expect(keys(closed)).toEqual([]);
    const v = board.solve(closed).values;
    near(v.I, 2);
    near(v.U1, 12);
    // A jumper may lie over an edge that already holds an element: no «two in one place».
    const over: BoardElement = { ...jumper2, id: 'j3', x: 4, y: 2, x2: 5, y2: 2 };
    const shorted = board.solve({ ...closed, elements: [...closed.elements, over] });
    expect(shorted.issues.map((i) => i.key)).toContain('infiniteCurrent');
    // Both ends in one terminal: the jumper joins nothing.
    const loopback: BoardElement = { ...jumper2, id: 'j4', x: 3, y: 3, x2: 3, y2: 3 };
    near(board.solve({ ...closed, elements: [...closed.elements, loopback] }).values.I, 2);
  });

  it('an LED passes current one way only, from its threshold voltage', () => {
    // 4,5 V, red LED (1,8 V) and 150 Ω: I = (4,5 − 1,8)/(150 + 10).
    // The source's «+» is at the bottom-left node, so the anode faces it with rev.
    const led = (p: Partial<BoardElement> = {}) => ({ kind: 'led' as const, rev: true, ...p });
    const ok = loop({ emf: 4.5 }, [led(), { kind: 'resistor', R: 150 }]);
    const run = runBoard(ok);
    near(Math.abs(run.I.e2 ?? 0), 2.7 / 160);
    expect(keys(ok)).toEqual([]);
    // Turned round: no current, and the note says why (the circuit itself is closed).
    const back = loop({ emf: 4.5 }, [led({ rev: false }), { kind: 'resistor', R: 150 }]);
    expect(Math.abs(runBoard(back).I.e2 ?? 0)).toBeLessThan(1e-9);
    expect(keys(back)).toEqual(['ledReversed']);
    // Below the threshold of a blue LED (3 V) nothing flows; a red one lights.
    const low = (color: 'red' | 'blue') =>
      runBoard(loop({ emf: 2.5 }, [led({ color }), { kind: 'resistor', R: 30 }])).I.e2 ?? 0;
    expect(Math.abs(low('blue'))).toBeLessThan(1e-9);
    near(Math.abs(low('red')), 0.7 / 40);
    // Without a resistor it burns: (4,5 − 1,8)/10 = 0,27 A ≫ 20 mA.
    const bare = loop({ emf: 4.5 }, [led()]);
    expect(keys(bare)).toContain('ledBurnt');
    // Two LEDs back to back in parallel: only the forward one conducts.
    const pair: BoardState = {
      ...ok,
      elements: [
        ...ok.elements,
        { id: 'p', kind: 'led', x: 0, y: 1, dir: 'v', rev: false },
        { id: 'w', kind: 'wire', x: 0, y: 2, dir: 'h', rev: false },
        { id: 'w2', kind: 'wire', x: 1, y: 1, dir: 'v', rev: false },
      ],
    };
    const pr = runBoard(pair);
    expect(pr.infinite).toBe(false);
    expect(Math.abs(pr.I.p ?? 0) + Math.abs(pr.I.e2 ?? 0)).toBeGreaterThan(0.01);
    expect(Math.min(Math.abs(pr.I.p ?? 0), Math.abs(pr.I.e2 ?? 0))).toBeLessThan(1e-9);
  });

  it('a button closes the circuit only while it is pressed', () => {
    const up = loop({ emf: 12 }, [{ kind: 'button' }, { kind: 'resistor', R: 6 }]);
    // Released, the circuit is assembled and waits for a press: no current, but no «open» note.
    expect(keys(up)).toEqual([]);
    expect(Math.abs(board.solve(up).values.I ?? 0)).toBeLessThan(1e-9);
    const down = loop({ emf: 12 }, [
      { kind: 'button', closed: true },
      { kind: 'resistor', R: 6 },
    ]);
    near(board.solve(down).values.I, 2);
  });

  it('a capacitor charges through a resistor: U = ε(1 − e^(−t/RC)), then no current', () => {
    // ε = 12 V, R = 1 kΩ, C = 1000 µF: τ = 1 s, the first current ε/R = 12 mA.
    const rc = (uc = 0) =>
      loop({ emf: 12 }, [
        { kind: 'resistor', R: 1000 },
        { kind: 'capacitor', C: 1e-3, uc },
      ]);
    let s = rc();
    expect(keys(s)).toEqual([]);
    near(board.solve(s).values.I, 0.012);
    near(capacitorTau(s, 'e3') ?? NaN, 1);
    near(Math.abs(capacitorTransient(s, 'e3')?.final ?? NaN), 12);
    for (let k = 0; k < 100; k++) s = stepBoard(s, 0.01);
    const u1 = Math.abs(s.elements.find((e) => e.id === 'e3')!.uc ?? 0);
    near(u1, 12 * (1 - Math.exp(-1)), 3e-3);
    near(board.solve(s).values.I, 0.012 * Math.exp(-1), 3e-3);
    for (let k = 0; k < 9; k++) s = stepBoard(s, 1);
    const sol = board.solve(s);
    near(sol.values.UC, 12, 1e-3);
    near(sol.values.q, 0.012, 1e-3);
    expect(Math.abs(sol.values.I ?? 1)).toBeLessThan(1e-5);
    // A charged capacitor in a closed loop is not an open circuit.
    expect(sol.issues.map((i) => i.key)).toEqual([]);
    // Settled: stepping changes nothing (the same object), and nothing moves when off.
    // A fast circuit (τ = 1 ms) in one screen frame: charged, without ringing.
    const fast = stepBoard(
      loop({ emf: 12 }, [
        { kind: 'resistor', R: 10 },
        { kind: 'capacitor', C: 1e-4 },
      ]),
      0.05,
    );
    near(Math.abs(fast.elements.find((e) => e.kind === 'capacitor')!.uc ?? 0), 12, 1e-4);
    // One long call or many short ones give the same curve.
    const once = stepBoard(rc(), 0.5).elements[2]!.uc ?? 0;
    let many = rc();
    for (let k = 0; k < 10; k++) many = stepBoard(many, 0.05);
    near(many.elements[2]!.uc ?? 0, once, 1e-4);
    const settled = stepBoard(s, 40);
    expect(stepBoard(settled, 1)).toBe(settled);
    const off = { ...rc(), on: false };
    expect(stepBoard(off, 1)).toBe(off);
  });

  it('a charged capacitor discharges: U = U₀e^(−t/RC); the source energy is Cε²', () => {
    // No source: 10 V on 1000 µF through 100 Ω, τ = 0,1 s.
    const els: BoardElement[] = [
      { id: 'c', kind: 'capacitor', x: 0, y: 0, dir: 'v', rev: false, C: 1e-3, uc: 10 },
      { id: 'r', kind: 'resistor', x: 1, y: 0, dir: 'v', rev: false, R: 100 },
      { id: 'w1', kind: 'wire', x: 0, y: 0, dir: 'h', rev: false },
      { id: 'w2', kind: 'wire', x: 0, y: 1, dir: 'h', rev: false },
    ];
    let s: BoardState = { elements: els, on: true, burnt: [] };
    near(Math.abs(runBoard(s).I.c ?? 0), 0.1);
    near(capacitorTau(s, 'c') ?? NaN, 0.1);
    s = stepBoard(s, 0.1);
    near(s.elements[0]!.uc ?? NaN, 10 * Math.exp(-1), 3e-3);
    // Energy: ∫εI dt over a full charge through 1 kΩ equals Cε² (the capacitor keeps Cε²/2).
    let c = loop({ emf: 12 }, [
      { kind: 'resistor', R: 1000 },
      { kind: 'capacitor', C: 1e-3 },
    ]);
    let E = 0;
    const h = 0.002;
    let I0 = board.solve(c).values.I ?? 0;
    for (let k = 0; k < 5000; k++) {
      c = stepBoard(c, h);
      const I1 = board.solve(c).values.I ?? 0;
      E += 12 * ((I0 + I1) / 2) * h;
      I0 = I1;
    }
    near(E, 1e-3 * 144, 5e-3);
    // Thousands of circuit solutions: a busy CI machine needs more than the default 5 s.
  }, 20_000);

  it('off: nothing flows and nothing is checked; too many elements', () => {
    const s = { ...loop({ emf: 12, r: 0 }, [{ kind: 'wire' }]), on: false };
    expect(board.solve(s).issues).toHaveLength(0);
    const many = boardPreset('series', 12, 0, [1], true);
    for (let i = 0; i < 30; i++)
      many.elements.push({ id: `x${i}`, kind: 'wire', x: i % 6, y: 3, dir: 'h', rev: false });
    expect(keys(many)).toContain('tooMany');
  });

  it('task presets and checks, typical mistakes', () => {
    const link = {
      code: 'board',
      values: { E: 12, r: 1, R1: 3, R2: 6 },
      options: { scheme: 'parallel' },
      ask: 'I',
    };
    // R = 2, I = 12 / 3 = 4.
    expect(checkLabTask(board, link, 4).status).toBe('correct');
    const st = board.fromPreset({ values: link.values, options: link.options });
    expect(board.mistake!(st, 'I', 6)).toBe('noInternal');
    expect(board.mistake!(st, 'R', 9)).toBe('seriesForParallel');
    expect(board.mistake!(st, 'U', 12)).toBe('emfForTerminal');
    expect(board.mistake!(st, 'eta', (100 * 1) / 3)).toBe('etaInverted');
  });
});
