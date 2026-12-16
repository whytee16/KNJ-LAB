import { isBlocked } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import {
  exactRoots,
  factoredTex,
  generalTex,
  quadStateSchema,
  quadratic,
  rootsOf,
  solveQuad,
  vertexTex,
} from './quadratic.ts';

const st = (p: object = {}) => quadStateSchema.parse(p);
const keys = (s: ReturnType<typeof solveQuad>) => s.issues.map((i) => i.key);

describe('exact forms', () => {
  it('roots with square roots, reduced', () => {
    expect(exactRoots(1, -2, -3)).toEqual(['-1', '3']);
    expect(exactRoots(1, -2, -1)).toEqual(['1 - \\sqrt{2}', '1 + \\sqrt{2}']);
    expect(exactRoots(2, 0, -3)).toEqual(['-\\frac{\\sqrt{6}}{2}', '\\frac{\\sqrt{6}}{2}']);
    expect(exactRoots(2, 2, -1)).toEqual([
      '\\frac{-1 - \\sqrt{3}}{2}',
      '\\frac{-1 + \\sqrt{3}}{2}',
    ]);
    expect(exactRoots(-1, 2, 3)).toEqual(['-1', '3']);
    expect(exactRoots(4, -4, 1)).toEqual(['\\frac{1}{2}']);
    expect(exactRoots(1, 0, 1)).toEqual([]);
    expect(exactRoots(0.5, 1, 0)).toBeNull();
  });

  it('three forms of one parabola', () => {
    expect(generalTex(1, -2, -3)).toBe('x^2 - 2x - 3');
    expect(generalTex(-1, 0, 4)).toBe('-x^2 + 4');
    expect(vertexTex(1, -2, -3)).toBe('(x - 1)^2 - 4');
    expect(vertexTex(2, 3, 1)).toBe('2(x + \\frac{3}{4})^2 - \\frac{1}{8}');
    expect(factoredTex(1, -2, -3)).toBe('(x + 1)(x - 3)');
    expect(factoredTex(1, -4, 4)).toBe('(x - 2)^2');
    expect(factoredTex(1, 0, 1)).toBeNull();
    expect(factoredTex(2, 2, -1)).toBe(
      '2(x + \\frac{1 + \\sqrt{3}}{2})(x + \\frac{1 - \\sqrt{3}}{2})',
    );
    expect(factoredTex(1, -2, -1)).toBe('(x - 1 + \\sqrt{2})(x - 1 - \\sqrt{2})');
  });

  it('stable roots when b² ≫ 4ac', () => {
    const [r1, r2] = rootsOf(1, -1e6, 1);
    expect(r1).toBeCloseTo(1e-6, 12);
    expect(r2).toBeCloseTo(1e6, 3);
  });
});

describe('the lab', () => {
  it('reads the default parabola x² − 2x − 3', () => {
    const v = solveQuad(st()).values;
    expect(v).toMatchObject({ D: 16, nRoots: 2, x1: -1, x2: 3, sum: 2, prod: -3, xv: 1, yv: -4 });
    expect(v.yMin).toBe(-4);
    expect(v.yMax).toBeUndefined();
    expect(v).toMatchObject({ sumSq: 10, diff: 4, cubes: 26, nLess: 1, cOne: 1, cNone: 2 });
    expect(v.segMin).toBe(-4);
    expect(v.segMax).toBe(32);
  });

  it('a = 0 is a linear equation; D < 0 has no roots', () => {
    expect(isBlocked(solveQuad(st({ a: 0 })).issues)).toBe(true);
    expect(keys(solveQuad(st({ a: 0 })))).toContain('quadLinear');
    const none = solveQuad(st({ b: 0, c: 4 }));
    expect(none.values.nRoots).toBe(0);
    expect(none.values.x1).toBeUndefined();
    expect(keys(none)).toContain('quadNoRoots');
  });

  it('level line, parameter and segment', () => {
    const v = solveQuad(st({ k: 5, from: 2, to: 4 })).values;
    expect(v).toMatchObject({ nLevel: 2, xl1: -2, xl2: 4, segMin: -3, segMax: 5 });
    expect(solveQuad(st({ a: 2, b: 4, c: 3 })).values.bOne).toBeCloseTo(2 * Math.sqrt(6), 9);
  });

  it('presets from the vertex and from the roots', () => {
    expect(quadratic.fromPreset({ values: { a: 2, m: 1, n: -3 }, options: {} })).toMatchObject({
      a: 2,
      b: -4,
      c: -1,
    });
    expect(quadratic.fromPreset({ values: { r1: 2, r2: 5 }, options: {} })).toMatchObject({
      a: 1,
      b: -7,
      c: 10,
    });
    expect(
      quadratic.fromPreset({ values: { b: 4, c: 1, x0: -2 }, options: { formula: 'hide' } }),
    ).toMatchObject({ a: 1, b: 4, c: 1, x0: -2, hideFormula: true });
  });

  it('recognises the classic slips', () => {
    const s = st();
    const m = quadratic.mistake!;
    expect(m(s, 'D', 4 + 12)).toBeNull();
    expect(m(st({ a: 2, b: 3, c: 1 }), 'D', 9 + 8)).toBe('quadDiscriminant');
    expect(m(s, 'x1', 3)).toBe('quadWhichRoot');
    expect(m(st({ a: 2, b: -2, c: -12 }), 'x2', 6)).toBe('quadRootTwo');
    expect(m(s, 'x1', -3)).toBe('quadRootSign');
    expect(m(s, 'sum', -2)).toBe('quadVietaSign');
    expect(m(st({ a: 2, b: -6, c: 4 }), 'prod', 4)).toBe('quadVietaA');
    expect(m(s, 'xv', -1)).toBe('quadVertexSign');
    expect(m(s, 'yv', 1)).toBe('quadXY');
    expect(m(st({ b: -4, c: 4 }), 'nRoots', 2)).toBe('quadDoubleRoot');
    expect(m(s, 'nRoots', 1)).toBe('quadOneRoot');
    expect(m(st({ x0: -2 }), 'y', -4 - 4 + 4 - 3 + 4)).toBe('quadSquareNeg');
  });
});
