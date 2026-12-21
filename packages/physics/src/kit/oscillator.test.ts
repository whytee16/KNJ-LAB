import { describe, expect, it } from 'vitest';
import { oscAt, oscCount, oscillator, runOscillator, type OscState } from './oscillator.ts';

const base = oscillator.defaultState();
const st = (p: Partial<OscState>): OscState => ({ ...base, ...p });
const solve = (p: Partial<OscState>) => oscillator.solve(st(p));
const keys = (p: Partial<OscState>) => solve(p).issues.map((i) => i.key);

describe('Ф-18 spring oscillator', () => {
  it('T = 2π√(m/k), energy, largest speed and acceleration', () => {
    const { values: v, issues } = solve({ m: 0.4, k: 40, x0: 0.1 });
    expect(v.T).toBeCloseTo(2 * Math.PI * 0.1, 9);
    expect(v.omega).toBeCloseTo(10, 9);
    expect(v.nu).toBeCloseTo(1 / v.T!, 9);
    expect(v.E).toBeCloseTo(0.2, 9);
    expect(v.vmax).toBeCloseTo(1, 9);
    expect(v.amax).toBeCloseTo(10, 9);
    expect(v.Fmax).toBeCloseTo(4, 9);
    expect(issues).toHaveLength(0);
  });

  it('the motion is exactly x = A·cos(ωt + φ₀) and energy is conserved', () => {
    const s = st({ m: 1, k: 100, x0: 0.03, v0: 0.4 });
    const run = runOscillator(s);
    const { A, phi0 } = { A: 0.05, phi0: Math.atan2(-0.04, 0.03) };
    expect(solve(s).values.A).toBeCloseTo(A, 12);
    for (const t of [0, 0.1, 0.77, 3.3]) {
      const p = oscAt(run, t);
      expect(p.x).toBeCloseTo(A * Math.cos(10 * t + phi0), 12);
      expect(p.v).toBeCloseTo(-A * 10 * Math.sin(10 * t + phi0), 12);
      expect(p.a).toBeCloseTo(-100 * p.x, 12);
      expect((100 * p.x ** 2) / 2 + p.v ** 2 / 2).toBeCloseTo(0.125, 12);
    }
  });

  it('a vertical spring: equilibrium lower by mg/k, the same period', () => {
    const h = solve({ m: 0.5, k: 50, x0: 0.02 });
    const v = solve({ m: 0.5, k: 50, x0: 0.02, orient: 'vertical' });
    expect(v.values.T).toBeCloseTo(h.values.T!, 12);
    expect(v.values.dl0).toBeCloseTo(0.1, 12);
    expect(v.values.Fmax).toBeCloseTo(50 * 0.12, 9);
    expect(v.issues.map((i) => i.key)).toContain('oscVerticalShift');
  });

  it('springs in series and in parallel', () => {
    expect(solve({ connect: 'series', k: 100, k2: 300 }).values.keff).toBeCloseTo(75, 9);
    const par = solve({ connect: 'parallel', k: 100, k2: 300, m: 1 });
    expect(par.values.keff).toBe(400);
    expect(par.values.T).toBeCloseTo(Math.PI / 10, 9);
  });

  it('dry friction: the swing shrinks by 4μmg/k a period, then the load stops', () => {
    // m = 1 kg, k = 100 N/m, μ = 0,1, g = 10: μmg/k = 1 cm.
    const s = st({ m: 1, k: 100, mu: 0.1, x0: 0.095, limits: false });
    const run = runOscillator(s);
    const T = (2 * Math.PI) / 10;
    expect(oscAt(run, T / 2).x).toBeCloseTo(-0.075, 12);
    expect(oscAt(run, T).x).toBeCloseTo(0.055, 12);
    const sol = oscillator.solve(s);
    expect(sol.values.dA).toBeCloseTo(0.04, 12);
    // 9,5 → −7,5 → 5,5 → −3,5 → 1,5 cm, and there |kx| = 1,5 N > μmg = 1 N: one more half,
    // around +1 cm to 0,5 cm, where the spring (0,5 N) is weaker than friction.
    expect(sol.values.xStop).toBeCloseTo(0.005, 12);
    expect(sol.values.tStop).toBeCloseTo(2.5 * T, 9);
    expect(keys({ m: 1, k: 100, mu: 0.1, x0: 0.095, limits: false })).toContain('oscStopped');
    expect(oscAt(run, 100).x).toBeCloseTo(0.005, 12);
    expect(oscCount(run, 100)).toBe(2);
  });

  it('a small pull does not move the load against friction', () => {
    const sol = solve({ m: 1, k: 100, mu: 0.1, x0: 0.008 });
    expect(sol.values.tStop).toBe(0);
    expect(sol.values.vmax).toBe(0);
  });

  it('accidents: stretch beyond the elastic limit, closed coils', () => {
    // A strong push: the stretch reaches 15 cm, the spring yields.
    const ruined = solve({ m: 1, k: 100, x0: 0, v0: 2 });
    expect(ruined.issues.find((i) => i.key === 'oscRuined')?.kind).toBe('accident');
    const run = runOscillator(st({ m: 1, k: 100, x0: 0, v0: 2 }));
    expect(run.end).toBe('ruined');
    expect(oscAt(run, 50).x).toBeCloseTo(0.15, 9);
    // Stretched by 14 cm, it swings back to −14 cm: exactly where the coils close (0,7·20 cm).
    const knock = runOscillator(st({ m: 1, k: 100, x0: 0.14, v0: 0, dlMax: 0.2 }));
    expect(knock.issues.map((i) => i.key)).toEqual([]);
    const hard = runOscillator(st({ m: 1, k: 100, x0: 0, v0: -1.6, dlMax: 1 }));
    expect(hard.issues.map((i) => i.key)).toContain('oscCoils');
    // After the knock the load flies back with half the speed: the swing is smaller.
    expect(Math.abs(oscAt(hard, 3).x)).toBeLessThan(0.14);
    expect(solve({ x0: 0.2 }).issues[0]?.key).toBe('oscStartRuined');
    expect(solve({ x0: -0.15 }).issues[0]?.key).toBe('oscStartCoils');
  });

  it('position at a moment and number of oscillations in an interval', () => {
    const v = solve({ m: 0.1, k: 10, x0: 0.05, t1: Math.PI / 30, duration: 60 }).values;
    expect(v.x).toBeCloseTo(0.025, 9);
    expect(v.N).toBeCloseTo(60 / (Math.PI / 5), 9);
  });

  it('presets: from a period, a static stretch, an energy, a phase', () => {
    const a = oscillator.fromPreset({ values: { T: 0.5, m: 0.2 }, options: {} });
    expect(oscillator.solve(a).values.T).toBeCloseTo(0.5, 9);
    const b = oscillator.fromPreset({
      values: { dl0: 0.05, m: 2 },
      options: { orient: 'vertical' },
    });
    expect(b.k).toBeCloseTo(400, 9);
    expect(oscillator.solve(b).values.dl0).toBeCloseTo(0.05, 12);
    const c = oscillator.fromPreset({ values: { k: 200, m: 0.5, E: 0.04 }, options: {} });
    expect(oscillator.solve(c).values.A).toBeCloseTo(0.02, 12);
    const d = oscillator.fromPreset({
      values: { k: 100, m: 1, A: 0.1, phi: Math.PI / 2, t: 0 },
      options: {},
    });
    expect(oscillator.solve(d).values.x).toBeCloseTo(0, 12);
    expect(oscillator.solve(d).values.v).toBeCloseTo(-1, 12);
    const e = oscillator.fromPreset({
      values: { T: 1, m: 1, k2: 10 },
      options: { connect: 'parallel' },
    });
    expect(oscillator.solve(e).values.T).toBeCloseTo(1, 9);
    expect(e.limits).toBe(false);
  });

  it('typical mistakes', () => {
    const s = st({ m: 0.4, k: 40, x0: 0.1, connect: 'single' });
    const m = (ask: string, a: number) => oscillator.mistake!(s, ask, a);
    const T = 2 * Math.PI * 0.1;
    expect(m('T', 0.1)).toBe('oscNoTwoPi');
    expect(m('T', 2 * Math.PI * 10)).toBe('oscKOverM');
    expect(m('T', 1 / T)).toBe('frequencyForPeriod');
    expect(m('omega', 1 / T)).toBe('oscOmegaIsNu');
    expect(m('k', (2 * Math.PI * 0.4) / T)).toBe('oscNoSquare');
    expect(m('vmax', 10)).toBe('oscAccelForSpeed');
    expect(m('amax', 1)).toBe('oscSpeedForAccel');
    expect(m('E', 0.4)).toBe('energyHalf');
    expect(m('T', T)).toBeNull();
    const ser = st({ m: 1, k: 100, k2: 300, connect: 'series' });
    expect(oscillator.mistake!(ser, 'T', 2 * Math.PI * Math.sqrt(1 / 400))).toBe('springsSwapped');
    const vert = st({ m: 0.5, k: 50, orient: 'vertical' });
    expect(oscillator.mistake!(vert, 'dl0', 0.01)).toBe('forgotG');
    const at = st({ m: 1, k: 100, x0: 0.1, t1: 0.2 });
    expect(oscillator.mistake!(at, 'x', 0.1 * Math.cos((2 * Math.PI) / 180))).toBe('oscDegMode');
  });
});
