import { describe, expect, it } from 'vitest';
import { concealer, concealIssue } from './index.ts';
import { z } from 'zod';
import {
  bestRange,
  checkAnswer,
  INSTRUMENTS,
  integrate,
  isBlocked,
  issue,
  looksLikeUnitSlip,
  overLimits,
  parseAnswer,
  parseState,
  readInstrument,
  solveLinear,
  toCsv,
  withinTolerance,
  type KitLab,
} from './index.ts';

describe('answer check', () => {
  it('accepts within 1 % by default and rejects outside', () => {
    expect(withinTolerance(10.09, 10)).toBe(true);
    expect(withinTolerance(10.11, 10)).toBe(false);
    expect(withinTolerance(0.4, 0.5, { abs: 0.1 })).toBe(true);
    expect(withinTolerance(10.5, 10, { rel: 0.05 })).toBe(true);
  });

  it('tells a unit slip from a wrong answer', () => {
    expect(checkAnswer({ answer: 72, expected: 20 }).status).toBe('units'); // km/h vs m/s
    expect(checkAnswer({ answer: 1500, expected: 1.5 }).status).toBe('units'); // g vs kg
    expect(checkAnswer({ answer: 15, expected: 900 }).status).toBe('units'); // min vs s
    expect(checkAnswer({ answer: 7, expected: 20 }).status).toBe('wrong');
    expect(looksLikeUnitSlip(0, 5)).toBe(false);
  });

  it('reports a recognised mistake and never the expected value', () => {
    const r = checkAnswer({ answer: 50, expected: 48, mistake: 'arithmeticMean' });
    expect(r).toEqual({ status: 'mistake', mistake: 'arithmeticMean' });
    expect(JSON.stringify(r)).not.toContain('48');
    expect(checkAnswer({ answer: NaN, expected: 1 }).status).toBe('invalid');
  });

  it('parses typed numbers', () => {
    expect(parseAnswer('2,5')).toBe(2.5);
    expect(parseAnswer(' −3.2 ')).toBe(-3.2);
    expect(parseAnswer('1,2·10^3')).toBe(1200);
    expect(parseAnswer('4e-2')).toBe(0.04);
    expect(parseAnswer('12 345')).toBe(12345);
    expect(parseAnswer('abc')).toBeNaN();
    expect(parseAnswer('')).toBeNaN();
  });
});

describe('instruments', () => {
  it('rounds to the scale division', () => {
    expect(readInstrument(INSTRUMENTS.stopwatch, 1.23456).shown).toBe(1.23);
    expect(readInstrument(INSTRUMENTS.ruler, 0.12345).shown).toBe(0.123);
    expect(readInstrument(INSTRUMENTS.ammeter, 0.337, 0).shown).toBe(0.34);
    expect(readInstrument(INSTRUMENTS.thermometer, -12.345).shown).toBe(-12.3);
  });

  it('shows overflow, reversed polarity and burning out', () => {
    const over = readInstrument(INSTRUMENTS.ammeter, 0.9, 0);
    expect(over).toMatchObject({ overflow: true, burnt: false, shown: 0.6 });
    expect(readInstrument(INSTRUMENTS.ammeter, 0.9, 1).overflow).toBe(false);
    expect(readInstrument(INSTRUMENTS.ammeter, 7, 1)).toMatchObject({ burnt: true, shown: 0 });
    expect(readInstrument(INSTRUMENTS.voltmeter, -2).reversed).toBe(true);
    expect(readInstrument(INSTRUMENTS.dynamometer, 12, 2).overflow).toBe(true);
    expect(readInstrument(INSTRUMENTS.dynamometer, 12, 2).burnt).toBe(false);
  });

  it('picks the smallest range that fits', () => {
    expect(bestRange(INSTRUMENTS.dynamometer, 3)).toBe(1);
    expect(bestRange(INSTRUMENTS.voltmeter, 100)).toBe(1);
  });
});

describe('numerics', () => {
  it('RK4 keeps harmonic energy and matches cos', () => {
    const w = 2;
    const { y } = integrate({ f: (_t, [x, v]) => [v!, -w * w * x!], y0: [1, 0], t1: 10, h: 0.001 });
    expect(y[0]).toBeCloseTo(Math.cos(w * 10), 8);
    expect(0.5 * y[1]! ** 2 + 0.5 * w * w * y[0]! ** 2).toBeCloseTo(2, 8);
  });

  it('integrate stops where asked', () => {
    const r = integrate({ f: () => [1], y0: [0], t1: 5, h: 0.1, stop: (_t, [x]) => x! >= 1 });
    expect(r.t).toBeCloseTo(1, 9);
    expect(r.samples.at(-1)!.t).toBeCloseTo(1, 9);
  });

  it('solves linear systems and detects singular ones', () => {
    expect(
      solveLinear(
        [
          [2, 1],
          [1, 3],
        ],
        [3, 5],
      )!.map((v) => Number(v.toFixed(9))),
    ).toEqual([0.8, 1.4]);
    expect(
      solveLinear(
        [
          [0, 1],
          [1, 0],
        ],
        [2, 3],
      ),
    ).toEqual([3, 2]);
    expect(
      solveLinear(
        [
          [1, 2],
          [2, 4],
        ],
        [1, 2],
      ),
    ).toBeNull();
  });
});

describe('kit lab contract', () => {
  const lab: KitLab<{ items: number[] }> = {
    code: 'demo',
    specId: 'Х-00',
    stateSchema: z.object({ items: z.array(z.number().positive()).max(5) }),
    limits: { item: 5 },
    defaultState: () => ({ items: [1] }),
    fromPreset: (p) => ({ items: [p.values.a ?? 1] }),
    solve: (s) => ({
      values: { sum: s.items.reduce((a, b) => a + b, 0) },
      issues: [],
      explain: [],
    }),
    asks: { sum: { unit: '1', symbol: 'S', digits: 2 } },
    assumptions: [],
  };

  it('parses untrusted state or falls back to the default', () => {
    expect(parseState(lab, { items: [2, 3] })).toEqual({ items: [2, 3] });
    expect(parseState(lab, { items: [-1] })).toEqual({ items: [1] });
    expect(parseState(lab, 'junk')).toEqual({ items: [1] });
  });

  it('flags too many elements as impossible', () => {
    const issues = overLimits({ item: 6, wire: 3 }, { item: 5 });
    expect(issues).toEqual([issue('impossible', 'tooMany', { what: 'item', n: 6, max: 5 })]);
    expect(isBlocked(issues)).toBe(true);
    expect(isBlocked([issue('note', 'smallAngle')])).toBe(false);
  });
});

describe('csv', () => {
  it('uses semicolons and decimal commas', () => {
    expect(toCsv(['t, с', 'x; м'], [[0.5, 1.25]])).toBe('t, с;"x; м"\n0,5;1,25\n');
  });
});

describe('task mode: what the lab must not show', () => {
  const lab = {
    asks: {
      rise: { unit: 'm', symbol: 'h', digits: 2 },
      H: { unit: 'm', symbol: 'H', digits: 2 },
      L: { unit: 'cm', symbol: 'L', digits: 2 },
      t: { unit: 's', symbol: 't', digits: 2 },
      v: { unit: 'm/s', symbol: 'v', digits: 2 },
      k: { unit: '1', symbol: 'k', digits: 2 },
      n: { unit: '1', symbol: 'n', digits: 2 },
    },
  } as const;
  const values = { rise: 20, H: 20, L: 35, t: 2, v: -20, k: 3, n: 4 };

  it('hides the ask, its dimension and any value equal to the answer', () => {
    const hid = concealer(lab, values, 'rise');
    expect(['rise', 'H', 'L'].every(hid)).toBe(true);
    // Another dimension but the same magnitude (−20 m/s): still hidden.
    expect(hid('v')).toBe(true);
    expect(hid('t')).toBe(false);
    // Dimensionless asks do not hide every other number.
    const byK = concealer(lab, values, 'k');
    expect(byK('k')).toBe(true);
    expect(byK('n')).toBe(false);
    expect(concealer(lab, values, null)('rise')).toBe(false);
  });

  it('masks numbers equal to the answer in issue texts', () => {
    const i = issue('accident', 'crash', { v: 20.0004, t: 3 });
    expect(concealIssue(i, 20).vars).toEqual({ v: '?', t: 3 });
    expect(concealIssue(i, undefined)).toBe(i);
  });
});
