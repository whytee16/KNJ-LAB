import { describe, expect, it } from 'vitest';
import {
  CORD_LENGTH,
  defaultParams,
  labModel,
  waveAt,
  waveFront,
  waveNodes,
  waveProfile,
  waveVelocityAt,
  waves,
  type WaveParams,
} from './index.ts';

const base: WaveParams = { mode: 0, kind: 0, A: 10, f: 1, v: 1.5, n: 3, xp: 1.5 };

describe('travelling wave', () => {
  it('has λ = v/ν = vT', () => {
    const r = waves.compute(base);
    expect(r.lambda).toBeCloseTo(1.5, 12);
    expect(r.T).toBeCloseTo(1, 12);
    expect(r.lambda).toBeCloseTo(base.v * r.T, 12);
    const r2 = waves.compute({ ...base, f: 0.5, v: 2 });
    expect(r2.lambda).toBeCloseTo(4, 12);
  });

  it('reaches a point x/v later and repeats the motion of the source there', () => {
    const x = 2.1;
    const delay = x / base.v;
    expect(waveAt(base, x, delay * 0.99)).toBe(0);
    for (const t of [1.5, 2.2, 3.7, 5])
      expect(waveAt(base, x, t)).toBeCloseTo(waveAt(base, 0, t - delay), 12);
    expect(waveFront(base, 1)).toBeCloseTo(1.5, 12);
    expect(waveFront(base, 100)).toBe(CORD_LENGTH);
    expect(waves.compute({ ...base, xp: x }).delay).toBeCloseTo(delay, 12);
  });

  it('moves points one wavelength apart in step and half a wavelength apart oppositely', () => {
    const t = 7.3;
    expect(waveAt(base, 0.4 + 1.5, t)).toBeCloseTo(waveAt(base, 0.4, t), 12);
    expect(waveAt(base, 0.4 + 0.75, t)).toBeCloseTo(-waveAt(base, 0.4, t), 12);
    expect(waves.compute({ ...base, xp: 3 }).lag).toBeCloseTo(2, 12);
  });

  it('gives the velocity of a piece of cord, not of the wave', () => {
    const h = 1e-6;
    for (const t of [2, 3.1, 4.6]) {
      const num = (waveAt(base, 1, t + h) - waveAt(base, 1, t - h)) / (2 * h);
      expect(waveVelocityAt(base, 1, t)).toBeCloseTo(num, 6);
    }
    // The largest speed of a piece is Aω = 0,1 · 2π ≈ 0,63 m/s, independent of v.
    const peak = Math.max(
      ...Array.from({ length: 400 }, (_, k) => waveVelocityAt(base, 0, k / 400)),
    );
    expect(peak).toBeCloseTo(0.1 * 2 * Math.PI, 3);
  });
});

describe('standing wave', () => {
  const st: WaveParams = { ...base, mode: 1, n: 3 };

  it('fits n half-waves on the cord: L = nλ/2, ν = n·v/(2L)', () => {
    const r = waves.compute(st);
    expect((st.n * r.lambda) / 2).toBeCloseTo(CORD_LENGTH, 12);
    expect(r.freq).toBeCloseTo((3 * 1.5) / 8, 12);
    expect(waves.compute({ ...st, n: 1 }).freq * 3).toBeCloseTo(r.freq, 12);
    expect(r.nodes).toBe(4);
    expect(r.antinodes).toBe(3);
    expect(r.nodeGap).toBeCloseTo(CORD_LENGTH / 3, 12);
  });

  it('keeps the nodes still and swings the antinodes with amplitude A', () => {
    const nodes = waveNodes(st);
    expect(nodes).toHaveLength(4);
    for (const x of nodes)
      for (const t of [0.3, 1.1, 2.9]) expect(waveAt(st, x, t)).toBeCloseTo(0, 12);
    const antinode = CORD_LENGTH / 6;
    expect(Math.abs(waveAt(st, antinode, 0))).toBeCloseTo(0.1, 12);
    expect(waves.compute({ ...st, xp: antinode }).ampPoint).toBeCloseTo(10, 9);
    expect(waves.compute({ ...st, xp: nodes[1]! }).ampPoint).toBeCloseTo(0, 9);
    // The whole cord passes through the straight line at the same moment (t = T/4).
    const T = waves.compute(st).T;
    for (const pt of waveProfile(st, T / 4)) expect(pt.y).toBeCloseTo(0, 12);
  });
});

describe('waves lab model', () => {
  it('is registered and has consistent defaults', () => {
    expect(labModel('waves')).toBe(waves);
    expect(defaultParams(waves)).toEqual(base);
  });
});
