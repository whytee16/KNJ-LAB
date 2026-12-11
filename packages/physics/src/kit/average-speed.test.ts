import { checkLabTask, isBlocked, labExpected, parseState } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { averageSpeed, bodyPathAt, bodyPositionAt, solveBody } from './average-speed.ts';

const preset = (values: Record<string, number>, options: Record<string, string> = {}) =>
  averageSpeed.fromPreset({ values, options });
const solve = (values: Record<string, number>, options: Record<string, string> = {}) =>
  averageSpeed.solve(preset(values, options));

describe('Ф-01 average speed: reference tasks', () => {
  it('two halves of the path: 30 and 60 km/h give 40, not 45', () => {
    const r = solve({ s1: 30, v1: 30, s2: 30, v2: 60 }, { units: 'kmh' });
    expect(r.values.vAvg! * 3.6).toBeCloseTo(40, 9);
    expect(r.issues).toEqual([]);
  });

  it('two halves of the time: average is the mean (60 and 40 → 50 km/h)', () => {
    const r = solve({ t1: 1, v1: 60, t2: 1, v2: 40 }, { units: 'kmh' });
    expect(r.values.vAvg! * 3.6).toBeCloseTo(50, 9);
  });

  it('a stop counts in the total time', () => {
    const r = solve({ s1: 600, v1: 6, v2: 0, t2: 60, s3: 900, t3: 100 });
    expect(r.values.path).toBe(1500);
    expect(r.values.time).toBe(260);
    expect(r.values.vAvg).toBeCloseTo(1500 / 260, 12);
  });

  it('turnaround: path and displacement differ', () => {
    const r = solve({ s1: 300, v1: 5, s2: 100, v2: 5, dir2: -1 });
    expect(r.values.path).toBe(400);
    expect(r.values.displacement).toBe(200);
    expect(r.explain.join(' ')).toContain('\\ne');
  });

  it('meeting of two bodies moving towards each other', () => {
    // 120 km apart, 50 and 70 km/h → 1 h, at 50 km from the first.
    const r = solve({ v1: 50, t1: 3, x0_2: 120, v_2: 70, dir_2: -1 }, { units: 'kmh' });
    expect(r.values.meetTime! / 3600).toBeCloseTo(1, 9);
    expect(r.values.meetX! / 1000).toBeCloseTo(50, 9);
  });

  it('overtaking with a later start', () => {
    // 1st: 10 m/s from t = 0; 2nd: 15 m/s from t = 10 s → meets at t = 30 s, x = 300 m.
    const r = solve({ v1: 10, t1: 100, v_2: 15, start_2: 10 });
    expect(r.values.meetTime).toBeCloseTo(30, 9);
    expect(r.values.meetX).toBeCloseTo(300, 9);
  });

  it('positions follow x = x0 + v t and path accumulates', () => {
    const issues: never[] = [];
    const b = solveBody(
      preset({ s1: 100, v1: 10, s2: 50, v2: 5, dir2: -1 }).bodies[0]!,
      0,
      issues,
    )!;
    expect(bodyPositionAt(b, 5)).toBe(50);
    expect(bodyPositionAt(b, 15)).toBe(75);
    expect(bodyPositionAt(b, 1e6)).toBe(50);
    expect(bodyPathAt(b, 15)).toBe(125);
  });
});

describe('Ф-01: «так быть не может»', () => {
  it('all three given and s ≠ v·t', () => {
    const r = solve({ s1: 100, v1: 10, t1: 5 });
    expect(r.issues[0]).toMatchObject({ kind: 'impossible', key: 'sNotVt' });
    expect(isBlocked(r.issues)).toBe(true);
  });

  it('consistent three values are fine', () => {
    expect(solve({ s1: 100, v1: 10, t1: 10 }).issues).toEqual([]);
  });

  it('distance in zero time needs an infinite speed', () => {
    expect(solve({ s1: 100, t1: 0 }).issues[0]?.key).toBe('infiniteSpeed');
  });

  it('a standing body never covers a distance', () => {
    expect(solve({ s1: 100, v1: 0 }).issues[0]?.key).toBe('neverArrives');
  });

  it('only one value on a segment', () => {
    const st = parseState(averageSpeed, { bodies: [{ segments: [{ s: 5 }] }] });
    expect(averageSpeed.solve(st).issues[0]?.key).toBe('segmentNeedsTwo');
  });

  it('the trap: half the path at 30 km/h, average 60 — time is already spent', () => {
    const r = solve({ s1: 10, v1: 30, s2: 10, goal: 60 }, { units: 'kmh' });
    expect(r.issues[0]?.key).toBe('goalNeedsInfiniteSpeed');
  });

  it('the goal reachable: half at 40, average 60 → 120 km/h', () => {
    const r = solve({ s1: 10, v1: 40, s2: 10, goal: 60 }, { units: 'kmh' });
    expect(r.values.vGoal! * 3.6).toBeCloseTo(120, 9);
  });

  it('negative values and too many segments are rejected', () => {
    expect(parseState(averageSpeed, { bodies: [{ segments: [{ s: -1, v: 2 }] }] })).toEqual(
      averageSpeed.defaultState(),
    );
    const many = { bodies: [{ segments: Array.from({ length: 7 }, () => ({ s: 1, v: 1 })) }] };
    expect(averageSpeed.solve(parseState(averageSpeed, many)).issues[0]).toMatchObject({
      key: 'tooMany',
    });
  });
});

describe('Ф-01: answer check and typical mistakes', () => {
  const link = {
    values: { s1: 30, v1: 30, s2: 30, v2: 60 },
    options: { units: 'kmh' },
    ask: 'vAvg',
    unit: 'km/h',
  };

  it('checks in the task unit', () => {
    expect(labExpected(averageSpeed, link)).toMatchObject({ ok: true, unit: 'km/h' });
    expect(checkLabTask(averageSpeed, link, 40).status).toBe('correct');
    expect(checkLabTask(averageSpeed, link, 40.3).status).toBe('correct');
  });

  it('recognises the arithmetic mean', () => {
    expect(checkLabTask(averageSpeed, link, 45)).toEqual({
      status: 'mistake',
      mistake: 'arithmeticMean',
    });
  });

  it('recognises a unit slip', () => {
    expect(checkLabTask(averageSpeed, link, 40 / 3.6).status).toBe('units');
  });

  it('recognises displacement over time on a turnaround', () => {
    const l = { values: { s1: 300, v1: 5, s2: 100, v2: 5, dir2: -1 }, options: {}, ask: 'vAvg' };
    expect(checkLabTask(averageSpeed, l, 200 / 80)).toEqual({
      status: 'mistake',
      mistake: 'displacementOverTime',
    });
  });

  it('recognises a forgotten stop', () => {
    const l = {
      values: { s1: 600, v1: 5, v2: 0, t2: 60, s3: 800, t3: 100 },
      options: {},
      ask: 'vAvg',
    };
    expect(checkLabTask(averageSpeed, l, 1400 / 220)).toEqual({
      status: 'mistake',
      mistake: 'stopsIgnored',
    });
  });

  it('an impossible task cannot be checked', () => {
    const l = {
      values: { s1: 10, v1: 30, s2: 10, goal: 60 },
      options: { units: 'kmh' },
      ask: 'vGoal',
    };
    expect(checkLabTask(averageSpeed, l, 100).status).toBe('blocked');
  });

  it('no NaN on the edges of the ranges', () => {
    for (const v of [0.01, 1, 83.3])
      for (const s of [0, 1, 1e6]) {
        const r = solve({ s1: s, v1: v, s2: 1, v2: 1 });
        for (const x of Object.values(r.values)) expect(Number.isFinite(x)).toBe(true);
      }
  });
});
