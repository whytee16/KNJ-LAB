import { board, runBoard } from '@knj/physics';
import { describe, expect, it } from 'vitest';
import {
  chargeSpeed,
  edgeEnds,
  edgeFrame,
  experimentSteps,
  freeSlots,
  lampCircuit,
  jumperPath,
  lampPowerCurve,
  nearestNode,
  nearestSlot,
  nodeAt,
  resistorBands,
} from './board-geometry';

describe('circuit studio geometry', () => {
  it('reads resistor colour bands', () => {
    expect(resistorBands(10)).toEqual(['brown', 'black', 'black']);
    expect(resistorBands(4.7)).toEqual(['yellow', 'violet', 'gold']);
    expect(resistorBands(220)).toEqual(['red', 'red', 'brown']);
    expect(resistorBands(4700)).toEqual(['yellow', 'violet', 'red']);
    expect(resistorBands(0.5)).toEqual(['green', 'black', 'silver']);
  });

  it('snaps a point to the nearest free edge', () => {
    const s = lampCircuit();
    const free = freeSlots(s);
    const target = free[0]!;
    const { at } = edgeFrame(target);
    expect(nearestSlot(at[0] + 0.2, at[2] - 0.1, free)).toEqual(target);
    // Far outside the board: nothing.
    expect(nearestSlot(100, 100, free)).toBeNull();
    // A taken edge is not offered.
    const lamp = s.elements.find((e) => e.kind === 'lamp')!;
    expect(free.some((f) => f.x === lamp.x && f.y === lamp.y && f.dir === lamp.dir)).toBe(false);
  });

  it('the ready circuit is one closed loop and the lamp glows', () => {
    const s = lampCircuit();
    expect(board.solve(s).issues.filter((i) => i.kind === 'impossible')).toEqual([]);
    const run = runBoard(s);
    const steps = experimentSteps(s, run);
    expect(steps).toEqual({
      battery: true,
      resistor: true,
      lamp: true,
      switch: true,
      closed: true,
      lit: true,
    });
    // 4,5 V, r 0,5 Ω, R 5 Ω, lamp 12,5 Ω: I = 4,5 / 18 = 0,25 A.
    expect(board.solve(s).values.I).toBeCloseTo(0.25, 6);
    const open = {
      ...s,
      elements: s.elements.map((e) => (e.kind === 'switch' ? { ...e, closed: false } : e)),
    };
    expect(experimentSteps(open, runBoard(open)).closed).toBe(false);
  });

  it('lamp power falls as the resistor grows', () => {
    const s = lampCircuit();
    const lamp = s.elements.find((e) => e.kind === 'lamp')!;
    const res = s.elements.find((e) => e.kind === 'resistor')!;
    const curve = lampPowerCurve(s, lamp.id, res.id, 30, 30);
    const at = (R: number) => curve.find((p) => Math.abs(p.x - R) < 1e-9)!.y;
    expect(at(10)).toBeGreaterThan(at(20));
    // P = I²R_lamp with I = 4,5 / (0,5 + 10 + 12,5).
    expect(at(10)).toBeCloseTo((4.5 / 23) ** 2 * 12.5, 6);
  });

  it('charges move faster with more current, in its direction', () => {
    expect(chargeSpeed(0)).toBe(0);
    expect(chargeSpeed(0.5)).toBeGreaterThan(chargeSpeed(0.1));
    expect(chargeSpeed(-0.3)).toBeLessThan(0);
  });

  it('a jumper takes no edge, ends at its second terminal and arches over the board', () => {
    const s = lampCircuit();
    const before = freeSlots(s).length;
    const j = {
      id: 'j',
      kind: 'wire' as const,
      x: 0,
      y: 0,
      dir: 'h' as const,
      rev: false,
      x2: 6,
      y2: 3,
    };
    expect(freeSlots({ ...s, elements: [...s.elements, j] }).length).toBe(before);
    const [a, b] = edgeEnds(j);
    expect(a).toEqual(nodeAt(0, 0));
    expect(b).toEqual(nodeAt(6, 3));
    const path = jumperPath(a, b);
    expect(path[0]).toEqual(a);
    expect(path.at(-1)![0]).toBeCloseTo(b[0]);
    expect(Math.max(...path.map((p) => p[1]))).toBeGreaterThan(a[1] + 0.4);
    const n = nodeAt(2, 1);
    expect(nearestNode(n[0] + 0.3, n[2] - 0.2)).toEqual({ x: 2, y: 1 });
    expect(nearestNode(100, 0)).toBeNull();
  });
});
