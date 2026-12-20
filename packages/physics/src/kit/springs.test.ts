import { describe, expect, it } from 'vitest';
import { kEquivalent, permanentSet, springs } from './springs.ts';

const base = springs.defaultState();
const solve = (p: Partial<typeof base>) => springs.solve({ ...base, ...p });

describe('Ф-09 springs', () => {
  it('Hooke: 200 g on 50 N/m stretches 3.92 cm', () => {
    const { values: v, issues } = solve({});
    expect(v.F).toBeCloseTo(1.96, 6);
    expect(v.dl).toBeCloseTo(0.0392, 6);
    expect(v.L).toBeCloseTo(0.1392, 6);
    expect(v.E).toBeCloseTo((50 * 0.0392 ** 2) / 2, 9);
    expect(issues).toHaveLength(0);
  });

  it('series and parallel stiffness', () => {
    expect(kEquivalent('series', [100, 300])).toBeCloseTo(75);
    expect(kEquivalent('parallel', [100, 300])).toBe(400);
    const two = [
      { k: 100, L0: 0.1, dlMax: 1 },
      { k: 300, L0: 0.1, dlMax: 1 },
    ];
    const ser = solve({ springs: two, connect: 'series', load: 'force', F: 3 });
    expect(ser.values.dl).toBeCloseTo(0.04);
    expect(ser.values.dl1).toBeCloseTo(0.03);
    expect(ser.values.dl2).toBeCloseTo(0.01);
    expect(ser.values.L).toBeCloseTo(0.24);
    const par = solve({ springs: two, connect: 'parallel', load: 'force', F: 4 });
    expect(par.values.dl).toBeCloseTo(0.01);
    expect(par.values.F1).toBeCloseTo(1);
    expect(par.values.F2).toBeCloseTo(3);
  });

  it('a given deformation gives the force and the mass', () => {
    const { values: v } = solve({ load: 'dl', dl: 0.05, springs: [{ k: 200, L0: 0.1, dlMax: 1 }] });
    expect(v.F).toBeCloseTo(10);
    expect(v.m).toBeCloseTo(10 / 9.8);
  });

  it('beyond the elastic limit the spring yields and keeps a set', () => {
    const sp = { k: 50, L0: 0.1, dlMax: 0.02 };
    const sol = solve({ springs: [sp], m: 0.2 });
    // 1 N at the limit, then 10 % of k: (1.96 − 1) / 5 = 0.192 m more.
    expect(sol.values.dl).toBeCloseTo(0.02 + 0.96 / 5, 6);
    expect(sol.issues.map((i) => i.key)).toContain('springOverstretched');
    expect(permanentSet(sp, 0.1)).toBeCloseTo(0.9 * 0.08);
  });

  it('compression stops when the coils close', () => {
    const sol = solve({ dir: 'compress', m: 5 });
    expect(sol.values.dl).toBeCloseTo(0.07);
    expect(sol.values.L).toBeCloseTo(0.03);
    expect(sol.issues.map((i) => i.key)).toContain('springCoilsClosed');
  });

  it('unknown k from F and Δl or from E and Δl; work between deformations', () => {
    const a = springs.fromPreset({ values: { F: 4, dl: 0.02 }, options: { kUnknown: true } });
    expect(springs.solve(a).values.k).toBeCloseTo(200);
    const b = springs.fromPreset({ values: { E: 1, dl: 0.1 }, options: { kUnknown: true } });
    expect(springs.solve(b).values.k).toBeCloseTo(200);
    const w = springs.fromPreset({ values: { k: 200, dl: 0.1, dl0: 0.04 }, options: {} });
    expect(springs.solve(w).values.W).toBeCloseTo((200 * (0.01 - 0.0016)) / 2);
  });

  it('presets: n equal springs in series, no elastic limit in tasks', () => {
    const s = springs.fromPreset({ values: { n: 3, k: 300, F: 3 }, options: {} });
    expect(s.connect).toBe('series');
    expect(springs.solve(s).values.dl).toBeCloseTo(0.03);
    const big = springs.fromPreset({ values: { k: 10, m: 100 }, options: {} });
    expect(springs.solve(big).issues).toHaveLength(0);
  });

  it('impossible: two springs needed, Δl missing for unknown k', () => {
    expect(solve({ connect: 'series' }).issues[0]?.key).toBe('springsNeedTwo');
    expect(solve({ kUnknown: true, dl: 0 }).issues[0]?.key).toBe('springsNoDl');
  });

  it('recognises typical mistakes', () => {
    const s = springs.fromPreset({ values: { k: 100, F: 2 }, options: {} });
    expect(springs.mistake!(s, 'dl', 200)).toBe('hookeMultiply');
    expect(springs.mistake!(s, 'dl', 50)).toBe('hookeUpsideDown');
    const m = springs.fromPreset({ values: { k: 98, m: 1 }, options: {} });
    expect(springs.mistake!(m, 'dl', 1 / 98)).toBe('forgotG');
    const ser = springs.fromPreset({
      values: { k: 100, k2: 100, F: 2 },
      options: { connect: 'series' },
    });
    expect(springs.mistake!(ser, 'dl', 0.01)).toBe('springsSwapped');
    const e = springs.fromPreset({ values: { k: 200, dl: 0.1 }, options: {} });
    expect(springs.mistake!(e, 'E', 2)).toBe('energyHalf');
    const l = springs.fromPreset({ values: { k: 100, F: 2, L0: 0.12 }, options: {} });
    expect(springs.mistake!(l, 'L', 0.02)).toBe('lengthVsStretch');
  });
});
