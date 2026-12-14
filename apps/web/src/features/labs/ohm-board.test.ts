import { circuit, PARALLEL, runBoard, SERIES } from '@knj/physics';
import { describe, expect, it } from 'vitest';
import { dialNeedle, ohmBoard, ohmSolverState } from './ohm-board';

const params = { emf: 12, r: 2, R1: 10, R2: 20, mode: SERIES };

describe('ohmBoard', () => {
  it('series: the board current equals the lab model', () => {
    const run = runBoard(ohmSolverState(ohmBoard(params, true)));
    const r = circuit.compute(params);
    expect(Math.abs(run.I['R1']!)).toBeCloseTo(r.I, 9);
    expect(Math.abs(run.I['R2']!)).toBeCloseTo(r.I, 9);
    expect(run.burnt).toEqual([]);
  });

  it('parallel: the branch currents equal the lab model, even at 48 A', () => {
    const p = { emf: 24, r: 0, R1: 1, R2: 1, mode: PARALLEL };
    const run = runBoard(ohmSolverState(ohmBoard(p, true)));
    const r = circuit.compute(p);
    expect(Math.abs(run.I['R1']!)).toBeCloseTo(r.I1, 9);
    expect(Math.abs(run.I['R2']!)).toBeCloseTo(r.I2, 9);
    expect(Math.abs(run.I['A']!)).toBeCloseTo(r.I, 9);
    expect(run.burnt).toEqual([]);
  });

  it('an open switch stops the current', () => {
    const run = runBoard(ohmSolverState(ohmBoard(params, false)));
    expect(Math.abs(run.I['R1'] ?? 0)).toBeLessThan(1e-12);
  });

  it('the dial picks the smallest scale that holds the reading', () => {
    expect(dialNeedle('ammeter', 0.4)).toBeGreaterThan(0.3);
    expect(dialNeedle('ammeter', 48)).toBe(1);
    expect(dialNeedle('voltmeter', 0)).toBe(0);
  });
});
