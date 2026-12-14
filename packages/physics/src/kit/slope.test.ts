import { checkLabTask } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { solveSlopeBody } from '../mechanics/body.ts';
import { slope, slopeMotion, slopeRun, type SlopeState } from './slope.ts';

const make = (p: Partial<SlopeState>): SlopeState =>
  slope.stateSchema.parse({ ...slope.defaultState(), ...p }) as SlopeState;
const solve = (s: SlopeState) => slope.solve(s);
const keys = (s: SlopeState) => solve(s).issues.map((i) => i.key);
const near = (a: number | undefined, b: number, eps = 1e-9) =>
  expect(Math.abs((a ?? NaN) - b)).toBeLessThanOrEqual(eps * Math.max(1, Math.abs(b)));
const link = (ask: string, values: Record<string, number>, options = {}) => ({
  ask,
  values,
  options,
});
const S30 = 0.5;
const C30 = Math.sqrt(3) / 2;

describe('slope body solver (ADR-0010)', () => {
  it('slides down with g(sinα − μcosα); stays when tgα ≤ μ', () => {
    const r = solveSlopeBody({ m: 1, g: 10, alpha: 30, F: 0, phi: 0, muS: 0.2, muK: 0.2 });
    near(r.a, -10 * (S30 - 0.2 * C30));
    const hold = solveSlopeBody({ m: 1, g: 10, alpha: 30, F: 0, phi: 0, muS: 0.6, muK: 0.6 });
    expect(hold.moves).toBe(false);
    near(hold.friction, 5);
  });

  it('pushed up: slows with g(sinα + μcosα), stops, slides back slower', () => {
    const r = solveSlopeBody({ m: 1, g: 10, alpha: 30, F: 0, phi: 0, muS: 0.2, muK: 0.2, v0: 6 });
    near(r.a1, -10 * (S30 + 0.2 * C30));
    near(r.tStop!, 6 / (10 * (S30 + 0.2 * C30)));
    expect(r.moves).toBe(true);
    near(r.a, -10 * (S30 - 0.2 * C30));
  });

  it('a horizontal push presses the block into the slope', () => {
    const r = solveSlopeBody({ m: 2, g: 10, alpha: 30, F: 10, phi: -30, muS: 0, muK: 0 });
    near(r.N, 20 * C30 + 10 * S30);
    near(r.drive, 10 * C30 - 20 * S30);
  });
});

describe('slope (Ф-07)', () => {
  it('the default: slides from the top of 2 m, time and speed at the foot', () => {
    const s = slope.defaultState();
    const v = solve(s).values;
    const a = 9.8 * (S30 - 0.2 * C30);
    near(v.a, a);
    near(v.tEnd, Math.sqrt((2 * 2) / a));
    near(v.vEnd, Math.sqrt(2 * a * 2));
    near(v.h, 1);
  });

  it('the trap: tgα ≤ μ — it stays, the friction is mg·sinα, not μN', () => {
    const s = make({ alpha: 20, muS: 0.5, muK: 0.5, g: 10 });
    const v = solve(s).values;
    near(v.a, 0);
    near(v.friction, 10 * Math.sin((20 * Math.PI) / 180));
    expect(keys(s)).toContain('slopeHolds');
    expect(v.tEnd).toBeUndefined();
    const wrong = Math.abs(10 * (Math.sin(Math.PI / 9) - 0.5 * Math.cos(Math.PI / 9)));
    expect(slope.mistake!(s, 'a', wrong)).toBe('slopeStatic');
  });

  it('pushed up from the foot: stops, then slides back or stays', () => {
    const back = make({ v0: 4, start: 'bottom', g: 10, L: 10 });
    const v = solve(back).values;
    const a1 = 10 * (S30 + 0.2 * C30);
    near(v.tStop, 4 / a1);
    near(v.sStop, 16 / (2 * a1));
    expect(keys(back)).toContain('slopeSlidesBack');
    const mo = slopeMotion(back, slopeRun(back));
    expect(mo.endAt).toBe('bottom');
    near(v.vEnd, Math.sqrt(2 * 10 * (S30 - 0.2 * C30) * v.sStop!));
    expect(slope.mistake!(back, 'a', 10 * (S30 - 0.2 * C30))).toBe('frictionSign');
    const stays = make({ v0: 4, start: 'bottom', g: 10, L: 10, muS: 0.7, muK: 0.7 });
    expect(keys(stays)).toContain('slopeStopsStays');
    // Too fast: it flies over the top.
    const over = make({ v0: 20, start: 'bottom', g: 10, L: 2 });
    expect(keys(over)).toContain('slopeTopReached');
  });

  it('raising evenly, the efficiency, the work against friction', () => {
    const s = make({ m: 10, g: 10, alpha: 30, muS: 0.2, muK: 0.2, L: 4 });
    const v = solve(s).values;
    const Fup = 100 * (S30 + 0.2 * C30);
    near(v.Fup, Fup);
    near(v.eff, (100 * 50) / Fup);
    near(v.Afr, Fup * 4 - 100 * 2);
    expect(slope.mistake!(make({ m: 10, g: 10, muS: 0, muK: 0 }), 'Fup', 200)).toBe('heightLength');
    expect(slope.mistake!(s, 'mgSin', 100 * C30)).toBe('sinCos');
  });

  it('so it cannot be: μ < 0, μ sliding above μ static; «зашкал»', () => {
    expect(keys(make({ muS: -0.1, muK: -0.1 }))).toEqual(['muNegative']);
    expect(keys(make({ muS: 0.1, muK: 0.3 }))).toEqual(['muKineticOver']);
    expect(keys(make({ F: 20, dyn: 10 }))).toContain('dynOverflow');
  });

  it('task links: angle from h and L, μ from the efficiency, the height from an even pull', () => {
    // h = 3 m, L = 5 m, μ = 0,1, g = 10: v² = 2g(h − μ·4).
    expect(
      checkLabTask(slope, link('vEnd', { h: 3, L: 5, mu: 0.1, m: 1 }), Math.sqrt(20 * 2.6)).status,
    ).toBe('correct');
    // КПД 50 %, h = 1, L = 4, m = 40: F = mgh/(ηL) = 200 N.
    expect(checkLabTask(slope, link('Fup', { eff: 50, h: 1, L: 4, m: 40 }), 200).status).toBe(
      'correct',
    );
    // L = 5 m, weight 600 N, pulled evenly without friction by 150 N: h = 1,25 m.
    expect(
      checkLabTask(slope, link('h', { L: 5, p: 600, F: 150, mu: 0 }, { uniform: true }), 1.25)
        .status,
    ).toBe('correct');
    // Given F = 300 N on L = 4, h = 1, m = 60: η = 600/1200 = 50 %.
    expect(checkLabTask(slope, link('eff', { L: 4, h: 1, m: 60, F: 300 }), 50).status).toBe(
      'correct',
    );
  });
});
