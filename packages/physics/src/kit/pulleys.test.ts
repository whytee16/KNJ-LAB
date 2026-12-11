import { checkLabTask, isBlocked } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { pulleyStateAt, pulleys, runPulleys, type PulleysState } from './pulleys.ts';

const base = (s: Partial<PulleysState>): PulleysState => ({
  ...pulleys.defaultState(),
  ...s,
});
const solve = (s: Partial<PulleysState>) => pulleys.solve(base(s));

describe('Ф-08 pulleys: textbook formulas', () => {
  it('Atwood machine: a = (m1 − m2)g/(m1 + m2), T = 2m1m2g/(m1 + m2)', () => {
    const { values } = solve({ scheme: 'atwood', m1: 3, m2: 2, g: 10 });
    expect(values.a).toBeCloseTo(2, 10);
    expect(values.a2).toBeCloseTo(2, 10);
    expect(values.T).toBeCloseTo(24, 10);
  });

  it('a massive pulley (disk) adds M/2 to the inertia; the tensions differ', () => {
    const { values } = solve({ scheme: 'atwood', m1: 3, m2: 2, g: 10, pulleyMass: 2 });
    expect(values.a).toBeCloseTo(10 / 6, 10);
    expect(values.T).toBeCloseTo(3 * (10 - 10 / 6), 10);
    expect(values.T2).toBeCloseTo(2 * (10 + 10 / 6), 10);
  });

  it('fixed pulley changes only the direction; movable gives 2×, a polyspast n×', () => {
    expect(solve({ scheme: 'fixed', m1: 5 }).values.Feq).toBeCloseTo(50, 10);
    const mov = solve({ scheme: 'movable', m1: 5, lift: 0.5 }).values;
    expect(mov.Feq).toBeCloseTo(25, 10);
    expect(mov.gain).toBeCloseTo(2, 10);
    expect(mov.handPath).toBeCloseTo(1, 10);
    // The golden rule: the work of the hand equals m g h.
    expect(mov.work).toBeCloseTo(5 * 10 * 0.5, 10);
    expect(solve({ scheme: 'polyspast', m1: 12, n: 4 }).values.Feq).toBeCloseTo(30, 10);
  });

  it('a hand force above the weight share lifts the load', () => {
    // Movable pulley, m = 5 kg, F = 30 N: 5a = 2·30 − 50, the load goes up at 2 m/s².
    const run = runPulleys(base({ scheme: 'movable', m1: 5, F: 30 }));
    expect(run.start!.a.L1).toBeCloseTo(-2, 10);
    expect(run.start!.T.r1).toBeCloseTo(30, 10);
  });

  it('block on a table and a hanging load, with and without friction', () => {
    const free = solve({ scheme: 'table', m1: 3, m2: 1, mu: 0, g: 10 }).values;
    expect(free.a).toBeCloseTo(2.5, 10);
    expect(free.T).toBeCloseTo(7.5, 10);
    const rough = solve({ scheme: 'table', m1: 3, m2: 1, mu: 0.2, g: 10 }).values;
    expect(rough.a).toBeCloseTo((10 - 6) / 4, 10);
    expect(rough.friction).toBeCloseTo(6, 10);
  });

  it('static friction holds the system when the load is too light', () => {
    const r = solve({ scheme: 'table', m1: 3, m2: 0.5, mu: 0.3, g: 10 });
    expect(r.values.a).toBe(0);
    expect(r.values.T).toBeCloseTo(5, 10);
    expect(r.values.friction).toBeCloseTo(5, 10);
    expect(r.issues.map((i) => i.key)).toContain('frictionHolds');
  });

  it('incline: the block slides down when it outweighs the load', () => {
    // m1 = 4 on 30°, μ = 0: 4·10·0.5 = 20 N down the slope vs 1·10 = 10 N; a = 10/5 = 2.
    const r = runPulleys(base({ scheme: 'incline', m1: 4, m2: 1, angle: 30, mu: 0 }));
    expect(r.start!.a.B1).toBeCloseTo(-2, 10);
    expect(r.start!.T.r1).toBeCloseTo(12, 10);
  });

  it('movable pulley with a second load: the ropes tie a₂ = −2a₁', () => {
    const r = runPulleys(base({ scheme: 'movableAtwood', m1: 2, m2: 2, g: 10 }));
    const { a, T } = r.start!;
    expect(a.L2).toBeCloseTo(-2 * a.L1!, 10);
    expect(2 * a.L1! + a.L2!).toBeCloseTo(0, 12);
    // m1 a1 = m1 g − 2T, m2 a2 = m2 g − T.
    expect(2 * a.L1!).toBeCloseTo(20 - 2 * T.r1!, 10);
    expect(2 * a.L2!).toBeCloseTo(20 - T.r1!, 10);
  });
});

describe('Ф-08 pulleys: events and accidents', () => {
  it('a load touching the floor stops; the light one flies on with a slack rope', () => {
    const r = runPulleys(base({ scheme: 'atwood', m1: 3, m2: 2, g: 10, drop: 1 }));
    // 1 m at 2 m/s²: t = 1 s.
    expect(r.phases[0]!.t1).toBeCloseTo(1, 10);
    expect(r.issues.map((i) => i.key)).toContain('loadOnFloor');
    const after = pulleyStateAt(r, 'L2', 1.1);
    expect(after.a).toBeCloseTo(10, 10); // free flight: only gravity (down is +)
    expect(after.v).toBeLessThan(0); // still going up
  });

  it('the path in a given time: «за 1 с груз прошёл 1 м, значит a = 2 м/с²»', () => {
    expect(solve({ scheme: 'atwood', m1: 3, m2: 2, g: 10, time: 0.5 }).values.path).toBeCloseTo(
      0.25,
      10,
    );
  });

  it('a rope weaker than the tension breaks and the loads fall', () => {
    const r = runPulleys(base({ scheme: 'atwood', m1: 30, m2: 20, g: 10, strength: 100 }));
    expect(r.issues.find((i) => i.key === 'ropeBroke')?.kind).toBe('accident');
    expect(r.broken).toEqual(['r1']);
    expect(pulleyStateAt(r, 'L2', 0.1).a).toBeCloseTo(10, 10);
    expect(isBlocked(r.issues)).toBe(false);
  });

  it('task check and typical mistakes', () => {
    const link = {
      code: 'pulleys',
      ask: 'a',
      values: { m1: 3, m2: 2 },
      options: { scheme: 'atwood' },
    };
    expect(checkLabTask(pulleys, link, 2).status).toBe('correct');
    const m = checkLabTask(pulleys, link, 10 / 3);
    expect(m).toEqual({ status: 'mistake', mistake: 'massOfOneBody' });
    const tl = { ...link, ask: 'T' };
    expect(checkLabTask(pulleys, tl, 30)).toEqual({
      status: 'mistake',
      mistake: 'tensionIsWeight',
    });
    const mv = { code: 'pulleys', ask: 'Feq', values: { m1: 5 }, options: { scheme: 'movable' } };
    expect(checkLabTask(pulleys, mv, 50)).toEqual({ status: 'mistake', mistake: 'noForceGain' });
    const hp = {
      code: 'pulleys',
      ask: 'handPath',
      values: { m1: 5, lift: 2 },
      options: { scheme: 'movable' },
    };
    expect(checkLabTask(pulleys, hp, 2)).toEqual({ status: 'mistake', mistake: 'noPathLoss' });
    const tb = {
      code: 'pulleys',
      ask: 'a',
      values: { m1: 3, m2: 1, mu: 0.2 },
      options: { scheme: 'table' },
    };
    expect(checkLabTask(pulleys, tb, 2.5)).toEqual({
      status: 'mistake',
      mistake: 'frictionIgnored',
    });
  });
});
