import { describe, expect, it } from 'vitest';
import { gas, gasAt, loadAt, pistonLoad, R_GAS, runGas, type GasState } from './gas.ts';

const base = gas.defaultState();
const st = (p: Partial<GasState>): GasState => ({ ...base, ...p });
const solve = (p: Partial<GasState>) => gas.solve(st(p));
const keys = (p: Partial<GasState>) => solve(p).issues.map((i) => i.key);

describe('Ф-21 gas laws', () => {
  it('every state lies on pV = νRT', () => {
    const run = runGas(st({ process: 'combined', p2: 3e5, T2: 450 }));
    for (const q of run.path) expect(q.p * q.V).toBeCloseTo(q.n * R_GAS * q.T, 6);
    const v = solve({ n: 1, T1: 300, V1: 0.0249 }).values;
    expect(v.p1).toBeCloseTo((R_GAS * 300) / 0.0249, 6);
  });

  it('isotherm, isobar, isochore', () => {
    const iso = solve({ process: 'isothermal', V1: 0.006, V2: 0.002 }).values;
    expect(iso.p2! * 0.002).toBeCloseTo(iso.p1! * 0.006, 6);
    expect(iso.T2).toBe(300);
    const bar = solve({ process: 'isobaric', T1: 200, T2: 500, V1: 0.002 }).values;
    expect(bar.V2).toBeCloseTo(0.005, 12);
    expect(bar.p2).toBeCloseTo(bar.p1!, 9);
    const cho = solve({ process: 'isochoric', T1: 300, T2: 450 }).values;
    expect(cho.kp).toBeCloseTo(1.5, 12);
    expect(cho.V2).toBe(base.V1);
  });

  it('combined gas law: p₁V₁/T₁ = p₂V₂/T₂', () => {
    const v = solve({ process: 'combined', V1: 0.002, T1: 300, p2: 2e5, T2: 400 }).values;
    expect((v.p1! * v.V1!) / v.T1!).toBeCloseTo((v.p2! * v.V2!) / v.T2!, 9);
  });

  it('the valve: at constant V and T the pressure follows the amount', () => {
    const v = solve({ process: 'valve', n: 1, dn: -0.25, V1: 0.008 }).values;
    expect(v.kp).toBeCloseTo(0.75, 12);
    expect(v.dm).toBeCloseTo(-0.25 * 0.029, 12);
    expect(keys({ process: 'valve', n: 0.1, dn: -0.2 })).toContain('gasValveEmpty');
  });

  it("Dalton's law: partial pressures add up", () => {
    const v = solve({ n: 0.5, nB: 1.5, V1: 0.008, T1: 400, process: 'isobaric' }).values;
    expect(v.pA! + v.pB!).toBeCloseTo(v.p1!, 6);
    expect(v.pB! / v.pA!).toBeCloseTo(3, 12);
  });

  it('the piston stops at the top and the rest goes at constant volume', () => {
    const run = runGas(st({ process: 'isobaric', V1: 0.005, T1: 300, T2: 900, Vstop: 0.01 }));
    expect(run.stopped).toBe(true);
    expect(run.last.V).toBeCloseTo(0.01, 12);
    // Up to 600 K the gas expands to 10 L, then heats at constant volume: p rises 1,5 times.
    expect(run.last.p / run.first.p).toBeCloseTo(1.5, 9);
    expect(run.issues.map((i) => i.key)).toContain('gasStop');
  });

  it('the cylinder bursts, absolute zero and negative pressure are impossible', () => {
    const burst = solve({ process: 'isochoric', n: 1, V1: 0.001, T1: 300, T2: 2000 });
    expect(burst.issues.find((i) => i.key === 'gasBurst')?.kind).toBe('accident');
    expect(burst.values.p2).toBeUndefined();
    expect(keys({ process: 'isobaric', T2: -10 })).toContain('gasAbsoluteZero');
    expect(keys({ process: 'combined', p2: -1, T2: 300 })).toContain('gasNegative');
    expect(keys({ process: 'isochoric', T2: 50 })).toContain('gasReal');
    expect(keys({ process: 'isobaric', T2: undefined })).toContain('gasNoTarget');
  });

  it('weights on the piston and the path between the states', () => {
    const s = st({ S: 0.01, patm: 1e5, g: 10 });
    expect(pistonLoad(s, 1.2e5)).toBeCloseTo(20, 9);
    // A locked piston and the stop keep the weights that were put on the piston.
    const iso = gas.solve(st({ process: 'isochoric', T2: 600 })).values;
    expect(iso.load2).toBeCloseTo(iso.load1!, 9);
    const top = runGas(st({ process: 'isobaric', T2: 1800 }));
    expect(top.stopped).toBe(true);
    expect(loadAt(base, top, top.last)).toBeCloseTo(pistonLoad(base, top.first.p), 9);
    const run = runGas(st({ process: 'isochoric', T2: 600 }));
    expect(gasAt(run, 0.5).T).toBeCloseTo(450, 9);
  });

  it('presets: the bank gives p, V, T in its own way', () => {
    // m = pVM/(RT): 50 m³ of air at 100 kPa and 290 K.
    const room = gas.fromPreset({ values: { p1: 1e5, V1: 50, T1: 290 }, options: { gas: 'air' } });
    expect(gas.solve(room).values.m).toBeCloseTo((1e5 * 50 * 0.029) / (R_GAS * 290), 6);
    // Celsius and ratios.
    const tyre = gas.fromPreset({
      values: { p1: 2e5, t1: 7, t2: 47 },
      options: { process: 'isochoric' },
    });
    expect(gas.solve(tyre).values.p2).toBeCloseTo((2e5 * 320.15) / 280.15, 6);
    const k = gas.fromPreset({ values: { T1: 300, kV: 2 }, options: { process: 'isobaric' } });
    expect(gas.solve(k).values.T2).toBeCloseTo(600, 9);
    // M from the density.
    const M = gas.fromPreset({ values: { p1: 1e5, T1: 300, rho: 1.2 }, options: {} });
    expect(gas.solve(M).values.M).toBeCloseTo((1.2 * R_GAS * 300) / 100, 9);
    expect(gas.solve(M).values.rho1).toBeCloseTo(1.2, 9);
  });

  it('typical mistakes', () => {
    const cho = st({ process: 'isochoric', T1: 300.15, T2: 400.15 });
    const p1 = gas.solve(cho).values.p1!;
    expect(gas.mistake!(cho, 'p2', (p1 * 127) / 27)).toBe('gasCelsius');
    const iso = st({ process: 'isothermal', V1: 0.006, V2: 0.002 });
    const v = gas.solve(iso).values;
    expect(gas.mistake!(iso, 'p2', (v.p1! * 0.002) / 0.006)).toBe('gasInverse');
    const comb = st({ process: 'combined', V1: 0.002, T1: 300, p2: 2e5, T2: 400 });
    const c = gas.solve(comb).values;
    expect(gas.mistake!(comb, 'V2', (c.V1! * c.p1!) / c.p2!)).toBe('gasCombinedT');
    expect(gas.mistake!(comb, 'V2', c.V2!)).toBeNull();
    const mix = st({ n: 0.5, nB: 1.5 });
    expect(gas.mistake!(mix, 'p1', gas.solve(mix).values.pA!)).toBe('gasPartial');
  });
});
