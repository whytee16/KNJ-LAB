import { isBlocked } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import {
  lineGeneral,
  lineTex,
  linStateSchema,
  linear,
  qTex,
  solveLinear,
  toQ,
  type LinState,
} from './linear.ts';

const st = (p: object = {}) => linStateSchema.parse(p);
const keys = (s: ReturnType<typeof solveLinear>) => s.issues.map((i) => i.key);
const general = (A: number, B: number, C: number, rel = '=') => ({ mode: 'general', A, B, C, rel });
const slope = (k: number, b: number, rel = '=') => ({ mode: 'slope', k, b, rel });

describe('rationals and forms', () => {
  it('decimals become reduced fractions', () => {
    expect(qTex(toQ(0.125))).toBe('\\frac{1}{8}');
    expect(qTex(toQ(-2.5))).toBe('-\\frac{5}{2}');
    expect(qTex(toQ(3))).toBe('3');
  });
  it('writes lines in school form', () => {
    const s = st({ l1: slope(2, -1), l2: general(2, 3, 6) });
    expect(lineTex(s.l1, lineGeneral(s.l1)!)).toBe('y = 2x - 1');
    expect(lineTex(s.l2, lineGeneral(s.l2)!)).toBe('2x + 3y = 6');
    expect(lineTex(s.l2, lineGeneral(s.l2)!, false)).toBe('y = -\\frac{2}{3}x + 2');
    const v = st({ l1: general(2, 0, 6, '>') });
    expect(lineTex(v.l1, lineGeneral(v.l1)!, false)).toBe('x > 3');
    const n = st({ l1: general(1, -1, 2, '<') });
    // x − y < 2 ⇔ y > x − 2
    expect(lineTex(n.l1, lineGeneral(n.l1)!, false)).toBe('y > x - 2');
  });
});

describe('the system by Cramer', () => {
  it('default: y = 2x − 1 and y = −x + 5 meet at (2; 3)', () => {
    const v = solveLinear(st()).values;
    expect(v).toMatchObject({ x: 2, y: 3, nSol: 1, k1: 2, b1: -1, k2: -1, b2: 5, zero1: 0.5 });
    expect(v.y0).toBe(5);
  });
  it('exact fractions: 2x + 3y = 7, 3x − y = 5 → x = 2, y = 1; x + y = 1, 2x − y = 1 → 2/3; 1/3', () => {
    const a = solveLinear(st({ l1: general(2, 3, 7), l2: general(3, -1, 5) }));
    expect(a.values).toMatchObject({ x: 2, y: 1, det: -11 });
    const b = solveLinear(st({ l1: general(1, 1, 1), l2: general(2, -1, 1) }));
    expect(b.values.x).toBeCloseTo(2 / 3, 12);
    expect(b.explain.join(' ')).toContain('x = \\frac{\\Delta_x}{\\Delta} = \\frac{2}{3}');
  });
  it('parallel lines: no solutions, a note instead of a point', () => {
    const s = solveLinear(st({ l1: slope(2, 1), l2: slope(2, 5) }));
    expect(keys(s)).toContain('linParallel');
    expect(isBlocked(s.issues)).toBe(false);
    expect(s.values.x).toBeUndefined();
    expect(s.values.nSol).toBe(0);
  });
  it('coincident lines: infinitely many solutions', () => {
    const s = solveLinear(st({ l1: general(1, 2, 3), l2: general(2, 4, 6) }));
    expect(keys(s)).toContain('linSame');
    expect(s.values.nSol).toBeUndefined();
  });
  it('a vertical line x = c has no slope', () => {
    const s = solveLinear(st({ l1: general(1, 0, 2), l2: general(3, 1, 10) }));
    expect(keys(s)).toContain('linVertical');
    expect(s.values).toMatchObject({ x: 2, y: 4 });
    expect(s.values.k1).toBeUndefined();
  });
  it('impossible: 0x + 0y = c and a line through one point', () => {
    expect(isBlocked(solveLinear(st({ l1: general(0, 0, 3) })).issues)).toBe(true);
    const p = st({ l1: { mode: 'points', x1: 1, y1: 2, x2: 1, y2: 2 } });
    expect(keys(solveLinear(p))).toContain('linSamePoints');
  });
});

describe('line through two points and parameters', () => {
  it('k and b through (1; 1) and (3; −3)', () => {
    const s = st({ l1: { mode: 'points', x1: 1, y1: 1, x2: 3, y2: -3 } });
    expect(solveLinear(s).values).toMatchObject({ k1: -2, b1: 3 });
  });
  it('a for parallel / coincident lines: kx + 2y = 4, ax + 4y = 8', () => {
    const v = solveLinear(st({ l1: general(3, 2, 4), l2: general(7, 4, 8) })).values;
    expect(v.aPar).toBe(6);
    expect(v.cInf).toBe(8);
  });
});

describe('system of inequalities', () => {
  it('Q inside and outside the region', () => {
    const base = { l1: slope(1, 0, '>'), l2: slope(-1, 4, '<') };
    expect(solveLinear(st({ ...base, qx: 1, qy: 2 })).values.inQ).toBe(1);
    expect(solveLinear(st({ ...base, qx: 1, qy: 0 })).values.inQ).toBe(0);
    // On a strict boundary — not inside.
    expect(solveLinear(st({ ...base, qx: 1, qy: 1 })).values.inQ).toBe(0);
  });
  it('an empty region between parallel lines is reported', () => {
    const empty = solveLinear(st({ l1: slope(1, 2, '<'), l2: slope(1, 5, '>') }));
    expect(keys(empty)).toContain('linRegionEmpty');
    const strip = solveLinear(st({ l1: slope(1, 2, '>'), l2: slope(1, 5, '<') }));
    expect(keys(strip)).not.toContain('linRegionEmpty');
    // The same strip written in general form with opposite orientation: −x + y > 2, 2x − 2y > −10.
    const g = solveLinear(st({ l1: general(-1, 1, 2, '>'), l2: general(2, -2, -10, '>') }));
    expect(keys(g)).not.toContain('linRegionEmpty');
  });
});

describe('preset and mistakes', () => {
  const from = (values: Record<string, number>, options: Record<string, string> = {}) =>
    linear.fromPreset({ values, options }) as LinState;
  it('builds lines from the preset', () => {
    const s = from({ A1: 1, B1: 1, C1: 5, A2: 1, B2: -1, C2: 1 });
    expect(solveLinear(s).values).toMatchObject({ x: 3, y: 2 });
    const p = from({ x1: 0, y1: -1, x2: 2, y2: 3 });
    expect(p.l1.mode).toBe('points');
    const r = from({ k1: 1, b1: 0, k2: -1, b2: 4, qx: 1, qy: 2 }, { rel1: '>', rel2: '<' });
    expect(solveLinear(r).values.inQ).toBe(1);
    expect(from({ k1: 1 }, { formula: 'hide' }).hideFormula).toBe(true);
  });
  it('recognises typical mistakes', () => {
    const s = st();
    expect(linear.mistake!(s, 'x', 3)).toBe('linSwapXY');
    expect(linear.mistake!(s, 'b1', 1)).toBe('linInterceptSign');
    expect(linear.mistake!(s, 'k1', -1)).toBe('linKB');
    expect(linear.mistake!(s, 'zero1', -0.5)).toBe('linZeroSign');
    expect(linear.mistake!(s, 'nSol', 2)).toBe('linTwoSolutions');
    expect(linear.mistake!(s, 'x', 2)).toBeNull();
    const p = st({ l1: { mode: 'points', x1: 0, y1: -1, x2: 2, y2: 3 } });
    expect(linear.mistake!(p, 'k1', 0.5)).toBe('linSlopeInverse');
    expect(linear.mistake!(p, 'k1', -2)).toBe('linSlopeSign');
    const g = st({ l1: general(2, 3, 7), l2: general(3, -1, 5) });
    // x = 2, Δ = −11: Δ/Δx = −11/−22 = 1/2
    expect(linear.mistake!(g, 'x', 0.5)).toBe('linCramerInverse');
  });
});
