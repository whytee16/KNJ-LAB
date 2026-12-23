import { describe, expect, it } from 'vitest';
import { energy, energyStateSchema, solveEnergy, type EnergyState } from './energy.ts';

const st = (raw: Record<string, unknown>): EnergyState => energyStateSchema.parse(raw);
const keys = (s: EnergyState) => solveEnergy(s).issues.map((i) => i.key);
const m = (s: EnergyState, ask: string, x: number) => energy.mistake!(s, ask, x);
const wk = (w: Record<string, unknown>, g = 10) => st({ scene: 'work', g, work: w });
const en = (e: Record<string, unknown>) => st({ scene: 'energy', energy: e });
const br = (b: Record<string, unknown>) => st({ scene: 'brake', brake: b });

describe('work and power', () => {
  it('a force at 60° does half the work; power from the time', () => {
    const s = wk({ mode: 'force', F: 100, alpha: 60, s: 10, t: 5 });
    const v = solveEnergy(s).values;
    expect(v.A).toBeCloseTo(500, 9);
    expect(v.P).toBeCloseTo(100, 9);
    expect(m(s, 'A', 1000)).toBe('enCos');
    expect(m(s, 'P', 2500)).toBe('enPowerTime');
  });
  it('friction does negative work; power from the speed', () => {
    const s = wk({ mode: 'force', F: 20, alpha: 180, s: 5, t: undefined });
    expect(solveEnergy(s).values.A).toBeCloseTo(-100, 9);
    expect(keys(s)).toContain('energy.negativeWork');
    expect(m(s, 'A', 100)).toBe('enSign');
    const p = wk({ mode: 'force', F: 600, alpha: 0, s: 10, t: undefined, v: 2 });
    expect(solveEnergy(p).values.P).toBeCloseTo(1200, 9);
  });
  it('lifting a load: evenly, with an acceleration, by a motor with an efficiency', () => {
    const s = wk({ mode: 'lift', m: 50, h: 3, t: 6 });
    expect(solveEnergy(s).values.A).toBeCloseTo(1500, 9);
    expect(solveEnergy(s).values.P).toBeCloseTo(250, 9);
    const a = wk({ mode: 'lift', m: 10, h: 2, a: 2, t: undefined });
    expect(solveEnergy(a).values.A).toBeCloseTo(240, 9);
    expect(m(a, 'A', 200)).toBe('enLiftAccel');
    const mo = wk({ mode: 'lift', m: 100, h: 10, t: undefined, P: 2000, eta: 50 });
    const v = solveEnergy(mo).values;
    expect(v.t).toBeCloseTo(10, 9);
    expect(v.vLift).toBeCloseTo(1, 9);
    const sp = wk({ mode: 'lift', m: 100, h: 10, t: undefined, v: 0.5 });
    expect(solveEnergy(sp).values.P).toBeCloseTo(500, 9);
  });
  it('g = 9,8 as the task says', () => {
    const s = wk({ mode: 'lift', m: 10, h: 1, t: 1 }, 9.8);
    expect(solveEnergy(s).values.A).toBeCloseTo(98, 9);
    expect(m(s, 'A', 100)).toBe('enGravity');
  });
});

describe('conservation of energy', () => {
  it('a fall and a throw: the speed depends only on the heights', () => {
    const s = en({ path: 'throw', m: 2, h0: 20, v0: 0, h1: 0 });
    const v = solveEnergy(s).values;
    expect(v.Ep0).toBeCloseTo(400, 9);
    expect(v.v1).toBeCloseTo(20, 9);
    expect(m(s, 'v1', 400)).toBe('enSqrt');
    const t = en({ path: 'throw', m: 1, h0: 15, v0: 10, h1: 0 });
    expect(solveEnergy(t).values.v1).toBeCloseTo(20, 9);
    expect(solveEnergy(t).values.hmax).toBeCloseTo(20, 9);
    expect(m(t, 'v1', Math.sqrt(300))).toBe('enV0');
    expect(m(t, 'hmax', 5)).toBe('enStartHeight');
    expect(m(t, 'v1', 10 + Math.sqrt(300))).toBe('enAddSpeeds');
  });
  it('up from the ground: the top and the height where Ek = Ep', () => {
    const v = solveEnergy(en({ path: 'throw', h0: 0, v0: 20 })).values;
    expect(v.hmax).toBeCloseTo(20, 9);
    expect(v.hEqual).toBeCloseTo(10, 9);
  });
  it('a measured speed: the rest went to resistance', () => {
    const s = en({ path: 'throw', m: 2, h0: 5, v0: 0, vReal: 8 });
    const v = solveEnergy(s).values;
    expect(v.loss).toBeCloseTo(100 - 64, 9);
    expect(v.Ares).toBeCloseTo(-36, 9);
    expect(keys(en({ path: 'throw', h0: 5, vReal: 20 }))).toContain('energy.realFaster');
    expect(keys(en({ path: 'throw', h0: 5, h1: 10 }))).toContain('energy.tooHigh');
  });
  it('a slope with friction and a flat run', () => {
    const s = en({ path: 'slope', m: 1, h: 3, l: 5, mu: 0.25, muFlat: 0.2 });
    const v = solveEnergy(s).values;
    expect(v.Afr).toBeCloseTo(-10, 9);
    expect(v.v1).toBeCloseTo(Math.sqrt(40), 9);
    expect(v.sStop).toBeCloseTo(10, 9);
    expect(m(s, 'Afr', -12.5)).toBe('enFrictionCos');
    expect(m(s, 'v1', Math.sqrt(60))).toBe('enFrictionForgot');
    expect(keys(en({ path: 'slope', h: 3, l: 5, mu: 0.8 }))).toContain('energy.stuck');
    expect(keys(en({ path: 'slope', h: 6, l: 5 }))).toContain('energy.slopeShape');
  });
  it('a pendulum: the speed at the bottom and the tension 3mg from the horizontal', () => {
    const s = en({ path: 'pendulum', m: 0.5, L: 2, angle: 90 });
    expect(solveEnergy(s).values.v1).toBeCloseTo(Math.sqrt(40), 9);
    expect(solveEnergy(s).values.T).toBeCloseTo(15, 9);
    expect(m(s, 'T', 5)).toBe('enTension');
    const a = en({ path: 'pendulum', L: 2, angle: 60 });
    expect(solveEnergy(a).values.v1).toBeCloseTo(Math.sqrt(20), 9);
    expect(m(a, 'v1', Math.sqrt(40))).toBe('enPendulumHeight');
    const h = en({ path: 'pendulum', L: 1, hBob: 0.2 });
    expect(solveEnergy(h).values.v1).toBeCloseTo(2, 9);
  });
  it('a spring shoots a ball sideways or up', () => {
    const s = en({ path: 'spring', k: 400, x: 0.05, m: 0.01 });
    const v = solveEnergy(s).values;
    expect(v.Espring).toBeCloseTo(0.5, 9);
    expect(v.v1).toBeCloseTo(10, 9);
    expect(m(s, 'Espring', 1)).toBe('enSpringHalf');
    const u = en({ path: 'spring', k: 400, x: 0.05, m: 0.01, up: true });
    expect(solveEnergy(u).values.hUp).toBeCloseTo(5, 9);
  });
  it('the path keeps the total energy', () => {
    const p = solveEnergy(en({ path: 'slope', m: 1, h: 3, l: 5, mu: 0.25, muFlat: 0.2 })).path;
    for (const q of p) expect(q.Ep + q.Ek + q.Q).toBeCloseTo(30, 6);
  });
});

describe('the work–energy theorem', () => {
  it('a car brakes: the distance from the force, the friction coefficient', () => {
    const s = br({ m: 1000, v1: 20, v2: 0, F: 5000 });
    const v = solveEnergy(s).values;
    expect(v.A).toBeCloseTo(-200000, 6);
    expect(v.s).toBeCloseTo(40, 9);
    expect(v.mu).toBeCloseTo(0.5, 9);
    expect(m(s, 's', 2)).toBe('enSqrt');
  });
  it('a bullet through a board: the mean force', () => {
    const s = br({ m: 0.01, v1: 500, v2: 300, s: 0.05, F: undefined });
    expect(solveEnergy(s).values.F).toBeCloseTo(16000, 6);
    expect(solveEnergy(s).values.A).toBeCloseTo(-800, 6);
  });
  it('speeding up: the work of the net force', () => {
    expect(solveEnergy(br({ m: 2, v1: 3, v2: 5, F: undefined })).values.A).toBeCloseTo(16, 9);
  });
  it('stops before the end of the distance; nothing to go on; a conflict', () => {
    expect(keys(br({ m: 1, v1: 2, v2: undefined, s: 10, F: 5 }))).toContain('energy.stopsBefore');
    expect(keys(br({ m: 1, v1: 2, v2: undefined, F: undefined }))).toContain('energy.needBrake');
    expect(keys(br({ m: 1, v1: 2, v2: 0, s: 1, F: 5 }))).toContain('energy.brakeConflict');
  });
});
