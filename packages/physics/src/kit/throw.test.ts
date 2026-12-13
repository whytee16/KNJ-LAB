import { checkLabTask } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { aimAngles, bestReach, deriveThrow, throwLab, type ThrowState } from './throw.ts';

const make = (p: Record<string, unknown>): ThrowState =>
  throwLab.stateSchema.parse({ ...throwLab.defaultState(), ...p }) as ThrowState;
const one = (b: Record<string, number>, p: Record<string, unknown> = {}) =>
  make({ bodies: [{ v0: 0, angle: 0, h: 0, delay: 0, ...b }], ...p });
const solve = (s: ThrowState) => throwLab.solve(s);
const keys = (s: ThrowState) => solve(s).issues.map((i) => i.key);
const near = (a: number | undefined, b: number, eps = 1e-6) =>
  expect(Math.abs((a ?? NaN) - b)).toBeLessThanOrEqual(eps * Math.max(1, Math.abs(b)));

describe('throw (Ф-03)', () => {
  it('a throw at an angle from the ground: L = v0²·sin2α/g, H = v0²·sin²α/(2g), t = 2v0·sinα/g', () => {
    const v = solve(one({ v0: 20, angle: 30 }, { g: 10 })).values;
    near(v.L, (400 * Math.sin(Math.PI / 3)) / 10);
    near(v.H, (400 * 0.25) / 20);
    near(v.tFlight, 2);
    near(v.tUp, 1);
    near(v.vTop, 20 * Math.cos(Math.PI / 6));
    near(v.vEnd, 20);
    near(v.impactAngle, 30);
    // The free-mode start: 20 m/s at 45°, g = 9,8.
    near(solve(throwLab.defaultState()).values.L, 400 / 9.8);
  });

  it('free fall, a throw up and down, a horizontal throw from a tower', () => {
    const fall = solve(one({ h: 45 }, { g: 10 })).values;
    near(fall.tFlight, 3);
    near(fall.vEnd, 30);
    near(fall.L, 0);
    const up = solve(one({ v0: 20, angle: 90 }, { g: 10 })).values;
    near(up.rise, 20);
    near(up.tFlight, 4);
    const down = solve(one({ v0: 10, angle: -90, h: 15 }, { g: 10 })).values;
    near(down.vEnd, 20);
    near(down.tFlight, 1);
    const hor = solve(one({ v0: 10, angle: 0, h: 20 }, { g: 10 })).values;
    near(hor.tFlight, 2);
    near(hor.L, 20);
    near(hor.vEnd, Math.sqrt(100 + 400));
    expect(hor.tUp).toBeUndefined();
  });

  it('a throw down (or horizontal) from zero height: the body is on the ground at once', () => {
    expect(keys(one({ v0: 10, angle: -30 }))).toEqual(['onGround']);
    expect(keys(one({ v0: 0 }))).toEqual(['onGround']);
    expect(solve(one({ v0: 10, angle: -30 })).values).toEqual({});
  });

  it('the probe time, the height mark, the n-th second and the last second', () => {
    const s = one({ v0: 30, angle: 90 }, { g: 10, t: 2, mark: 25, n: 2 });
    const v = solve(s).values;
    near(v.yAt, 40);
    near(v.vyAt, 10);
    near(v.tMarkUp, 1);
    near(v.tMarkDown, 5);
    near(v.vMark, 20);
    // From 1 s to 2 s the ball rises from 25 m to 40 m.
    near(v.sN, 15, 1e-6);
    // A fall from 45 m: the last second covers 45 − 20 = 25 m; the 3rd second — 25 m.
    const f = solve(one({ h: 45 }, { g: 10, n: 3 })).values;
    near(f.sLast, 25, 1e-6);
    near(f.sN, 25, 1e-6);
    expect(throwLab.mistake!(one({ h: 45 }, { g: 10, n: 3 }), 'sN', 45)).toBe('nthWhole');
    expect(keys(one({ h: 45 }, { g: 10, n: 4 }))).toContain('nBeyondFlight');
    expect(keys(one({ v0: 10, angle: 90 }, { g: 10, t: 5 }))).toContain('landedBefore');
  });

  it('the trap: an unreachable target says how far the best angle reaches', () => {
    const s = make({ g: 10, bodies: [{ v0: 20, angle: 45, h: 0 }], target: { x: 50, y: 0 } });
    const sol = solve(s);
    const u = sol.issues.find((i) => i.key === 'throwUnreachable');
    expect(u?.kind).toBe('accident');
    expect(u?.vars).toMatchObject({ L: 40, deg: 45 });
    expect(sol.values.aimLow).toBeUndefined();
    // From a tower the best angle is below 45°.
    const b = bestReach(20, 20, 0, 10);
    expect(b.deg).toBeLessThan(45);
    near(b.L, 2 * Math.sqrt(400 + 400));
    expect(keys(make({ g: 10, bodies: [{ v0: 10 }], target: { x: 1, y: 100 } }))).toContain(
      'throwTooHigh',
    );
  });

  it('the angle to hit a target: two angles, both land on it', () => {
    const aim = aimAngles(20, 0, 20 * Math.sqrt(3), 0, 10)!;
    near(aim.low, 30, 1e-9);
    near(aim.high, 60, 1e-9);
    const s = make({
      g: 10,
      bodies: [{ v0: 20, angle: aim.high, h: 0 }],
      target: { x: 20 * Math.sqrt(3), y: 0 },
    });
    expect(keys(s)).toContain('targetHit');
    const miss = make({ g: 10, bodies: [{ v0: 20, angle: 45 }], target: { x: 30, y: 0 } });
    expect(keys(miss)).toContain('targetAbove');
  });

  it('a wall stops the flight; a high throw clears it', () => {
    const low = make({ g: 10, bodies: [{ v0: 20, angle: 10 }], wall: { x: 10, height: 5 } });
    const sol = solve(low);
    expect(sol.issues.find((i) => i.key === 'wallHit')?.kind).toBe('accident');
    near(sol.values.L, 10);
    const high = make({ g: 10, bodies: [{ v0: 20, angle: 45 }], wall: { x: 10, height: 5 } });
    expect(keys(high)).toContain('wallCleared');
    near(solve(high).values.L, 40);
  });

  it('two balls: the meeting in the air, the gap, the landing difference', () => {
    // From one point: 20 m/s up, then after 1 s another at 20 m/s: they meet at t = 2,5 s.
    const s = make({
      g: 10,
      bodies: [
        { v0: 20, angle: 90, h: 0 },
        { v0: 20, angle: 90, h: 0, delay: 1 },
      ],
      t: 2,
    });
    const v = solve(s).values;
    near(v.meetTime, 2.5);
    near(v.meetY, 20 * 2.5 - 5 * 6.25);
    near(v.gap, 20 * 2 - 20 - (20 - 5));
    // One up and one down at 10 m/s from 30 m: the landings differ by 2v/g = 2 s.
    const two = make({
      g: 10,
      bodies: [
        { v0: 10, angle: -90, h: 30 },
        { v0: 10, angle: 90, h: 30 },
      ],
    });
    near(solve(two).values.dtLand, 2);
    expect(keys(two)).toContain('noMeeting');
  });

  it('the unknown speed or height from the flight time, range, height or final speed', () => {
    near(deriveThrow({ v0: 0, angle: -90, g: 10, T: 3 }).h, 45);
    near(deriveThrow({ angle: 45, g: 10, L: 40 }).v0, 20, 1e-9);
    near(deriveThrow({ angle: 90, g: 10, T: 4 }).v0, 20);
    near(deriveThrow({ angle: 0, h: 20, g: 10, L: 30 }).v0, 15, 1e-9);
    near(deriveThrow({ angle: 90, g: 10, H: 20 }).v0, 20);
    near(deriveThrow({ v0: 10, angle: 0, g: 10, v: Math.sqrt(500) }).h, 20);
    // Data that contradict each other: the lab says «так быть не может».
    const s = throwLab.fromPreset({ values: { v0: 20, angle: 45, h: 0, L: 50 }, options: {} });
    expect(keys(s)).toContain('throwConflictL');
  });

  it('typical mistakes', () => {
    const s = one({ v0: 20, angle: 30 }, { g: 10 });
    expect(throwLab.mistake!(s, 'tFlight', 1)).toBe('riseForFlight');
    expect(throwLab.mistake!(s, 'H', 10)).toBe('noTwoInRise');
    expect(throwLab.mistake!(s, 'H', 15)).toBe('sinCosSwap');
    expect(throwLab.mistake!(s, 'H', 5)).toBeNull();
    const tower = one({ v0: 20, angle: 30, h: 20 }, { g: 10 });
    expect(throwLab.mistake!(tower, 'H', 5)).toBe('towerForgotten');
    expect(throwLab.mistake!(tower, 'tFlight', 2)).toBe('towerForgotten');
  });

  it('a task link: the bank values check the answer on the server', () => {
    const r = checkLabTask(
      throwLab,
      { ask: 'H', values: { L: 40, angle: 45, g: 10 }, options: {} },
      10,
    );
    expect(r.status).toBe('correct');
    const t = checkLabTask(
      throwLab,
      { ask: 'h', values: { v0: 0, angle: -90, T: 3 }, options: {} },
      45,
    );
    expect(t.status).toBe('correct');
  });
});
