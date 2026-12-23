import { describe, expect, it } from 'vitest';
import { solveThermo, thermo, thermoStateSchema, type ThermoState } from './thermo.ts';

const st = (raw: Record<string, unknown>): ThermoState => thermoStateSchema.parse(raw);
const keys = (s: ThermoState) => solveThermo(s).issues.map((i) => i.key);
const pr = (process: Record<string, unknown>, i = 3) => st({ scene: 'process', i, process });

describe('one process', () => {
  it('isobaric expansion: A = pΔV, Q = 5/2 pΔV for a monatomic gas', () => {
    const v = solveThermo(pr({ kind: 'isobaric', p1: 200, V1: 1, V2: 3 })).values;
    expect(v.A).toBeCloseTo(400, 9);
    expect(v.dU).toBeCloseTo(600, 9);
    expect(v.Q).toBeCloseTo(1000, 9);
  });
  it('isobaric heating by ν and ΔT: A = νRΔT, Q = 5/2 νRΔT', () => {
    const v = solveThermo(
      pr({ kind: 'isobaric', by: 'nuT', nu: 2, T1: 300, p1: 100, dT: 50 }),
    ).values;
    expect(v.A).toBeCloseTo(2 * 8.31 * 50, 6);
    expect(v.Q).toBeCloseTo(2.5 * 2 * 8.31 * 50, 6);
  });
  it('isochoric: no work, Q = ΔU = 3/2 VΔp', () => {
    const v = solveThermo(pr({ kind: 'isochoric', p1: 100, V1: 5, p2: 150 })).values;
    expect(v.A).toBe(0);
    expect(v.Q).toBeCloseTo(375, 9);
  });
  it('isothermal compression: the heat given away equals the work done on the gas', () => {
    const v = solveThermo(pr({ kind: 'isothermal', p1: 100, V1: 4, Aon: 250 })).values;
    expect(v.Aon).toBeCloseTo(250, 9);
    expect(v.Q).toBeCloseTo(-250, 9);
    expect(v.dU).toBeCloseTo(0, 9);
  });
  it('adiabatic compression heats the gas: T₂ = T₁ + A′ / (3/2 νR)', () => {
    const v = solveThermo(
      pr({ kind: 'adiabatic', by: 'nuT', nu: 1, T1: 300, p1: 100, Aon: 1000 }),
    ).values;
    expect(v.T2).toBeCloseTo(300 + 1000 / (1.5 * 8.31), 6);
    expect(v.Q).toBeCloseTo(0, 6);
  });
  it('a straight line on p–V: the trapezoid', () => {
    const v = solveThermo(pr({ kind: 'linear', p1: 300, V1: 1, p2: 100, V2: 5 })).values;
    expect(v.A).toBeCloseTo(800, 9);
  });
  it('no end of the process given', () => {
    expect(keys(pr({ kind: 'isochoric', p1: 100, V1: 2 }))).toContain('thermo.needTarget');
  });
  it('mistakes: Q as ΔU, a diatomic count, isothermal as a rectangle', () => {
    const s = pr({ kind: 'isobaric', p1: 200, V1: 1, V2: 3 });
    expect(thermo.mistake!(s, 'Q', 600)).toBe('thermoQasU');
    expect(thermo.mistake!(s, 'Q', 400)).toBe('thermoQasA');
    expect(thermo.mistake!(s, 'dU', 1000)).toBe('thermoUasQ');
    expect(thermo.mistake!(s, 'A', -400)).toBe('thermoWorkSign');
    expect(thermo.mistake!(s, 'A', 400000)).toBe('thermoUnits');
    const iso = pr({ kind: 'isothermal', p1: 100, V1: 1, V2: 3 });
    expect(thermo.mistake!(iso, 'A', 200)).toBe('thermoIsoLinear');
  });
});

describe('cycle 1–2–3–4', () => {
  it('work, heat received, efficiency and the Carnot limit', () => {
    const v = solveThermo(st({ scene: 'cycle', cycle: { p1: 100, p2: 200, V1: 1, V2: 2 } })).values;
    expect(v.Acycle).toBeCloseTo(100, 9);
    expect(v.Qin).toBeCloseTo(150 + 500, 9);
    expect(v.etaCycle).toBeCloseTo(100 / 6.5, 9);
    expect(v.etaCarnot).toBeCloseTo(75, 9);
    const s = st({ scene: 'cycle', cycle: { p1: 100, p2: 200, V1: 1, V2: 2 } });
    expect(thermo.mistake!(s, 'etaCycle', 20)).toBe('thermoCycleQin');
    expect(thermo.mistake!(s, 'etaCycle', 75)).toBe('thermoCycleCarnot');
  });
  it('a cycle with p₂ ≤ p₁ is not this cycle', () => {
    expect(keys(st({ scene: 'cycle', cycle: { p1: 200, p2: 100 } }))).toContain(
      'thermo.cycleShape',
    );
  });
});

describe('machines', () => {
  const eng = (engine: Record<string, unknown>) => st({ scene: 'engine', engine });
  it('an engine from Q₁ and Q₂', () => {
    const v = solveThermo(eng({ Q1: 100, Q2: 60 })).values;
    expect(v.eta).toBeCloseTo(40, 9);
    expect(v.W).toBeCloseTo(40, 9);
  });
  it('from η and A: the heat given to the cold reservoir', () => {
    const v = solveThermo(eng({ eta: 25, A: 20 })).values;
    expect(v.Q2).toBeCloseTo(60, 9);
  });
  it('an ideal engine takes η from the temperatures', () => {
    const s = eng({ ideal: true, Th: 500, Tc: 300, Q1: 200 });
    expect(solveThermo(s).values.W).toBeCloseTo(80, 9);
    expect(thermo.mistake!(s, 'eta', 100 * (1 - 27 / 227))).toBe('thermoCelsius');
  });
  it('better than Carnot is impossible', () => {
    expect(keys(eng({ Q1: 100, Q2: 30, Th: 400, Tc: 300 }))).toContain('thermo.overCarnot');
  });
  it('more work than heat is impossible', () => {
    expect(keys(eng({ Q1: 100, A: 150 }))).toContain('thermo.perpetual');
  });
  it('a refrigerator gives the room Q₂ + A; an ideal heat pump', () => {
    const f = eng({ machine: 'fridge', Q2: 2000, A: 500 });
    expect(solveThermo(f).values.Q1).toBeCloseTo(2500, 9);
    expect(thermo.mistake!(f, 'Q1', 1500)).toBe('thermoFridgeSign');
    const p = eng({ machine: 'pump', ideal: true, Th: 300, Tc: 270, A: 100 });
    expect(solveThermo(p).values.copMax).toBeCloseTo(10, 9);
    expect(solveThermo(p).values.Q1).toBeCloseTo(1000, 9);
  });
  it('three numbers that disagree', () => {
    expect(keys(eng({ Q1: 100, Q2: 60, A: 50 }))).toContain('thermo.conflict');
  });
});
