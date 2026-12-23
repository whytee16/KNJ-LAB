import { isBlocked } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { solveTri, triangleLab, TRI_ASKS, type TriState } from './index.ts';

const st = (given: TriState['given'], right = false, variant = 0): TriState => ({
  ...triangleLab.defaultState(),
  given,
  right,
  variant,
});
const keys = (s: TriState) => solveTri(s).issues.map((i) => i.key);

describe('М-09 triangle and trigonometry', () => {
  it('right triangle 3, 4, 5: ratios, Pythagoras, radii', () => {
    const v = solveTri(st({ a: 3, b: 4 }, true)).values;
    expect(v.c).toBeCloseTo(5, 12);
    expect(v.sinA).toBeCloseTo(0.6, 12);
    expect(v.cosA).toBeCloseTo(0.8, 12);
    expect(v.tgA).toBeCloseTo(0.75, 12);
    expect(v.C).toBeCloseTo(90, 12);
    expect(v.cosC).toBe(0);
    expect(v.tgC).toBeUndefined();
    expect(v.R).toBeCloseTo(2.5, 12);
    expect(v.r).toBeCloseTo(1, 12);
    expect(v.hC).toBeCloseTo(2.4, 12);
  });

  it('a leg and an acute angle: the other leg and the hypotenuse', () => {
    const v = solveTri(st({ b: 10, A: 30 }, true)).values;
    expect(v.c).toBeCloseTo(10 / Math.cos(Math.PI / 6), 9);
    expect(v.a).toBeCloseTo(10 * Math.tan(Math.PI / 6), 9);
  });

  it('SAS by the law of cosines, SSS back to the angles', () => {
    const s = solveTri(st({ b: 8, c: 3, A: 60 }));
    expect(s.values.a).toBeCloseTo(7, 12);
    expect(s.explain.some((x) => x.includes('\\cos A'))).toBe(true);
    const t = solveTri(st({ a: 7, b: 8, c: 5 })).values;
    expect(t.C).toBeCloseTo(38.2132, 3);
    expect(t.R).toBeCloseTo(7 / Math.sqrt(3), 9);
    expect(solveTri(st({ a: 13, b: 14, c: 15 })).values.R).toBeCloseTo(65 / 8, 12);
    expect(solveTri(st({ a: 13, b: 14, c: 15 })).values.area).toBeCloseTo(84, 9);
  });

  it('ASA by the law of sines; angles always sum to 180°', () => {
    const v = solveTri(st({ a: 4, A: 30, B: 45 })).values;
    expect(v.b).toBeCloseTo(4 * Math.SQRT2, 9);
    expect(v.A! + v.B! + v.C!).toBeCloseTo(180, 12);
  });

  it('SSA: two triangles, the variant switch picks the obtuse one', () => {
    const s0 = solveTri(st({ a: 2, A: 30, b: 2 * Math.SQRT2 }));
    expect(s0.variants).toHaveLength(2);
    expect(s0.values.B).toBeCloseTo(45, 9);
    expect(keys(st({ a: 2, A: 30, b: 2 * Math.SQRT2 }))).toContain('geo.twoTriangles');
    expect(solveTri(st({ a: 2, A: 30, b: 2 * Math.SQRT2 }, false, 1)).values.B).toBeCloseTo(135, 9);
  });

  it('what cannot be: inequality, angle sum, sin > 1, hypotenuse, conflict', () => {
    const cases: [TriState, string][] = [
      [st({ a: 2, b: 3, c: 6 }), 'geo.triangleInequality'],
      [st({ A: 100, B: 90, c: 3 }), 'geo.angleSum'],
      [st({ a: 2, A: 60, b: 5 }), 'geo.ssaNone'],
      [st({ a: 5, c: 4 }, true), 'geo.hypotenuse'],
      [st({ A: 50, B: 60, C: 80, a: 3 }), 'geo.conditionConflict'],
    ];
    for (const [s, k] of cases) {
      const sol = solveTri(s);
      expect(isBlocked(sol.issues), k).toBe(true);
      expect(
        sol.issues.map((i) => i.key),
        k,
      ).toContain(k);
      expect(sol.values.a ?? sol.values.c, k).toBeUndefined();
    }
  });

  it('missing conditions are a note with the lab key', () => {
    expect(keys(st({ a: 3 }))).toContain('tri.underdetermined');
  });

  it('typical mistakes', () => {
    const r = st({ a: 3, b: 4 }, true);
    expect(triangleLab.mistake!(r, 'sinA', 0.8)).toBe('triSinCos');
    expect(triangleLab.mistake!(r, 'tgA', 4 / 3)).toBe('triTgInverted');
    expect(triangleLab.mistake!(r, 'sinA', 0.6)).toBeNull();
    const leg = st({ b: 10, A: 30 }, true);
    expect(triangleLab.mistake!(leg, 'c', 10 * Math.cos(Math.PI / 6))).toBe('triWrongRatio');
    const ang = st({ a: 3, b: 4 }, true);
    const A = solveTri(ang).values.A!;
    expect(triangleLab.mistake!(ang, 'A', 90 - A)).toBe('triOtherAcute');
    const sas = st({ b: 8, c: 3, A: 60 });
    expect(triangleLab.mistake!(sas, 'a', Math.sqrt(97))).toBe('triCosineSign');
    expect(triangleLab.mistake!(sas, 'a', 49)).toBe('triCosineNoRoot');
    expect(triangleLab.mistake!(sas, 'a', Math.sqrt(73))).toBe('triCosineForgotten');
    const ssa = st({ a: 2, A: 30, b: 2 * Math.SQRT2 });
    expect(triangleLab.mistake!(ssa, 'B', 135)).toBe('triOtherTriangle');
    expect(triangleLab.mistake!(st({ a: 13, b: 14, c: 15 }), 'R', 65 / 4)).toBe('triDiameter');
    expect(triangleLab.mistake!(st({ a: 13, b: 14, c: 15 }), 'area', 168)).toBe('areaNoHalf');
  });

  it('presets: right angle by option, story, bad numbers dropped; every ask is computed', () => {
    const s = triangleLab.fromPreset({
      values: { b: 20, A: 45, c: -1 },
      options: { right: true, story: 'tower' },
    });
    expect(s.right).toBe(true);
    expect(s.story).toBe('tower');
    expect(s.given).toEqual({ b: 20, A: 45 });
    const v = triangleLab.solve(st({ a: 5, b: 6, c: 7 })).values;
    for (const k of Object.keys(TRI_ASKS)) expect(v[k], k).toBeDefined();
  });
});
