import { describe, expect, it } from 'vitest';
import {
  blurSpot,
  characteristicRays,
  lenses,
  runLenses,
  traceRay,
  type LensState,
} from './lenses.ts';

const base = lenses.defaultState();
const st = (p: Partial<LensState>): LensState => ({ ...base, ...p });
const solve = (p: Partial<LensState>) => lenses.solve(st(p));
const keys = (p: Partial<LensState>) => solve(p).issues.map((i) => i.key);

describe('Ф-36 lenses', () => {
  it('a converging lens: 1/F = 1/d + 1/f, Γ = f/d, D = 1/F', () => {
    // F = 10 cm, d = 30 cm: f = 15 cm, Γ = 0,5, inverted.
    const v = solve({}).values;
    expect(v.f).toBeCloseTo(0.15, 12);
    expect(v.G).toBeCloseTo(0.5, 12);
    expect(v.H).toBeCloseTo(-0.015, 12);
    expect(v.D).toBeCloseTo(10, 12);
    expect(v.real).toBe(1);
    expect(keys({})).toEqual([]);
  });

  it('between the focus and the lens the image is virtual, upright and larger', () => {
    const r = solve({ d: 0.05 });
    expect(r.values.f).toBeCloseTo(-0.1, 12);
    expect(r.values.fd).toBeCloseTo(0.1, 12);
    expect(r.values.H).toBeCloseTo(0.06, 12);
    expect(r.values.real).toBe(0);
    expect(r.issues.map((i) => i.key)).toEqual(['lensVirtual']);
  });

  it('a diverging lens gives only a virtual, reduced image of a real object', () => {
    for (const d of [0.05, 0.1, 0.3, 2]) {
      const v = solve({ d, lenses: [{ F: -0.2, l: 0 }] }).values;
      expect(v.f).toBeLessThan(0);
      expect(v.G).toBeLessThan(1);
      expect(1 / v.f! + 1 / d).toBeCloseTo(1 / -0.2, 9);
    }
  });

  it('the object in the focal plane sends a parallel beam: no image', () => {
    const r = solve({ d: 0.1 });
    expect(r.values.f).toBeUndefined();
    expect(r.issues.map((i) => i.key)).toEqual(['lensParallel']);
    // A second lens collects that beam in its focal plane.
    const two = solve({
      d: 0.1,
      lenses: [
        { F: 0.1, l: 0 },
        { F: 0.2, l: 0.3 },
      ],
    }).values;
    expect(two.f).toBeCloseTo(0.2, 12);
    expect(two.H).toBeCloseTo(-0.06, 12);
  });

  it('two lenses: the image of the first is the object of the second', () => {
    // F₁ = 10, d = 20 → f₁ = 20; l = 60 → d₂ = 40; F₂ = 10 → f₂ = 40/3; Γ = 1 · 1/3.
    const v = solve({
      d: 0.2,
      lenses: [
        { F: 0.1, l: 0 },
        { F: 0.1, l: 0.6 },
      ],
    }).values;
    expect(v.f1).toBeCloseTo(0.2, 12);
    expect(v.f).toBeCloseTo(0.4 / 3, 12);
    expect(v.G).toBeCloseTo(1 / 3, 12);
    expect(v.H).toBeGreaterThan(0);
    // Touching lenses: the optical powers add up.
    const t = solve({
      d: 0.5,
      lenses: [
        { F: 0.1, l: 0 },
        { F: -0.5, l: 0 },
      ],
    });
    expect(t.values.Dsum).toBeCloseTo(8, 12);
    expect(1 / t.values.f! + 1 / 0.5).toBeCloseTo(8, 9);
    expect(t.issues.map((i) => i.key)).toContain('lensVirtualObject');
  });

  it('the traced rays meet at the computed image', () => {
    for (const s of [
      st({}),
      st({ d: 0.05 }),
      st({ d: 0.4, lenses: [{ F: -0.15, l: 0 }] }),
      st({
        d: 0.25,
        lenses: [
          { F: 0.1, l: 0 },
          { F: 0.08, l: 0.5 },
          { F: -0.3, l: 0.1 },
        ],
      }),
    ]) {
      const run = runLenses(s);
      const last = run.steps[run.steps.length - 1]!;
      const xl = run.xs[run.xs.length - 1]!;
      for (const ray of characteristicRays(s, run, xl + 1)) {
        // The last segment (extended back for a virtual image) passes through the image top.
        const [a, b] = ray.slice(-2) as [{ x: number; y: number }, { x: number; y: number }];
        const y = a.y + ((b.y - a.y) / (b.x - a.x)) * (last.X! - a.x);
        expect(y).toBeCloseTo(last.H, 9);
      }
    }
    expect(traceRay(st({}), runLenses(st({})), 0, 0, 1).every((p) => p.y === 0)).toBe(true);
  });

  it('the screen: sharp only at the image, a spot elsewhere', () => {
    expect(solve({ s: 0.15 }).values.sharp).toBe(1);
    const v = solve({ s: 0.2 }).values;
    expect(v.sharp).toBe(0);
    expect(v.spot).toBeCloseTo((2 * 0.025 * 0.05) / 0.15, 12);
    expect(blurSpot(runLenses(st({ d: 0.05 })))).toBe(Infinity);
  });

  it('F = 0 is impossible', () => {
    expect(keys({ lenses: [{ F: 0, l: 0 }] })).toEqual(['lensZeroF']);
    expect(
      keys({
        lenses: [
          { F: 0.1, l: 0 },
          { F: 0.001, l: 0.2 },
        ],
      }),
    ).toEqual(['lensZeroF']);
  });

  it('presets: F from d and f, from Γ, from the object–image distance; D; two lenses', () => {
    const fd = lenses.fromPreset({ values: { d: 0.3, f: 0.6 }, options: {} });
    expect(lenses.solve(fd).values.F).toBeCloseTo(0.2, 12);
    const proj = lenses.fromPreset({ values: { f: 3, G: 50 }, options: {} });
    expect(lenses.solve(proj).values.f).toBeCloseTo(3, 9);
    const same = lenses.fromPreset({ values: { L: 0.8, G: 1 }, options: {} });
    expect(lenses.solve(same).values.F).toBeCloseTo(0.2, 12);
    const div = lenses.fromPreset({ values: { F: 0.2, d: 0.3 }, options: { kind: 'diverging' } });
    expect(lenses.solve(div).values.f).toBeCloseTo(-0.12, 12);
    const dpt = lenses.fromPreset({ values: { D: 5, D2: -2 }, options: {} });
    expect(lenses.solve(dpt).values.Dsum).toBeCloseTo(3, 12);
    expect(dpt.useD).toBe(true);
    // A magnifier: a virtual image 25 cm away, F = 10 cm → d = 25·10/35 cm.
    const lupa = lenses.fromPreset({ values: { F: 0.1, f: -0.25 }, options: {} });
    expect(lupa.d).toBeCloseTo(0.025 / 0.35, 12);
    expect(lupa.screen).toBe(false);
  });

  it('typical mistakes', () => {
    const conv = st({});
    expect(lenses.mistake!(conv, 'f', -0.15)).toBe('lensSign');
    expect(lenses.mistake!(conv, 'f', 0.075)).toBe('lensFormulaPlus');
    expect(lenses.mistake!(conv, 'f', 0.15)).toBeNull();
    const div = st({ lenses: [{ F: -0.2, l: 0 }] });
    expect(lenses.mistake!(div, 'f', 0.12)).toBe('lensDivergingReal');
    expect(lenses.mistake!(div, 'fd', 0.6)).toBe('lensDivergingSign');
    const fd = lenses.fromPreset({ values: { d: 0.3, f: 0.6 }, options: {} });
    expect(lenses.mistake!(fd, 'F', 0.9)).toBe('lensAddDistances');
    expect(lenses.mistake!(conv, 'D', 0.1)).toBe('lensDptCm');
    expect(lenses.mistake!(conv, 'G', 2)).toBe('lensGInverse');
    const two = st({
      lenses: [
        { F: 0.1, l: 0 },
        { F: 0.4, l: 0 },
      ],
    });
    expect(lenses.mistake!(two, 'Fsys', 0.5)).toBe('lensAddF');
  });
});
