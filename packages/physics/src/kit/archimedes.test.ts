import { describe, expect, it } from 'vitest';
import { archFill, archimedes, archSolveState, type ArchState } from './archimedes.ts';

const at = (p: Record<string, number>, options: Record<string, string> = {}) =>
  archimedes.fromPreset({ values: p, options });
const solve = (s: ArchState) => archimedes.solve(s);

describe('archimedes (Ф-15)', () => {
  it('fully submerged body on a thread: F_A = ρgV, weight in water = mg − F_A', () => {
    const s = at({ V: 0.001, rho: 2700, g: 10 }, { support: 'thread' });
    const { values, issues } = solve(s);
    expect(issues.filter((i) => i.kind !== 'note')).toEqual([]);
    expect(values.FA).toBeCloseTo(10, 9);
    expect(values.P).toBeCloseTo(27, 9);
    expect(values.Pw).toBeCloseTo(17, 9);
    expect(values.share).toBeCloseTo(100, 9);
    // The level rises by V/S, the scales show water + F_A/g.
    expect(values.dh).toBeCloseTo(0.001 / s.S, 12);
    expect(values.scale).toBeCloseTo(1000 * s.S * s.h0 + 1, 9);
  });

  it('weights in air and water give the volume and the density', () => {
    const s = at({ P: 10, Pw: 6, g: 10 });
    const { values } = solve(s);
    expect(values.V).toBeCloseTo(4e-4, 12);
    expect(values.rho).toBeCloseTo(2500, 6);
    expect(values.Pw).toBeCloseTo(6, 9);
    expect(archimedes.mistake!(s, 'rho', (1000 * 10) / 6)).toBe('archDensityRatio');
  });

  it('a floating body sinks to the share ρ/ρ_ж; ice 90 %', () => {
    const s = at({ rho: 900, V: 0.001, g: 10 });
    const { values, issues } = solve(s);
    expect(values.share).toBeCloseTo(90, 6);
    expect(values.FA).toBeCloseTo(9, 6);
    expect(values.above).toBeCloseTo(0.1 * s.hb, 9);
    expect(issues).toEqual([]);
    expect(archimedes.mistake!(s, 'share', (1000 / 900) * 100)).toBe('archShareInverse');
    expect(archimedes.mistake!(s, 'FA', 10)).toBe('archWholeVolume');
  });

  it('floating share from the liquid density and back', () => {
    const s = at({ rho: 600, p: 75 });
    expect(s.rhoL).toBeCloseTo(800, 9);
    expect(solve(s).values.share).toBeCloseTo(75, 6);
    const c = at({ a: 0.1, above: 0.02 });
    expect(c.rho).toBeCloseTo(800, 9);
    expect(solve(c).values.above).toBeCloseTo(0.02, 9);
  });

  it('a raft carries ρ_ж·V − m; more load sinks it', () => {
    const s = at({ n: 4, V: 0.4, rho: 600, g: 10 });
    const { values } = solve(s);
    expect(values.mMax).toBeCloseTo(4 * 0.1 * 400, 6);
    expect(archimedes.mistake!(s, 'mMax', 400)).toBe('archCapacityTotal');
    const heavy = solve({ ...s, load: values.mMax! + 1 });
    expect(heavy.issues.map((i) => i.key)).toContain('archRaftSank');
    const ok = solve({ ...s, load: values.mMax! - 1 });
    expect(ok.issues.map((i) => i.key)).not.toContain('archRaftSank');
  });

  it('a heavy body rests on the bottom: N = mg − F_A', () => {
    const s = at({ m: 0.2, V: 1.5e-4, g: 10 });
    const r = archSolveState(s);
    expect(r.pose).toBe('bottom');
    expect(solve(s).values.N).toBeCloseTo(2 - 1.5, 9);
  });

  it('a light body held under by a rod: F = F_A − mg', () => {
    const s = at({ rho: 240, V: 5e-4, g: 10 }, { support: 'push' });
    expect(solve(s).values.F).toBeCloseTo((1000 - 240) * 10 * 5e-4, 9);
  });

  it('a body on a thread that floats: the thread goes slack', () => {
    const s = at({ rho: 500, V: 1e-3 }, { support: 'thread' });
    const { issues, values } = solve(s);
    expect(issues.map((i) => i.key)).toContain('archThreadSlack');
    expect(values.share).toBeCloseTo(50, 6);
  });

  it('overflow: the extra liquid is poured out and counted', () => {
    const s: ArchState = {
      ...at({ V: 0.001, rho: 2700 }, { support: 'thread' }),
      H: 0.13,
      h0: 0.125,
    };
    const { values, issues } = solve(s);
    expect(values.spilled).toBeCloseTo(0.001 - s.S * 0.005, 12);
    expect(values.h).toBeCloseTo(0.13, 12);
    expect(issues.map((i) => i.key)).toContain('archOverflow');
  });

  it('two liquids: a body on the interface, ρV = ρ₁V₁ + ρ₂V₂', () => {
    // Water under oil 900; the body 950 sits half in each when the oil is thick enough.
    const s = at({ rho: 950, a: 0.04, rho2: 900, h2: 0.2, S: 0.04, H: 0.6, h0: 0.15 });
    const { values } = solve(s);
    const f = archFill(s, archSolveState(s).fill.z);
    expect(f.o2 + f.o1).toBeCloseTo(0.04, 9);
    expect(f.o1).toBeCloseTo(0.02, 6);
    expect(values.FA).toBeCloseTo(950 * 10 * 6.4e-5, 9);
  });

  it('impossible: a body wider than the vessel; a heavier layer on top', () => {
    const big = { ...at({ a: 0.2 }), S: 0.01 };
    expect(solve(big).issues.map((i) => i.key)).toContain('archBodyTooBig');
    const s = at({ rho2: 1200, h2: 0.01 });
    expect(solve(s).issues.map((i) => i.key)).toContain('archLayerHeavier');
  });

  it('presets give a solvable state and the asked value', () => {
    for (const p of <Record<string, number>[]>[
      { V: 2e-3, rho: 7800 },
      { P: 5, Pw: 3 },
      { rho: 400, V: 0.01 },
      { n: 3, V: 0.3, rho: 600, load: 50 },
    ]) {
      const { issues, values } = solve(at(p));
      expect(issues.filter((i) => i.kind === 'impossible')).toEqual([]);
      expect(values.FA).toBeGreaterThan(0);
    }
  });
});
