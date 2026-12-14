import { checkLabTask } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import {
  baseAngle,
  integerSolutions,
  piTex,
  quarterOf,
  rootsOn,
  solveOn,
  trig,
  trigStateSchema,
  type TrigState,
} from './trig.ts';

const make = (p: Partial<TrigState>): TrigState => trigStateSchema.parse({ ...p });
const solve = (p: Partial<TrigState>) => trig.solve(make(p));
const keys = (p: Partial<TrigState>) => solve(p).issues.map((i) => i.key);
const link = (ask: string, values: Record<string, number>, options = {}) => ({
  ask,
  values,
  options,
});

describe('М-04 trig circle: the point', () => {
  it('the schema defaults are the free-mode start', () => {
    expect(trig.defaultState()).toEqual(trigStateSchema.parse({}));
    expect(trig.defaultState().angle).toBe(30);
  });

  it('sin and cos are the coordinates of P; exact at standard angles', () => {
    const v = solve({ angle: 30 }).values;
    expect(v.sin).toBe(0.5);
    expect(v.cos).toBeCloseTo(Math.sqrt(3) / 2, 12);
    expect(solve({ angle: 180 }).values.sin).toBe(0);
    expect(solve({ angle: 270 }).values.cos).toBe(0);
    expect(solve({ angle: 135 }).values.tg).toBe(-1);
    expect(solve({ angle: -30 }).values.sin).toBe(-0.5);
    expect(solve({ angle: 750 }).values.sin).toBe(0.5);
  });

  it('tg 90° and ctg 0° are undefined: a note, no value', () => {
    const r = solve({ angle: 90 });
    expect(r.values.tg).toBeUndefined();
    expect(r.values.ctg).toBe(0);
    expect(r.issues.map((i) => i.key)).toContain('trigUndefined');
    expect(solve({ angle: 360 }).values.ctg).toBeUndefined();
  });

  it('quarters, reference angle, radians', () => {
    expect([quarterOf(45), quarterOf(100), quarterOf(200), quarterOf(300), quarterOf(-30)]).toEqual(
      [1, 2, 3, 4, 4],
    );
    expect(quarterOf(180)).toBe(0);
    expect(baseAngle(150)).toBe(30);
    expect(baseAngle(210)).toBe(30);
    expect(baseAngle(300)).toBe(60);
    expect(solve({ angle: 210 }).values.radPi).toBeCloseTo(7 / 6, 12);
    expect(piTex(210)).toBe('\\frac{7\\pi}{6}');
    expect(piTex(-90)).toBe('-\\frac{\\pi}{2}');
    expect(piTex(180)).toBe('\\pi');
  });
});

describe('М-04 trig circle: equations and inequalities', () => {
  it('sin x = 1/2 on [0°; 360°]: 30° and 150°', () => {
    expect(rootsOn('sin', 0.5, 1, 0, 360)).toEqual([30, 150]);
    const v = solve({ fn: 'sin', a: 0.5 }).values;
    expect(v.nRoots).toBe(2);
    expect(v.sumRoots).toBe(180);
  });

  it('series over several turns, sin kx, segment ends', () => {
    expect(rootsOn('sin', 0, 1, 0, 720)).toHaveLength(5);
    expect(rootsOn('sin', 0.5, 3, 0, 360, 'rightOpen')).toHaveLength(6);
    expect(rootsOn('cos', 1, 1, 0, 360, 'closed')).toEqual([0, 360]);
    expect(rootsOn('cos', 1, 1, 0, 360, 'rightOpen')).toEqual([0]);
    expect(rootsOn('tg', Math.sqrt(3), 1, 90, 270, 'open')).toEqual([240]);
    expect(rootsOn('cos', Math.SQRT1_2, 1, -360, 0, 'rightOpen').at(-1)).toBe(-45);
    expect(rootsOn('ctg', 1, 1, 0, 360)).toEqual([45, 225]);
  });

  it('|a| > 1: no roots and the note «синус не выходит за [−1; 1]»', () => {
    const r = solve({ fn: 'sin', a: 1.5 });
    expect(r.values.nRoots).toBe(0);
    expect(r.values.arc).toBeUndefined();
    expect(r.issues.map((i) => i.key)).toContain('trigBeyond');
    expect(keys({ fn: 'tg', a: 5 })).not.toContain('trigBeyond');
  });

  it('inequalities: length of the solution set and isolated points', () => {
    const ge = solveOn(make({ fn: 'sin', op: 'ge', a: 0.5 }));
    expect(ge.intervals).toEqual([[30, 150]]);
    expect(solve({ fn: 'sin', op: 'ge', a: 0.5 }).values.lengthPi).toBeCloseTo(2 / 3, 12);
    expect(
      solve({ fn: 'cos', op: 'ge', a: Math.SQRT1_2, from: -180, to: 180 }).values.lengthPi,
    ).toBe(0.5);
    // tg x ≥ 1 on (−90°; 90°): [45°; 90°).
    expect(
      solve({ fn: 'tg', op: 'ge', a: 1, from: -90, to: 90, ends: 'open' }).values.lengthPi,
    ).toBe(0.25);
    const one = solve({ fn: 'sin', op: 'ge', a: 1, to: 720 }).values;
    expect(one.length).toBe(0);
    expect(one.points).toBe(2);
    expect(solve({ fn: 'cos', op: 'gt', a: 1 }).values.length).toBe(0);
  });

  it('integer x in radians', () => {
    // sin x > 0 for x = 0…6 rad: 1, 2, 3.
    const s = make({ fn: 'sin', op: 'gt', a: 0, unit: 'rad', from: 0, to: (6 * 180) / Math.PI });
    expect(integerSolutions(s)).toEqual([1, 2, 3]);
    expect(trig.solve(s).values.ints).toBe(3);
  });

  it('«так быть не может»: reversed segment, wheel under the ground', () => {
    expect(keys({ from: 360, to: 0 })).toEqual(['trigSegment']);
    expect(keys({ scene: 'wheel', R: 30, H: 20 })).toEqual(['wheelUnderground']);
  });
});

describe('М-04 Ferris wheel', () => {
  it('h(t) = H − R·cos(2πt/T); time above a level', () => {
    const v = solve({ scene: 'wheel', R: 20, H: 22, T: 60, t: 15, level: 22 }).values;
    expect(v.h).toBe(22);
    expect(v.hMax).toBe(42);
    expect(v.hMin).toBe(2);
    expect(v.tAbove).toBe(30);
    expect(solve({ scene: 'wheel', R: 20, H: 22, T: 60, t: 30 }).values.h).toBe(42);
    // Above 32 m: cos φ < −1/2, a third of the turn.
    expect(solve({ scene: 'wheel', R: 20, H: 22, T: 60, level: 32 }).values.tAbove).toBeCloseTo(
      20,
      9,
    );
  });
});

describe('М-04 bank tasks and mistakes', () => {
  it('tasks check against the model', () => {
    expect(checkLabTask(trig, link('sin', { angle: 150 }), 0.5).status).toBe('correct');
    expect(checkLabTask(trig, link('tg', { anglePi: 3 / 4 }), -1).status).toBe('correct');
    expect(
      checkLabTask(
        trig,
        link('nRoots', { a: 0.5, k: 2, from: 0, to: 360 }, { fn: 'sin', ends: 'rightOpen' }),
        4,
      ).status,
    ).toBe('correct');
    expect(
      checkLabTask(trig, link('xN', { a: 0.5, from: 0, to: 360 }, { fn: 'sin' }), 150).status,
    ).toBe('correct');
  });

  it('typical mistakes are recognised', () => {
    const s = make({ angle: 60 });
    expect(trig.mistake!(s, 'sin', 0.5)).toBe('trigSinCos');
    expect(trig.mistake!(make({ angle: 150 }), 'cos', Math.sqrt(3) / 2)).toBe('trigSign');
    expect(trig.mistake!(make({ angle: 30 }), 'sin', Math.sin(30))).toBe('trigDegRad');
    expect(trig.mistake!(make({ fn: 'sin', a: 0.5, to: 720 }), 'nRoots', 1)).toBe(
      'trigOnlyPrincipal',
    );
    expect(trig.mistake!(make({ fn: 'sin', a: 0.5, to: 720 }), 'nRoots', 2)).toBe('trigOnePeriod');
    expect(trig.mistake!(make({ fn: 'cos', a: 1, ends: 'rightOpen' }), 'nRoots', 2)).toBe(
      'trigEnds',
    );
    expect(trig.mistake!(make({ fn: 'sin', a: 0.5, from: 90, to: 180 }), 'x1', 30)).toBe(
      'trigBranch',
    );
    expect(trig.mistake!(make({ fn: 'sin', op: 'ge', a: 0.5 }), 'lengthPi', 2 - 2 / 3)).toBe(
      'trigComplement',
    );
  });
});
