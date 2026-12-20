import { describe, expect, it } from 'vitest';
import {
  defaultParams,
  deviationSeries,
  glassIndex,
  labModel,
  minDeviation,
  prism,
  prismPath,
  prismRay,
  prismSpectrum,
  rad,
  type PrismParams,
} from './index.ts';

const base: PrismParams = { glass: 1, A: 60, i: 50, light: 0, lambda: 590 };

describe('glass dispersion (Sellmeier)', () => {
  it('reproduces the catalogue indices of N-BK7 and N-SF11', () => {
    // SCHOTT: N-BK7 nd 1,51680, nF 1,52238, nC 1,51432.
    expect(glassIndex(1, 587.5618)).toBeCloseTo(1.5168, 4);
    expect(glassIndex(1, 486.1327)).toBeCloseTo(1.52238, 4);
    expect(glassIndex(1, 656.2725)).toBeCloseTo(1.51432, 4);
    // SCHOTT: N-SF11 nd 1,78472, nF 1,80651, nC 1,77596, ng 1,82533, nh 1,84235.
    expect(glassIndex(2, 587.5618)).toBeCloseTo(1.78472, 4);
    expect(glassIndex(2, 486.1327)).toBeCloseTo(1.80651, 4);
    expect(glassIndex(2, 656.2725)).toBeCloseTo(1.77596, 4);
    expect(glassIndex(2, 435.8343)).toBeCloseTo(1.82533, 4);
    expect(glassIndex(2, 404.6561)).toBeCloseTo(1.84235, 4);
    // Fused silica (Malitson): nd ≈ 1,4585.
    expect(glassIndex(0, 587.5618)).toBeCloseTo(1.4585, 3);
  });

  it('grows towards violet, more in flint than in crown and in silica', () => {
    for (const g of [0, 1, 2]) expect(glassIndex(g, 400)).toBeGreaterThan(glassIndex(g, 700));
    const spread = (g: number) => glassIndex(g, 400) - glassIndex(g, 700);
    expect(spread(2)).toBeGreaterThan(spread(1));
    expect(spread(1)).toBeGreaterThan(spread(0));
  });
});

describe('ray through a prism', () => {
  it('follows Snell twice: δ = i + i₂ − A', () => {
    const n = 1.5;
    const r = prismRay(60, 50, n);
    expect(Math.sin(rad(50))).toBeCloseTo(n * Math.sin(rad(r.r1)), 12);
    expect(r.r1 + r.r2).toBeCloseTo(60, 12);
    expect(n * Math.sin(rad(r.r2))).toBeCloseTo(Math.sin(rad(r.i2!)), 12);
    expect(r.delta).toBeCloseTo(50 + r.i2! - 60, 12);
  });

  it('has the smallest deviation at the symmetric pass, n = sin((A+δ)/2)/sin(A/2)', () => {
    const n = glassIndex(1, 587.6);
    const min = minDeviation(60, n)!;
    expect(n).toBeCloseTo(Math.sin(rad((60 + min.delta) / 2)) / Math.sin(rad(30)), 12);
    const sym = prismRay(60, min.i, n);
    expect(sym.r1).toBeCloseTo(30, 9);
    expect(sym.i2).toBeCloseTo(min.i, 9);
    expect(sym.delta).toBeCloseTo(min.delta, 9);
    // Any other angle deviates more.
    for (const i of [35, 45, 55, 70, 85])
      expect(prismRay(60, i, n).delta!).toBeGreaterThan(min.delta);
    // BK7, 60°, yellow: δmin ≈ 38,6°.
    expect(min.delta).toBeCloseTo(38.6, 1);
  });

  it('reflects totally at the second face at small incidence', () => {
    const n = glassIndex(1, 587.6);
    expect(prismRay(60, 20, n).delta).toBeNull();
    expect(minDeviation(90, 1.5)).toBeNull();
    // The drawing turns that light back into the glass.
    const path = prismPath(60, 20, n);
    expect(path.out).toBeNull();
    expect(path.back).not.toBeNull();
    expect(path.back!.y).toBeLessThan(path.exit.y);
  });

  it('draws the same angles as the formulas', () => {
    const n = glassIndex(2, 500);
    const path = prismPath(60, 55, n, 1, 1, 2);
    expect(path.out).not.toBeNull();
    const din = { x: path.entry.x - path.start.x, y: path.entry.y - path.start.y };
    const dout = { x: path.out!.x - path.exit.x, y: path.out!.y - path.exit.y };
    const turn = Math.abs(
      (Math.atan2(dout.y, dout.x) - Math.atan2(din.y, din.x)) * (180 / Math.PI),
    );
    expect(turn).toBeCloseTo(prismRay(60, 55, n).delta!, 6);
    // Bent towards the base: the outgoing ray goes down relative to the incoming one.
    expect(Math.atan2(dout.y, dout.x)).toBeLessThan(Math.atan2(din.y, din.x));
  });
});

describe('prism lab model', () => {
  it('is registered and has consistent defaults', () => {
    expect(labModel('prism')).toBe(prism);
    const d = defaultParams(prism) as PrismParams;
    expect(d).toEqual(base);
  });

  it('spreads white light: violet deviates most', () => {
    const r = prism.compute(base);
    expect(r.blocked).toBe(0);
    expect(r.deltaViolet).toBeGreaterThan(r.deltaRed);
    expect(r.spread).toBeCloseTo(r.deltaViolet - r.deltaRed, 12);
    expect(r.nViolet).toBeGreaterThan(r.nRed);
    // Flint spreads the spectrum several times wider than crown (at 70°, where
    // violet still leaves the flint prism).
    const crown70 = prism.compute({ ...base, i: 70 });
    const flint70 = prism.compute({ ...base, glass: 2, i: 70 });
    expect(flint70.blocked).toBe(0);
    expect(flint70.spread).toBeGreaterThan(2.5 * crown70.spread);
  });

  it('loses violet first to total reflection', () => {
    // Flint, 60°: at some incidence violet is reflected while red still gets out.
    let partial = false;
    for (let i = 89; i >= 0; i--) {
      const r = prism.compute({ ...base, glass: 2, i });
      if (r.blocked === 1) partial = true;
      if (r.blocked === 2) break;
    }
    expect(partial).toBe(true);
    expect(prism.compute({ ...base, i: 10 }).blocked).toBe(2);
  });

  it('uses the chosen wavelength for one colour', () => {
    const r = prism.compute({ ...base, light: 1, lambda: 450 });
    expect(r.n).toBeCloseTo(glassIndex(1, 450), 12);
    const s = prismSpectrum(base, 50);
    expect(s[0]!.nm).toBe(400);
    expect(s[s.length - 1]!.nm).toBe(700);
    // The δ(i) curve bottoms out at δmin.
    const dev = deviationSeries(base);
    const lowest = dev.reduce((a, b) => (b.y < a.y ? b : a));
    expect(Math.abs(lowest.y - prism.compute(base).deltaMin)).toBeLessThan(0.3);
  });
});
