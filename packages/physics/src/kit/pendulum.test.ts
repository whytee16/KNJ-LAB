import { checkLabTask } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import {
  swingPeriod,
  oscillationsBy,
  swing,
  swingAt,
  runSwing,
  type SwingState,
} from './pendulum.ts';

const base = (s: Partial<SwingState>): SwingState => ({ ...swing.defaultState(), ...s });
const solve = (s: Partial<SwingState>) => swing.solve(base(s));
const TF = (l: number, g: number) => 2 * Math.PI * Math.sqrt(l / g);

describe('Ф-17 swing: periods', () => {
  it('small swing: the period equals 2π√(l/g) within 0,05 % and does not depend on mass', () => {
    const a = solve({ l: 1, g: 10, angle: 5, m: 0.1 }).values;
    const b = solve({ l: 1, g: 10, angle: 5, m: 5 }).values;
    expect(Math.abs(a.T! / TF(1, 10) - 1)).toBeLessThan(5e-4);
    expect(b.T).toBe(a.T);
    expect(a.nu).toBeCloseTo(1 / a.T!, 12);
  });

  it('large swing: +1,7 % at 30°, +7,3 % at 60°, +18 % at 90°', () => {
    for (const [deg, pct] of [
      [30, 1.7],
      [60, 7.3],
      [90, 18],
    ] as const) {
      const r = solve({ l: 1, g: 10, angle: deg });
      expect((r.values.T! / TF(1, 10) - 1) * 100).toBeCloseTo(pct, 0);
      expect(r.issues.some((i) => i.key === 'largeAngle')).toBe(true);
    }
  });

  it('the simulation agrees with the exact period and conserves energy', () => {
    const run = runSwing(base({ l: 1, g: 10, angle: 60 }));
    const c = run.crossings;
    const measured = (c[c.length - 1]! - c[0]!) / (c.length - 1);
    expect(measured / swingPeriod(1, 10, Math.PI / 3)).toBeCloseTo(1, 5);
    expect(run.drift).toBeLessThan(1e-6);
    expect(oscillationsBy(run, run.duration)).toBe(c.length - 1);
    expect(c.length - 1).toBeGreaterThanOrEqual(9);
  });

  it('lift going up and accelerating wagon change the effective g', () => {
    expect(solve({ l: 1, frame: 'elevator', a: 5, angle: 3 }).values.T! / TF(1, 15)).toBeCloseTo(
      1,
      3,
    );
    expect(
      solve({ l: 1, frame: 'wagon', a: 5, angle: 3 }).values.T! / TF(1, Math.hypot(10, 5)),
    ).toBeCloseTo(1, 3);
    const free = solve({ frame: 'elevator', a: -10 });
    expect(free.values.T).toBeUndefined();
    expect(free.issues.map((i) => i.key)).toContain('weightless');
  });

  it('damping makes the period a bit longer and the swing smaller', () => {
    const run = runSwing(base({ l: 1, angle: 10, damping: 0.3 }));
    const last = run.samples[run.samples.length - 1]!;
    expect(Math.abs(last.theta)).toBeLessThan((10 * Math.PI) / 180 / 2);
    const T = solve({ l: 1, angle: 10, damping: 0.3 }).values.T!;
    expect(T).toBeGreaterThan(TF(1, 10));
  });
});

describe('Ф-17 swing: speed, tension, thread', () => {
  it('bottom point: v = √(2gl(1 − cosα)), T = mg(3 − 2cosα)', () => {
    const { values } = solve({ l: 1.6, m: 0.5, angle: 60, g: 10 });
    expect(values.vmax).toBeCloseTo(4, 10);
    expect(values.tension).toBeCloseTo(0.5 * 10 * 2, 10);
    expect(values.energy).toBeCloseTo(4, 10);
  });

  it('a weak thread breaks at the bottom and the bob flies off', () => {
    const run = runSwing(base({ l: 1, m: 1, angle: 90, strength: 20 }));
    expect(run.issues.map((i) => i.key)).toContain('threadBroke');
    expect(run.samples.some((s) => s.mode === 'broken')).toBe(true);
  });

  it('a swing above 90° slackens the thread, the bob flies and comes back', () => {
    const run = runSwing(base({ l: 1, angle: 150 }));
    expect(run.issues.map((i) => i.key)).toContain('threadSlack');
    const modes = new Set(run.samples.map((s) => s.mode));
    expect(modes.has('free')).toBe(true);
    expect(run.samples[run.samples.length - 1]!.mode).not.toBe('broken');
    for (const s of run.samples) expect(Math.hypot(s.x, s.y)).toBeLessThanOrEqual(1 + 1e-6);
  });

  it('enough speed at the bottom makes a full turn', () => {
    const r = solve({ l: 0.5, angle: 0, v0: 6 });
    expect(r.issues.map((i) => i.key)).toContain('loop');
  });

  it('interpolates between samples', () => {
    const run = runSwing(base({ l: 1, angle: 10 }));
    const p = swingAt(run, 0.123);
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(1, 3);
  });
});

describe('Ф-17 swing: tasks', () => {
  it('the length from the period; count in a time', () => {
    const s = swing.fromPreset({ values: { T: 2 }, options: {} });
    expect(s.l).toBeCloseTo((10 * 4) / (4 * Math.PI ** 2), 10);
    const n = swing.solve(swing.fromPreset({ values: { l: 1, duration: 120 }, options: {} }));
    expect(n.values.N! / (120 / TF(1, 10))).toBeCloseTo(1, 3);
  });

  it('typical mistakes are recognised', () => {
    const link = (ask: string, values: Record<string, number>, options = {}) => ({
      code: 'pendulum',
      values,
      options,
      ask,
    });
    const r = (ask: string, values: Record<string, number>, answer: number, options = {}) =>
      checkLabTask(swing, link(ask, values, options), answer);
    expect(r('T', { l: 1 }, Math.sqrt(0.1))).toMatchObject({ mistake: 'noTwoPi' });
    expect(r('T', { l: 1 }, TF(10, 1))).toMatchObject({ mistake: 'gOverL' });
    expect(r('T', { l: 1, a: 5 }, TF(1, 10), { frame: 'elevator' })).toMatchObject({
      mistake: 'gNotEffective',
    });
    expect(r('T', { l: 1, a: 5 }, TF(1, 15), { frame: 'wagon' })).toMatchObject({
      mistake: 'accelAdded',
    });
    expect(r('vmax', { l: 1, angle: 60 }, Math.sqrt(20))).toMatchObject({
      mistake: 'speedNoCos',
    });
    expect(r('tension', { l: 1, angle: 60, m: 1 }, 10)).toMatchObject({
      mistake: 'tensionIsWeight',
    });
    expect(r('T', { l: 1 }, TF(1, 10)).status).toBe('correct');
  });
});
