import { checkLabTask } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { calorimeter, type CalBody, type CalorimeterState } from './calorimeter.ts';

const st = (bodies: Omit<CalBody, 'id'>[], extra: Partial<CalorimeterState> = {}) =>
  calorimeter.stateSchema.parse({
    bodies: bodies.map((b, i) => ({ id: `b${i + 1}`, ...b })),
    ...extra,
  });
const solve = (bodies: Omit<CalBody, 'id'>[], extra: Partial<CalorimeterState> = {}) =>
  calorimeter.solve(st(bodies, extra));
const keys = (r: { issues: { key: string }[] }) => r.issues.map((i) => i.key);

describe('Ф-23 calorimeter: heat balance', () => {
  it('mixing water: the mass-weighted mean', () => {
    const r = solve([
      { kind: 'water', m: 0.6, t: 10 },
      { kind: 'water', m: 0.3, t: 70 },
    ]);
    expect(r.values.tFinal).toBeCloseTo(30, 9);
    expect(r.values.Q).toBeCloseTo(r.values.Qgiven!, 6);
  });

  it('copper into water, with an aluminium calorimeter body', () => {
    const r = solve([
      { kind: 'copper', m: 1, t: 100 },
      { kind: 'water', m: 0.5, t: 20 },
      { kind: 'aluminium', m: 0.1, t: 20 },
    ]);
    const exp = (400 * 100 + (4200 * 0.5 + 920 * 0.1) * 20) / (400 + 2100 + 92);
    expect(r.values.tFinal).toBeCloseTo(exp, 9);
  });

  it('ice into warm water: all melts, or 0 °C with part of the ice left', () => {
    const all = solve([
      { kind: 'water', m: 2, t: 60 },
      { kind: 'ice', m: 0.2, t: 0 },
    ]);
    expect(all.values.tFinal).toBeCloseTo((4200 * 2 * 60 - 3.4e5 * 0.2) / (4200 * 2.2), 9);
    expect(all.values.melted).toBeCloseTo(0.2, 9);
    const part = solve([
      { kind: 'water', m: 0.5, t: 20 },
      { kind: 'ice', m: 1, t: 0 },
    ]);
    expect(part.values.tFinal).toBe(0);
    expect(part.values.melted).toBeCloseTo((4200 * 0.5 * 20) / 3.4e5, 9);
    expect(keys(part)).toContain('iceRemains');
  });

  it('cold ice: warms with c_ice first', () => {
    const r = solve([
      { kind: 'water', m: 2, t: 60 },
      { kind: 'ice', m: 0.2, t: -10 },
    ]);
    expect(r.values.tFinal).toBeCloseTo(
      (4200 * 120 - 2100 * 0.2 * 10 - 3.4e5 * 0.2) / (4200 * 2.2),
      9,
    );
  });

  it('a little ice-cold water freezes on very cold ice', () => {
    const r = solve([
      { kind: 'water', m: 0.05, t: 0 },
      { kind: 'ice', m: 2, t: -40 },
    ]);
    expect(r.values.tFinal).toBeLessThan(0);
    expect(keys(r)).toContain('waterFroze');
  });

  it('steam into water; too much steam stays at 100 °C', () => {
    const r = solve(
      [
        { kind: 'water', m: 1, t: 20 },
        { kind: 'steam', m: 0.05, t: 100 },
      ],
      { L: 2.3e6 },
    );
    expect(r.values.tFinal).toBeCloseTo((4200 * 20 + 0.05 * (2.3e6 + 420000)) / (4200 * 1.05), 9);
    expect(r.values.condensed).toBeCloseTo(0.05, 9);
    const lots = solve([
      { kind: 'water', m: 0.1, t: 20 },
      { kind: 'steam', m: 1, t: 100 },
    ]);
    expect(lots.values.tFinal).toBe(100);
    expect(lots.values.condensed).toBeCloseTo((4200 * 0.1 * 80) / 2.3e6, 9);
    expect(keys(lots)).toContain('steamRemains');
  });

  it('calorimeter heat capacity takes heat', () => {
    const r = solve(
      [
        { kind: 'water', m: 0.2, t: 20 },
        { kind: 'iron', m: 0.5, t: 100 },
      ],
      { calC: 100 },
    );
    expect(r.values.tFinal).toBeCloseTo(
      (460 * 0.5 * 100 + (840 + 100) * 20) / (230 + 840 + 100),
      9,
    );
  });
});

describe('Ф-23 calorimeter: inverse tasks and impossible states', () => {
  it('finds the specific heat of an unknown metal from the final temperature', () => {
    const th = (400 * 0.2 * 100 + 4200 * 0.5 * 20) / (400 * 0.2 + 4200 * 0.5);
    const r = solve(
      [
        { kind: 'other', m: 0.2, t: 100 },
        { kind: 'water', m: 0.5, t: 20 },
      ],
      { tMeasured: th },
    );
    expect(r.values.c).toBeCloseTo(400, 6);
  });

  it('finds the calorimeter heat capacity', () => {
    const th = (460 * 1 * 100 + (840 + 200) * 20) / (460 + 840 + 200);
    const r = solve(
      [
        { kind: 'water', m: 0.2, t: 20 },
        { kind: 'iron', m: 1, t: 100 },
      ],
      { calUnknown: true, tMeasured: th },
    );
    expect(r.values.C).toBeCloseTo(200, 5);
  });

  it('refuses warm ice, cold water, molten lead and an overfull calorimeter', () => {
    expect(keys(solve([{ kind: 'ice', m: 0.1, t: 5 }]))).toContain('iceAbove0');
    expect(keys(solve([{ kind: 'water', m: 0.1, t: -10 }]))).toContain('waterRange');
    expect(keys(solve([{ kind: 'lead', m: 0.1, t: 500 }]))).toContain('metalMolten');
    expect(
      keys(solve([1, 2, 3].map(() => ({ kind: 'water' as const, m: 5, t: 20 })))),
    ).toContain('doesNotFit');
    expect(solve([{ kind: 'lead', m: 0.1, t: 500 }]).values.tFinal).toBeUndefined();
  });
});

describe('Ф-23 calorimeter: tasks', () => {
  const link = (
    ask: string,
    values: Record<string, number>,
    options: Record<string, string | boolean>,
  ) => ({
    code: 'calorimeter',
    ask,
    values,
    options,
  });
  it('builds the scene from task values', () => {
    const s = calorimeter.fromPreset({
      values: { m1: 2, t1: 60, m2: 0.2, t2: 0 },
      options: { kind1: 'water', kind2: 'ice' },
    });
    expect(s.bodies.map((b) => b.kind)).toEqual(['water', 'ice']);
  });
  it('recognises typical mistakes', () => {
    const mix = link(
      'tFinal',
      { m1: 0.6, t1: 10, m2: 0.3, t2: 70 },
      { kind1: 'water', kind2: 'water' },
    );
    expect(checkLabTask(calorimeter, mix, 40)).toMatchObject({ mistake: 'tempMean' });
    expect(checkLabTask(calorimeter, mix, 30).status).toBe('correct');
    const ice = link('tFinal', { m1: 2, t1: 60, m2: 0.2, t2: 0 }, { kind1: 'water', kind2: 'ice' });
    expect(checkLabTask(calorimeter, ice, (2 * 60) / 2.2)).toMatchObject({
      mistake: 'meltIgnored',
    });
    const part = link(
      'melted',
      { m1: 0.5, t1: 20, m2: 1, t2: 0 },
      { kind1: 'water', kind2: 'ice' },
    );
    expect(checkLabTask(calorimeter, part, 1)).toMatchObject({ mistake: 'iceAllMelted' });
  });
});
