import { isBlocked } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import {
  planiScene,
  planiSceneOf,
  PLANI_ASKS,
  PLANI_SCENES,
  planimetry,
  solvePlane,
  type PlaneState,
} from './index.ts';

const preset = (scene: string, values: Record<string, number> = {}) =>
  planimetry.fromPreset({ values, options: { scene } });

/** The scene with one free point moved. */
function drag(s: PlaneState, name: string, x: number, y: number): PlaneState {
  return { ...s, points: s.points.map((p) => (p.name === name ? { name, x, y } : p)) };
}

describe('М-08 planimetry scenes', () => {
  it('every scene builds without broken objects and is recognised', () => {
    for (const k of PLANI_SCENES) {
      const st = preset(k);
      const s = solvePlane(st.plane);
      expect(s.broken, k).toEqual([]);
      expect(
        s.issues.filter((i) => i.kind === 'impossible'),
        k,
      ).toEqual([]);
      expect(planiSceneOf(st), k).toBe(k);
    }
  });

  it('compass midpoint and perpendicular bisector survive dragging a point', () => {
    for (const [x, y] of [
      [9, 2],
      [3, -4],
      [-5, 7],
    ] as const) {
      const m = solvePlane(drag(planiScene('midpoint'), 'B', x, y)).measures;
      expect(m.am).toBeCloseTo(m.mb!, 9);
      expect(m.pmb).toBeCloseTo(90, 9);
    }
  });

  it('compass bisector halves the angle for any opening', () => {
    for (const a of [20, 70, 130, 170]) {
      const v = planimetry.solve(preset('bisector', { angle: a })).values;
      expect(v.aok).toBeCloseTo(a / 2, 9);
      expect(v.kob).toBeCloseTo(a / 2, 9);
    }
  });

  it('dropped perpendicular: right angle, length = distance to the line', () => {
    const v = planimetry.solve(preset('perpendicular', { h: 4, r: 6 })).values;
    expect(v.chb).toBeCloseTo(90, 9);
    expect(v.ch).toBeCloseTo(4, 9);
    const m = solvePlane(drag(planiScene('perpendicular'), 'C', 2, 3.5)).measures;
    expect(m.chb).toBeCloseTo(90, 9);
  });

  it('triangle by three sides: angles sum to 180°, Heron area', () => {
    const v = planimetry.solve(preset('sss', { a: 5, b: 6, c: 7 })).values;
    expect(v.angA! + v.angB! + v.angC!).toBeCloseTo(180, 9);
    expect(v.sArea).toBeCloseTo(Math.sqrt(9 * 4 * 3 * 2), 9);
  });

  it('2, 3, 6: the compass arcs miss — the triangle inequality is broken', () => {
    const sol = planimetry.solve(preset('sss', { a: 2, b: 3, c: 6 }));
    expect(isBlocked(sol.issues)).toBe(true);
    const i = sol.issues.find((x) => x.key === 'geo.arcsMiss');
    expect(i?.vars).toMatchObject({ r1: 3, r2: 2, sum: 5, d: 6 });
    expect(sol.values.angC).toBeUndefined();
  });

  it('1, 9, 3: one arc inside the other', () => {
    const sol = planimetry.solve(preset('sss', { a: 1, b: 9, c: 3 }));
    expect(sol.issues.some((x) => x.key === 'geo.arcsInside')).toBe(true);
  });

  it('remarkable points: AG = 2·GM, GH = 2·OG after dragging', () => {
    for (const s of [planiScene('centers'), drag(planiScene('centers'), 'C', -2, 4)]) {
      const m = solvePlane(s).measures;
      expect(m.ag).toBeCloseTo(2 * m.gm!, 9);
      expect(m.gh).toBeCloseTo(2 * m.og!, 9);
    }
  });

  it('collinear vertices: no circle through three points on a line', () => {
    const s = drag(planiScene('circles'), 'C', 3.5, 0);
    const sol = solvePlane(s);
    expect(sol.issues.some((i) => i.key === 'geo.collinearCircle')).toBe(true);
  });

  it('circumcentre is equidistant; radii by sides 3, 4, 5', () => {
    const st = preset('circles', { a: 3, b: 4, c: 5 });
    const m = solvePlane(st.plane).measures;
    expect(m.oa).toBeCloseTo(m.ob!, 9);
    expect(m.oa).toBeCloseTo(m.oc!, 9);
    const v = planimetry.solve(st).values;
    expect(v.R).toBeCloseTo(2.5, 9);
    expect(v.r).toBeCloseTo(1, 9);
  });

  it('parallelogram: diagonals bisect, opposite angles equal', () => {
    const m = solvePlane(drag(planiScene('parallelogram'), 'B', 1, 6)).measures;
    expect(m.ao).toBeCloseTo(m.oc!, 9);
    expect(m.bo).toBeCloseTo(m.od!, 9);
    expect(m.angA).toBeCloseTo(m.angC!, 9);
  });

  it('midlines of a trapezoid and a triangle; Thales; inscribed angles', () => {
    expect(planimetry.solve(preset('trapezoid', { a: 12, b: 6, h: 4 })).values.mnLen).toBeCloseTo(
      9,
      9,
    );
    expect(planimetry.solve(preset('midline', { a: 8, b: 8, c: 8 })).values.mnLen).toBeCloseTo(
      4,
      9,
    );
    const t = planimetry.solve(preset('thales', { p: 2, q: 6, s: 3 })).values;
    expect(t.b1b2).toBeCloseTo(9, 9);
    const i = planimetry.solve(preset('inscribed', { cen: 140 })).values;
    expect(i.ins).toBeCloseTo(70, 9);
    expect(planimetry.solve(preset('inscribed', { cen: 140, shift: -180 })).values.ins).toBeCloseTo(
      110,
      9,
    );
    expect(planimetry.solve(preset('inscribed', { ins: 35 })).values.cen).toBeCloseTo(70, 9);
  });

  it('typical mistakes are recognised', () => {
    const ins = preset('inscribed', { cen: 110 });
    expect(planimetry.mistake!(ins, 'ins', 110)).toBe('inscribedAsCentral');
    expect(planimetry.mistake!(ins, 'ins', 125)).toBe('inscribedOtherArc');
    expect(planimetry.mistake!(ins, 'ins', 55)).toBeNull();
    expect(planimetry.mistake!(ins, 'cen', 55)).toBe('centralAsInscribed');
    expect(planimetry.mistake!(preset('trapezoid', { a: 10, b: 4, h: 3 }), 'mnLen', 14)).toBe(
      'midlineHalf',
    );
    const c = preset('centers');
    const gm = planimetry.solve(c).values.gm!;
    expect(planimetry.mistake!(c, 'ag', gm)).toBe('centroidRatio');
  });

  it('asks name only measures of the scenes; a solid preset falls back to a plane scene', () => {
    for (const k of Object.keys(PLANI_ASKS))
      expect(
        PLANI_SCENES.some((s) => planimetry.solve(preset(s)).values[k] !== undefined),
        k,
      ).toBe(true);
    const s = planimetry.fromPreset({ values: { a: 3 }, options: { figure: 'cube' } });
    expect(s.space).toBe('2d');
    const tri = planimetry.fromPreset({ values: { a: 3, b: 4, c: 5 }, options: {} });
    expect(planimetry.solve(tri).values.area).toBeCloseTo(6, 9);
  });
});
