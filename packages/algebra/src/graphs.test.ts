import { isBlocked } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { parseFormula, tryParseFormula } from './formula.ts';
import {
  curveFn,
  curveSchema,
  curveTex,
  domainOf,
  extremaOf,
  graphs,
  graphsStateSchema,
  inverseIntersections,
  monotonyOf,
  parityOf,
  polesOf,
  rangeOf,
  zerosOf,
} from './graphs.ts';

const st = (curves: object[], rest: object = {}) => graphsStateSchema.parse({ curves, ...rest });
const solve = (curves: object[], rest: object = {}) => graphs.solve(st(curves, rest));

describe('formula parser', () => {
  it('reads school notation', () => {
    expect(parseFormula('2x^2 - 3x + 1')(2)).toBe(3);
    expect(parseFormula('2(x − 1)²')(3)).toBe(8);
    expect(parseFormula('|x - 2| + 1')(0)).toBe(3);
    expect(parseFormula('2|x|')(-3)).toBe(6);
    expect(parseFormula('√x')(9)).toBe(3);
    expect(parseFormula('sqrt(4 - x)')(0)).toBe(2);
    expect(parseFormula('0,5x + 1')(4)).toBe(3);
    expect(parseFormula('lg x')(100)).toBeCloseTo(2, 12);
    expect(parseFormula('log(2; x)')(8)).toBeCloseTo(3, 12);
    expect(parseFormula('2^x')(3)).toBe(8);
    expect(parseFormula('sin(πx/2)')(1)).toBeCloseTo(1, 12);
    expect(parseFormula('x(x - 1)')(3)).toBe(6);
    expect(parseFormula('x^(1/3)')(-8)).toBeCloseTo(-2, 12);
    expect(parseFormula('-x^2')(3)).toBe(-9);
  });
  it('gives NaN outside the domain', () => {
    expect(parseFormula('sqrt(x)')(-1)).toBeNaN();
    expect(parseFormula('1/x')(0)).toBeNaN();
    expect(parseFormula('ln x')(0)).toBeNaN();
    expect(parseFormula('tg x')(Math.PI / 2)).toBeNaN();
  });
  it('rejects what is not a formula', () => {
    expect(tryParseFormula('2x +')).toHaveProperty('error');
    expect(tryParseFormula('alert(1)')).toHaveProperty('error');
    expect(tryParseFormula('y = x')).toHaveProperty('error');
    expect(tryParseFormula('')).toHaveProperty('error');
  });
});

describe('curves and transformations', () => {
  it('y = k·f(m(x − a)) + b', () => {
    const f = curveFn(curveSchema.parse({ fam: 'quad', k: 2, a: 1, b: 3 }));
    expect(f(3)).toBe(11);
    const g = curveFn(curveSchema.parse({ fam: 'sqrt', m: -1, a: 4 }));
    expect(g(0)).toBe(2);
    expect(g(5)).toBeNaN();
  });
  it('|f(x)| and f(|x|)', () => {
    const out = curveFn(curveSchema.parse({ fam: 'lin', b: -2, mod: 'absOut' }));
    expect(out(0)).toBe(2);
    const inn = curveFn(curveSchema.parse({ fam: 'lin', a: 1, mod: 'absIn' }));
    expect(inn(-3)).toBe(2);
  });
  it('writes the formula the school way', () => {
    expect(curveTex(curveSchema.parse({ fam: 'quad', k: 2, a: 1, b: 3 }))).toBe('2(x - 1)^2 + 3');
    expect(curveTex(curveSchema.parse({ fam: 'abs', a: -2, b: -1 }))).toBe('|x + 2| - 1');
    expect(curveTex(curveSchema.parse({ fam: 'hyper', k: 6 }))).toBe('\\frac{6}{x}');
    expect(curveTex(curveSchema.parse({ fam: 'poly', c2: 2, c1: -4, c0: 1 }))).toBe(
      '2x^2 - 4x + 1',
    );
  });
});

describe('analysis', () => {
  const sq = (x: number) => x * x - 4;
  it('zeros: crossing, touching, not a pole', () => {
    expect(zerosOf(sq, -10, 10)).toEqual([-2, 2]);
    expect(zerosOf((x) => (x - 1) * (x - 1), -10, 10)).toEqual([1]);
    expect(zerosOf((x) => 1 / x, -10, 10)).toEqual([]);
    expect(zerosOf((x) => Math.sqrt(3 - x) - 1, -10, 10)).toEqual([2]);
  });
  it('vertex of a parabola and the corner of |x|', () => {
    expect(extremaOf((x) => (x - 1.5) ** 2 + 2, -10, 10)).toEqual([{ x: 1.5, y: 2, kind: 'min' }]);
    expect(extremaOf((x) => -Math.abs(x + 2) + 3, -10, 10)).toEqual([{ x: -2, y: 3, kind: 'max' }]);
  });
  it('domain edges and poles', () => {
    expect(domainOf((x) => (x > 5 ? NaN : Math.sqrt(5 - x)), -10, 10)).toEqual([[-10, 5]]);
    expect(polesOf((x) => (x === 1 ? NaN : 1 / (x - 1)), -10, 10)).toEqual([1]);
  });
  it('range is undefined when the graph runs off to infinity', () => {
    expect(rangeOf((x) => (x === 0 ? NaN : 1 / x), -10, 10)).toBeNull();
    expect(rangeOf((x) => x * x, -1, 3)).toEqual({ min: 0, max: 9 });
  });
  it('parity and monotony', () => {
    expect(parityOf((x) => x * x, -5, 5)).toBe('even');
    expect(parityOf((x) => x ** 3, -5, 5)).toBe('odd');
    expect(parityOf((x) => x + 1, -5, 5)).toBe('none');
    expect(monotonyOf((x) => (x - 1) ** 2, -10, 10)).toEqual([
      { from: -10, to: 1, dir: 'down' },
      { from: 1, to: 10, dir: 'up' },
    ]);
  });
  it('f and its inverse meet on y = x for a rising line', () => {
    expect(inverseIntersections((x) => 2 * x - 2, -10, 10)).toEqual([{ x: 2, y: 2 }]);
  });
});

describe('the lab', () => {
  it('value, zeros, vertex, least value', () => {
    const r = solve([{ fam: 'quad', a: 1, b: -4 }], { x0: 4 });
    expect(r.values).toMatchObject({ y: 5, nZeros: 2, z1: -1, zN: 3, xv: 1, yv: -4, yMin: -4 });
  });
  it('domain of y = √(k − x): the greatest x', () => {
    const r = solve([{ fam: 'sqrt', m: -1, a: 5 }]);
    expect(r.values).toMatchObject({ domMax: 5, domMin: -10 });
  });
  it('|x − m| + n = k: the number of roots', () => {
    expect(solve([{ fam: 'abs', a: 1, b: -1 }], { c: 3 }).values.nLevel).toBe(2);
    expect(solve([{ fam: 'abs', a: 1, b: -1 }], { c: -1 }).values.nLevel).toBe(1);
    expect(solve([{ fam: 'abs', a: 1, b: -1 }], { c: -2 }).values.nLevel).toBe(0);
  });
  it('|x² − n| = k has 4, 3 or 2 roots', () => {
    const c = { fam: 'poly', c2: 1, c0: -4, mod: 'absOut' };
    expect(solve([c], { c: 1 }).values.nLevel).toBe(4);
    expect(solve([c], { c: 4 }).values.nLevel).toBe(3);
    expect(solve([c], { c: 9 }).values.nLevel).toBe(2);
  });
  it('intersections of two graphs', () => {
    const r = solve([{ fam: 'quad' }, { fam: 'abs', b: 2 }]);
    expect(r.values).toMatchObject({ nInter: 2, xi1: -2, yi1: 4, xiN: 2 });
  });
  it('inverse function value and the hyperbola (x + a)/(x − 1)', () => {
    expect(solve([{ fam: 'lin', k: 2, b: 1 }], { yq: 11 }).values.inv).toBe(5);
    // (x + 2)/(x − 1) = 1 + 3/(x − 1); f⁻¹(4) = (4 + 2)/(4 − 1) = 2.
    expect(solve([{ fam: 'hyper', k: 3, a: 1, b: 1 }], { yq: 4 }).values.inv).toBe(2);
  });
  it('a point outside the domain is marked, not computed', () => {
    const r = solve([{ fam: 'sqrt' }], { x0: -4 });
    expect(r.values.y).toBeUndefined();
    expect(r.issues.map((i) => i.key)).toContain('graphUndefined');
  });
  it('blocks a bad formula, a bad base, a reversed segment', () => {
    expect(isBlocked(solve([{ fam: 'expr', expr: '2x +' }]).issues)).toBe(true);
    expect(isBlocked(solve([{ fam: 'log', base: 1 }]).issues)).toBe(true);
    expect(isBlocked(solve([{ fam: 'quad' }], { from: 3, to: -3 }).issues)).toBe(true);
  });
  it('the student formula works like a library curve', () => {
    const r = solve([{ fam: 'expr', expr: 'x^2 - 2x - 3' }], { x0: 2 });
    expect(r.values).toMatchObject({ y: -3, z1: -1, zN: 3, xv: 1, yv: -4 });
  });
  it('fromPreset: second curve, inverse, hidden formula', () => {
    const s = graphs.fromPreset({
      values: { k: 2, b: -1, e2: 1, e0: 0, yq: 5 },
      options: { fam: 'lin', fam2: 'poly', formula: 'hide' },
    });
    expect(s.curves).toHaveLength(2);
    expect(s.curves[1]).toMatchObject({ fam: 'poly', c2: 1, c1: 0 });
    expect(s.hideFormula).toBe(true);
  });
  it('recognises typical mistakes', () => {
    const s = st([{ fam: 'quad', a: 2 }], { x0: 3 });
    expect(graphs.mistake!(s, 'xv', -2)).toBe('graphShiftSign');
    expect(graphs.mistake!(st([{ fam: 'lin', k: 2, b: 1 }], { yq: 11 }), 'inv', 23)).toBe(
      'graphInverseValue',
    );
    expect(graphs.mistake!(st([{ fam: 'quad', a: 1, b: 3 }]), 'yv', 1)).toBe('graphXY');
    expect(graphs.mistake!(st([{ fam: 'quad', b: -4 }]), 'nZeros', 1)).toBe('graphOneRoot');
    expect(graphs.mistake!(s, 'xv', 2)).toBeNull();
  });
});

describe('own formula legend and the inverse note', () => {
  it('shows shifts of an own formula as f(…) and keeps a plain one as typed', () => {
    const plain = curveSchema.parse({ fam: 'expr', expr: '1/(x-2)' });
    expect(curveTex(plain)).toBe('1/(x-2)');
    const moved = curveSchema.parse({ fam: 'expr', expr: '1/(x-2)', a: 1, b: -2 });
    expect(curveTex(moved)).toBe('f(x - 1) - 2');
  });

  it('warns about a missing inverse only when the inverse is switched on', () => {
    const off = graphs.solve(graphs.defaultState());
    expect(off.issues.some((i) => i.key.endsWith('graphNotInvertible'))).toBe(false);
    const on = graphs.solve({ ...graphs.defaultState(), inverse: true, yq: 0 });
    expect(on.issues.filter((i) => i.key.endsWith('graphNotInvertible'))).toHaveLength(1);
  });
});
