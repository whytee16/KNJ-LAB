import { describe, expect, it } from 'vitest';
import { lever, leverTilt, type LeverState } from './lever.ts';

const base = (p: Partial<LeverState> = {}): LeverState => ({ ...lever.defaultState(), ...p });
const keys = (s: LeverState) => lever.solve(s).issues.map((i) => i.key);

describe('Ф-13 lever', () => {
  it('free mode: 200 g on 20 cm balances 100 g on 40 cm', () => {
    const s = base();
    const v = lever.solve(s).values;
    expect(v.M1).toBeCloseTo(0.2 * 9.8 * 0.2, 9);
    expect(v.M2).toBeCloseTo(0.1 * 9.8 * 0.4, 9);
    expect(v.M).toBeCloseTo(0, 9);
    expect(leverTilt(s)).toBe(0);
    expect(v.N).toBeCloseTo(0.3 * 9.8, 9);
    expect(v.xc).toBeCloseTo(0.5, 9);
  });

  it('unbalanced lever rests on a stop, the heavier side down', () => {
    const s = base({
      weights: [
        { x: 0.3, m: 0.3 },
        { x: 0.9, m: 0.1 },
      ],
    });
    expect(leverTilt(s)).toBeGreaterThan(0);
    expect(keys(s)).toContain('leverTurnsLeft');
  });

  it('dynamometer: perpendicular and at an angle (arm d·sin α)', () => {
    const dyn = { on: true, x: 0.9, angle: 90, pull: 'down' as const };
    const s = base({ weights: [{ x: 0.3, m: 0.4 }], dyn });
    expect(lever.solve(s).values.F).toBeCloseTo((0.4 * 9.8 * 0.2) / 0.4, 9);
    const t = base({ weights: [{ x: 0.3, m: 0.4 }], dyn: { ...dyn, angle: 30 } });
    const v = lever.solve(t).values;
    expect(v.armF).toBeCloseTo(0.2, 9);
    expect(v.F).toBeCloseTo((0.4 * 9.8 * 0.2) / 0.2, 9);
    expect(keys(t)).toContain('leverAngleArm');
    // Second-kind lever: support at the end, the force pulls up beyond the load.
    const u = base({ pivot: 0, weights: [{ x: 0.25, m: 2 }], dyn: { ...dyn, x: 1, pull: 'up' } });
    expect(lever.solve(u).values.F).toBeCloseTo(2 * 9.8 * 0.25, 9);
    expect(lever.solve(u).values.gain).toBeCloseTo(4, 9);
    // Pulling the wrong way would need a push.
    expect(keys(base({ weights: [{ x: 0.3, m: 0.4 }], dyn: { ...dyn, pull: 'up' } }))).toEqual([
      'leverDynPush',
    ]);
  });

  it('finds the mass, the arm and the support for equilibrium', () => {
    const m = base({
      find: 'm',
      weights: [
        { x: 0.3, m: 0.2 },
        { x: 0.7, m: 1 },
      ],
    });
    expect(lever.solve(m).values.m).toBeCloseTo(0.2, 9);
    const a2 = base({
      L: 2,
      pivot: 0.5,
      find: 'arm',
      weights: [
        { x: 0.3, m: 0.2 },
        { x: 0.5, m: 0.05 },
      ],
    });
    expect(lever.solve(a2).values.arm).toBeCloseTo(0.8, 9);
    const p = base({
      find: 'pivot',
      weights: [
        { x: 0, m: 3 },
        { x: 1, m: 1 },
      ],
    });
    expect(lever.solve(p).values.pivot).toBeCloseTo(0.25, 9);
    // A heavy lever: its weight acts at the middle.
    const h = base({
      beamMass: 2,
      pivot: 0.25,
      weights: [],
      dyn: { on: true, x: 0, angle: 90, pull: 'down' },
    });
    expect(lever.solve(h).values.F).toBeCloseTo(2 * 9.8, 9);
  });

  it('impossible cases', () => {
    expect(keys(base({ pivot: 1.2 }))).toEqual(['leverPivotOut']);
    expect(keys(base({ weights: [{ x: -0.1, m: 1 }] }))).toEqual(['leverWeightOut']);
    expect(
      keys(
        base({
          find: 'm',
          weights: [
            { x: 0.3, m: 0.2 },
            { x: 0.2, m: 1 },
          ],
        }),
      ),
    ).toEqual(['leverMassNegative']);
    expect(
      keys(
        base({
          find: 'arm',
          weights: [
            { x: 0.3, m: 0.2 },
            { x: 0.5, m: 0.01 },
          ],
        }),
      ),
    ).toEqual(['leverArmOut']);
    expect(keys(base({ find: 'm', dyn: { on: true, x: 0.8, angle: 90, pull: 'up' } }))).toContain(
      'leverTwoUnknowns',
    );
  });

  it('presets from the bank: arms, weights in newtons, ends of the lever', () => {
    // f1·l1 = f2·l2: 10 N on 20 cm, the right force on 50 cm.
    const s = lever.fromPreset({ values: { p1: 10, d1: 0.2, dF: 0.5 }, options: {} });
    expect(s.dyn.on).toBe(true);
    expect(s.dyn.pull).toBe('down');
    expect(lever.solve(s).values.F).toBeCloseTo(4, 9);
    // Weights on the ends, the support is found.
    const p = lever.fromPreset({
      values: { L: 1.2, p1: 30, p2: 10, x1: 0, x2: 1.2 },
      options: { find: 'pivot' },
    });
    expect(lever.solve(p).values.pivot).toBeCloseTo(0.3, 9);
    // The arm of the second weight is unknown.
    const a = lever.fromPreset({ values: { p1: 12, d1: 0.3, p2: 4 }, options: { find: 'arm' } });
    expect(lever.solve(a).values.arm).toBeCloseTo(0.9, 9);
    expect(lever.solve(a).issues).toEqual([]);
    // The weight of the second load is unknown.
    const m = lever.fromPreset({
      values: { p1: 6, d1: 0.4, d2: 0.3 },
      options: { find: 'm' },
    });
    expect(lever.solve(m).values.P).toBeCloseTo(8, 9);
    // Moment of one force.
    const one = lever.fromPreset({ values: { p1: 5, d1: 2 }, options: {} });
    expect(lever.solve(one).values.Mw1).toBeCloseTo(10, 9);
  });

  it('typical mistakes', () => {
    const s = lever.fromPreset({ values: { p1: 10, d1: 0.2, dF: 0.5 }, options: {} });
    expect(lever.mistake!(s, 'F', 25)).toBe('leverInverse');
    expect(lever.mistake!(s, 'F', 4 / 9.8)).toBe('forgotG');
    expect(lever.mistake!(s, 'F', 4)).toBeNull();
    const t = base({
      weights: [{ x: 0.3, m: 0.4 }],
      dyn: { on: true, x: 0.9, angle: 30, pull: 'down' },
    });
    expect(lever.mistake!(t, 'F', 0.4 * 9.8 * 0.5)).toBe('leverAngleIgnored');
    const p = lever.fromPreset({
      values: { L: 1.2, p1: 30, p2: 10, x1: 0, x2: 1.2 },
      options: { find: 'pivot' },
    });
    expect(lever.mistake!(p, 'pivot', 0.9)).toBe('leverPivotOtherEnd');
    const one = lever.fromPreset({ values: { p1: 5, d1: 2 }, options: {} });
    expect(lever.mistake!(one, 'Mw1', 2.5)).toBe('momentDivide');
    const h = base({
      beamMass: 2,
      pivot: 0.25,
      weights: [{ x: 1, m: 1 }],
      dyn: { on: true, x: 0, angle: 90, pull: 'down' },
    });
    expect(lever.solve(h).values.F).toBeCloseTo(5 * 9.8, 9);
    const F0 = lever.solve({ ...h, beamMass: 0 }).values.F!;
    expect(lever.mistake!(h, 'F', F0)).toBe('leverBeamForgot');
  });
});
