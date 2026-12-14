import { checkLabTask } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { solvePulledBody } from '../mechanics/body.ts';
import { blockAt, minPull, newton, tableRun, type NewtonState } from './newton.ts';

const make = (p: Partial<NewtonState>): NewtonState =>
  newton.stateSchema.parse({ ...newton.defaultState(), ...p }) as NewtonState;
const solve = (s: NewtonState) => newton.solve(s);
const keys = (s: NewtonState) => solve(s).issues.map((i) => i.key);
const near = (a: number | undefined, b: number, eps = 1e-9) =>
  expect(Math.abs((a ?? NaN) - b)).toBeLessThanOrEqual(eps * Math.max(1, Math.abs(b)));
const link = (ask: string, values: Record<string, number>, options = {}) => ({
  ask,
  values,
  options,
});

describe('pulled body solver (ADR-0010)', () => {
  it('static friction balances the pull, then the block slides', () => {
    const rest = solvePulledBody({ m: 1, g: 10, F: 2, beta: 0, muS: 0.3, muK: 0.3 });
    expect(rest.moves).toBe(false);
    near(rest.friction, 2);
    near(rest.fStaticMax, 3);
    const go = solvePulledBody({ m: 1, g: 10, F: 5, beta: 0, muS: 0.3, muK: 0.3 });
    near(go.a, 2);
    near(go.friction, 3);
  });

  it('a pull at an angle lowers N; a push down raises it; a strong pull lifts the block', () => {
    near(solvePulledBody({ m: 2, g: 10, F: 10, beta: 30, muS: 0, muK: 0 }).N, 15);
    near(solvePulledBody({ m: 2, g: 10, F: 10, beta: -30, muS: 0, muK: 0 }).N, 25);
    expect(solvePulledBody({ m: 1, g: 10, F: 30, beta: 60, muS: 0.2, muK: 0.2 }).detached).toBe(
      true,
    );
  });

  it('a sliding block slows down with the kinetic friction and stops', () => {
    const r = solvePulledBody({ m: 1, g: 10, F: 0, beta: 0, muS: 0.2, muK: 0.2, v0: 4 });
    near(r.a1, -2);
    near(r.tStop!, 2);
    expect(r.moves).toBe(false);
  });
});

describe('newton (Ф-06)', () => {
  it('the default: 2 N do not move 1 kg at μ = 0,3 — the friction is 2 N, not μmg', () => {
    const sol = solve(newton.defaultState());
    near(sol.values.friction, 2);
    near(sol.values.frictionMax, 0.3 * 9.8);
    near(sol.values.a, 0);
    expect(sol.issues.map((i) => i.key)).toContain('staticHolds');
    expect(newton.mistake!(newton.defaultState(), 'friction', 2.94)).toBe('staticIsMuN');
  });

  it('F = ma with friction, the pull at an angle, the least pull to start', () => {
    const s = make({ m: 2, F: 10, beta: 30, muS: 0.2, muK: 0.2, g: 10 });
    const v = solve(s).values;
    near(v.N, 15);
    near(v.a, (10 * Math.cos(Math.PI / 6) - 0.2 * 15) / 2);
    near(v.Fmin, (0.2 * 20) / (Math.cos(Math.PI / 6) + 0.2 * 0.5));
    near(minPull(2, 10, 0.2, 0)!, 4);
    expect(newton.mistake!(s, 'N', 20)).toBe('nIsMg');
    const flat = make({ m: 2, F: 10, muS: 0.2, muK: 0.2, g: 10 });
    expect(newton.mistake!(flat, 'a', 5)).toBe('frictionForgotten');
  });

  it('the speed and the path after T; braking by friction to a stop', () => {
    const s = make({ m: 1, F: 5, muS: 0.3, muK: 0.3, g: 10, T: 2 });
    near(solve(s).values.v, 4);
    near(solve(s).values.s, 4);
    const brake = make({ m: 1, F: 0, muS: 0.2, muK: 0.2, g: 10, v0: 4, T: 5 });
    const v = solve(brake).values;
    near(v.tStop, 2);
    near(v.sStop, 4);
    near(v.s, 4);
    near(blockAt(brake, tableRun(brake), 1).v, 2);
  });

  it('the elevator: P = m(g + a); a cable cannot push', () => {
    const up = make({ scene: 'elevator', m: 60, aLift: 2, g: 10 });
    near(solve(up).values.P, 720);
    expect(newton.mistake!(up, 'P', 480)).toBe('liftSign');
    expect(newton.mistake!(up, 'P', 600)).toBe('weightIsMg');
    near(solve(make({ scene: 'elevator', m: 60, aLift: -10, g: 10 })).values.P, 0);
    expect(keys(make({ scene: 'elevator', m: 60, aLift: -12, g: 10 }))).toEqual(['cableNoPush']);
  });

  it('third law: both dynamometers show the same; over the range — «зашкал»', () => {
    const v = solve(make({ scene: 'pair', F: 4, dyn: 5 })).values;
    near(v.F1, 4);
    near(v.F2, 4);
    expect(keys(make({ scene: 'pair', F: 7, dyn: 5 }))).toContain('dynOverflow');
  });

  it('so it cannot be: μ < 0, the kinetic μ above the static one', () => {
    expect(keys(make({ muS: -0.1, muK: -0.1 }))).toEqual(['muNegative']);
    expect(keys(make({ muS: 0.2, muK: 0.3 }))).toEqual(['muKineticOver']);
  });

  it('a task link: unknown μ, F or m from the uniform motion or the acceleration', () => {
    // Uniform pull of 6 N, 2 kg, g = 10: μ = 0,3.
    expect(checkLabTask(newton, link('mu', { m: 2, F: 6 }, { uniform: true }), 0.3).status).toBe(
      'correct',
    );
    // Uniform, μ = 0,2, 5 kg: the dynamometer shows 10 N.
    expect(checkLabTask(newton, link('F', { m: 5, mu: 0.2 }, { uniform: true }), 10).status).toBe(
      'correct',
    );
    // a = 2 m/s², 3 kg, μ = 0,1: F = 6 + 3 = 9 N.
    expect(checkLabTask(newton, link('F', { m: 3, a: 2, mu: 0.1 }), 9).status).toBe('correct');
    // Weight in an elevator going up with a = 2: 60·12 = 720 N.
    expect(
      checkLabTask(newton, link('P', { m: 60, a: 2 }, { scene: 'elevator' }), 720).status,
    ).toBe('correct');
  });
});
