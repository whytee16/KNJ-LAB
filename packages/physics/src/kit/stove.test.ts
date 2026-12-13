import { checkLabTask } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { stages, stove, stoveAt, type StoveState } from './stove.ts';

const make = (p: Partial<StoveState>) =>
  ({
    ...stove.defaultState(),
    vessel: 'none',
    mv: 0,
    ...p,
  }) as StoveState;
const keys = (s: StoveState) => stove.solve(s).issues.map((i) => i.key);
const near = (a: number | undefined, b: number, rel = 1e-9) =>
  expect(Math.abs((a ?? NaN) - b)).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(b)));

describe('stove (Ф-24)', () => {
  it('ice at −20 °C → water → steam: stage heats match the textbook', () => {
    const s = make({ content: 'ice', m: 1, t0: -20 });
    const q = stages(s).map((x) => x.Q);
    expect(q).toEqual([2100 * 20, 3.4e5, 4200 * 100, 2.3e6]);
    // In the middle of melting the temperature stays 0 °C.
    const mid = stoveAt(s, 42000 + 1.7e5);
    expect(mid.T).toBe(0);
    near(mid.melted, 0.5);
  });

  it('heating time with efficiency and the kettle task', () => {
    // 1 kg of water from 20 °C to 100 °C, 2 kW, 80 %: τ = 336 000 / 1600 = 210 s.
    const s = make({
      content: 'water',
      m: 1,
      t0: 20,
      P: 2000,
      eta: 0.8,
      target: 'temp',
      tTarget: 100,
    });
    const v = stove.solve(s).values;
    near(v.Qneed, 336000);
    near(v.tau, 210);
    expect(stove.mistake!(s, 'tau', 168)).toBe('etaIgnored');
  });

  it('unknown efficiency from the time it took', () => {
    const s = make({
      content: 'water',
      m: 1,
      t0: 20,
      P: 2000,
      time: 280,
      target: 'temp',
      tTarget: 100,
      etaUnknown: true,
    });
    near(stove.solve(s).values.eta, 60);
    expect(keys({ ...s, time: 100 })).toContain('etaOver100');
  });

  it('fuel: mass of gas to bring water to the boil', () => {
    // 2 kg from 20 °C, 50 %: Q = 672 kJ, m = 672 000 / (0,5 · 4,4·10⁷) ≈ 30,5 g.
    const s = make({
      heat: 'fuel',
      fuel: 'gas',
      eta: 0.5,
      content: 'water',
      m: 2,
      t0: 20,
      target: 'boil',
    });
    const s2 = { ...s, target: 'temp' as const, tTarget: 100 };
    near(stove.solve(s2).values.mFuel, 672000 / 2.2e7);
    // To boil away as well it takes L·m more.
    near(stove.solve(s).values.Qneed, 672000 + 4.6e6);
  });

  it('metals melt at their own temperature', () => {
    const s = make({ content: 'lead', m: 2, t0: 27, target: 'melt' });
    near(stove.solve(s).values.Qneed, 140 * 2 * 300 + 2.5e4 * 2);
    expect(stove.mistake!(s, 'Qneed', 50000)).toBe('heatingIgnored');
    expect(stove.mistake!(s, 'Qneed', 84000)).toBe('latentIgnored');
    expect(keys(make({ content: 'lead', t0: 400 }))).toContain('metalMolten');
  });

  it('the pot is heated too; an aluminium pot melts under copper', () => {
    const s = make({
      content: 'water',
      m: 1,
      t0: 20,
      vessel: 'aluminium',
      mv: 0.5,
      target: 'temp',
      tTarget: 100,
    });
    near(stove.solve(s).values.Qneed, (4200 + 460) * 80);
    expect(stove.mistake!(s, 'Qneed', 336000)).toBe('vesselIgnored');
    const cu = make({
      content: 'copper',
      m: 1,
      t0: 20,
      vessel: 'aluminium',
      mv: 0.3,
      P: 1e5,
      time: 600,
    });
    const sol = stove.solve(cu);
    expect(sol.issues.map((i) => i.key)).toContain('vesselMelts');
    expect(sol.values.tEnd).toBe(660);
  });

  it('water boils dry: heating stops with an accident', () => {
    const s = make({ content: 'water', m: 0.1, t0: 100, P: 2000, time: 600 });
    const sol = stove.solve(s);
    expect(sol.issues.map((i) => i.key)).toContain('boiledDry');
    near(sol.values.boiled, 0.1);
    near(sol.values.waterLeft, 0);
  });

  it('impossible starts and targets', () => {
    expect(keys(make({ content: 'ice', t0: 5 }))).toContain('iceAbove0');
    expect(keys(make({ content: 'water', t0: 20, target: 'temp', tTarget: 10 }))).toContain(
      'targetBelow',
    );
    expect(keys(make({ content: 'water', target: 'melt' }))).toContain('nothingToMelt');
  });

  it('task links check the answer in minutes and grams', () => {
    const link = {
      code: 'stove',
      values: { P: 1500, eta: 0.9, m: 1, t0: 20, tTarget: 100 },
      options: { content: 'water', target: 'temp' },
      ask: 'tau',
      unit: 'min',
    };
    // 336 000 / 1350 = 248,9 s = 4,15 min.
    expect(checkLabTask(stove, link, 336000 / 1350 / 60).status).toBe('correct');
    const gas = {
      code: 'stove',
      values: { eta: 0.5, m: 2, t0: 20, tTarget: 100 },
      options: { heat: 'fuel', fuel: 'gas', content: 'water', target: 'temp' },
      ask: 'mFuel',
      unit: 'g',
    };
    expect(checkLabTask(stove, gas, (672000 / 2.2e7) * 1000).status).toBe('correct');
  });
});
