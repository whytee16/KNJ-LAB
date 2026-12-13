import { checkLabTask } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { accel, deriveMotion, meeting, reachTime, type AccelState } from './accel.ts';

const make = (p: Record<string, unknown>): AccelState =>
  accel.stateSchema.parse({ ...accel.defaultState(), ...p }) as AccelState;
const keys = (s: AccelState) => accel.solve(s).issues.map((i) => i.key);
const near = (a: number | undefined, b: number, eps = 1e-6) =>
  expect(Math.abs((a ?? NaN) - b)).toBeLessThanOrEqual(eps * Math.max(1, Math.abs(b)));

describe('accel (Ф-02)', () => {
  it('a braking car: stop time, braking distance, the stop line', () => {
    const v = accel.solve(accel.defaultState()).values;
    near(v.tStop, 5);
    near(v.brakeDist, 50);
    near(v.path, 50);
    near(v.v, 0);
    near(v.tGate1, (20 - Math.sqrt(400 - 160)) / 4);
    expect(keys(accel.defaultState())).toContain('stopBefore');
  });

  it('the trap: the path for 10 s when the car stopped on the 6th second', () => {
    const s = make({ bodies: [{ vehicle: 'car', x0: 0, v0: 15, a: -2.5 }], T: 10, gates: [] });
    const sol = accel.solve(s);
    near(sol.values.tStop, 6);
    near(sol.values.path, 45);
    expect(sol.issues.find((i) => i.key === 'stoppedAt')?.vars).toMatchObject({ t: 6 });
    // v0·t + at²/2 = 150 − 125 = 25 m: the stop is ignored.
    expect(accel.mistake!(s, 'path', 25)).toBe('stopIgnored');
    expect(accel.mistake!(s, 'path', 45)).toBeNull();
  });

  it('constant acceleration turns the body back, like a body thrown up', () => {
    const s = make({
      mode: 'const',
      bodies: [{ vehicle: 'cart', x0: 0, v0: 20, a: -10 }],
      T: 3,
      gates: [],
      stopLine: undefined,
    });
    const v = accel.solve(s).values;
    near(v.x, 15);
    near(v.path, 25);
    near(v.v, -10);
    expect(keys(s)).toContain('turnsBack');
  });

  it('the path in the n-th second from rest is a(2n − 1)/2', () => {
    const s = make({ bodies: [{ vehicle: 'cart', x0: 0, v0: 0, a: 2 }], T: 5, n: 5, gates: [] });
    near(accel.solve(s).values.sN, 9);
    expect(accel.mistake!(s, 'sN', 25)).toBe('nthWhole');
  });

  it('meeting: a uniform car overtaken by one starting from rest at 2v/a', () => {
    const a = { vehicle: 'car' as const, x0: 0, v0: 10, a: 0, start: 0 };
    const b = { vehicle: 'car' as const, x0: 0, v0: 0, a: 0.5, start: 0 };
    const m = meeting(a, b, 'brake')!;
    near(m.t, 40, 1e-9);
    const s = accel.fromPreset({ values: { v0: 10, a: 0, v0_2: 0, a_2: 0.5 }, options: {} });
    near(accel.solve(s).values.meetTime, 40, 1e-9);
    near(accel.solve(s).values.vMeet2, 20, 1e-9);
    expect(s.T).toBeGreaterThanOrEqual(40);
  });

  it('unknowns are found from the data of the task', () => {
    near(deriveMotion({ v0: 0, v: 20, T: 10 }).a, 2);
    near(deriveMotion({ v0: 0, a: 2, s: 100 }).T, 10);
    near(deriveMotion({ T: 10, v: 0, s: 50 }).v0, 10);
    near(deriveMotion({ v0: 5, v: 15, s: 100 }).a, 1);
    // km/h: 36 → 72 km/h in 5 s is 2 m/s².
    const s = accel.fromPreset({
      values: { v0: 36, v: 72, t: 5 },
      options: { units: 'kmh', mode: 'const' },
    });
    near(accel.solve(s).values.a, 2);
    expect(accel.mistake!(s, 'a', 7.2)).toBe('kmhNotConverted');
  });

  it('contradictory data are refused', () => {
    // From rest with 2 m/s² for 10 s the car does 100 m, not 120 m.
    const s = accel.fromPreset({ values: { v0: 0, a: 2, t: 10, s: 120 }, options: {} });
    expect(keys(s)).toContain('dataConflictS');
    // Braking from 10 m/s at 1 m/s² it stops after 50 m: 80 m in 20 s is impossible.
    const t = accel.fromPreset({ values: { v0: 10, a: -1, t: 20, s: 80 }, options: {} });
    expect(keys(t)).toContain('dataConflictS');
  });

  it('the obstacle: a crash with the speed at the impact', () => {
    const s = make({
      bodies: [{ vehicle: 'car', x0: 0, v0: 20, a: -4 }],
      obstacle: 42,
      stopLine: undefined,
    });
    const sol = accel.solve(s);
    expect(sol.issues.find((i) => i.key === 'crash')?.kind).toBe('accident');
    near(sol.values.vCrash, Math.sqrt(400 - 8 * 42));
    near(sol.values.x, 42);
    expect(reachTime(s.bodies[0]!, 'brake', 60)).toBeNull();
  });

  it('typical mistakes: no half, the sign of the braking acceleration', () => {
    const s = make({
      bodies: [{ vehicle: 'car', x0: 0, v0: 10, a: 2 }],
      T: 5,
      gates: [],
      stopLine: undefined,
    });
    expect(accel.mistake!(s, 'path', 100)).toBe('noHalf');
    const b = make({
      bodies: [{ vehicle: 'car', x0: 0, v0: 20, a: -2 }],
      T: 5,
      gates: [],
      stopLine: undefined,
    });
    expect(accel.mistake!(b, 'path', 125)).toBe('accelSign');
    expect(accel.mistake!(b, 'brakeDist', 200)).toBe('noHalf');
  });

  it('checks a task answer through the lab link', () => {
    const r = checkLabTask(
      accel,
      { ask: 'brakeDist', values: { v0: 72, a: -5 }, options: { units: 'kmh' } },
      40,
    );
    expect(r.status).toBe('correct');
  });
});
