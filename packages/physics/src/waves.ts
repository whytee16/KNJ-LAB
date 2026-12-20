import type { LabModel } from './lab-model.ts';

/*
 * Mechanical waves on a cord (transverse) or a long soft spring (longitudinal).
 *
 * Travelling wave: the source at x = 0 starts to oscillate at t = 0 and the wave runs along the cord
 * with speed v; a point at distance x starts x/v later and repeats the motion of the source:
 *   s(x, t) = A sin(ω(t − x/v)) for t ≥ x/v, otherwise 0;  ω = 2πf, λ = v/f = vT.
 * The cord is long: the far end does not send the wave back (it is absorbed).
 *
 * Standing wave: a cord of length L fixed at both ends, set swinging at its n-th harmonic. The waves
 * running both ways add up to s(x, t) = A sin(nπx/L) cos(ωt) with L = nλ/2, f_n = n v/(2L):
 * nodes every λ/2 that never move, antinodes between them swinging with amplitude A.
 *
 * s is the displacement of a piece of the cord: across the cord for a transverse wave, along it for a
 * longitudinal one. Small amplitudes, no damping, the speed does not depend on the frequency.
 */

/** Length of the cord (spring) shown in the lab, m. */
export const CORD_LENGTH = 4;

export type WaveParams = {
  /** 0 — a travelling wave, 1 — a standing wave (cord fixed at both ends). */
  mode: number;
  /** 0 — transverse (cord), 1 — longitudinal (spring). */
  kind: number;
  /** Amplitude, cm. */
  A: number;
  /** Frequency of the source, Hz (travelling wave). */
  f: number;
  /** Wave speed, m/s. */
  v: number;
  /** Harmonic number (standing wave). */
  n: number;
  /** The marked point on the cord, m from the source. */
  xp: number;
};

export type WaveResults = {
  /** Frequency of the motion, Hz (f, or f_n for a standing wave). */
  freq: number;
  T: number;
  lambda: number;
  /** Time for the wave to run the whole cord, s. */
  tEnd: number;
  /** The marked point starts this much later than the source, s. */
  delay: number;
  /** Phase lag of the marked point behind the source, in periods (x/λ). */
  lag: number;
  /** Standing wave: nodes (with the ends), antinodes, distance between neighbouring nodes. */
  nodes: number;
  antinodes: number;
  nodeGap: number;
  /** Amplitude of the marked point, cm. */
  ampPoint: number;
};

export const waves: LabModel<WaveParams, WaveResults> = {
  code: 'waves',
  params: {
    mode: {
      min: 0,
      max: 1,
      step: 1,
      default: 0,
      unit: '1',
      symbol: '',
      choices: [
        { value: 0, key: 'travelling' },
        { value: 1, key: 'standing' },
      ],
    },
    kind: {
      min: 0,
      max: 1,
      step: 1,
      default: 0,
      unit: '1',
      symbol: '',
      choices: [
        { value: 0, key: 'transverse' },
        { value: 1, key: 'longitudinal' },
      ],
    },
    A: { min: 2, max: 20, step: 1, default: 10, unit: 'cm', symbol: 'A' },
    f: {
      min: 0.2,
      max: 2,
      step: 0.1,
      default: 1,
      unit: 'Hz',
      symbol: 'ν',
      when: { param: 'mode', value: 0 },
    },
    v: { min: 0.5, max: 4, step: 0.1, default: 1.5, unit: 'm/s', symbol: 'v' },
    n: {
      min: 1,
      max: 6,
      step: 1,
      default: 3,
      unit: '1',
      symbol: 'n',
      when: { param: 'mode', value: 1 },
    },
    xp: { min: 0, max: CORD_LENGTH, step: 0.05, default: 1.5, unit: 'm', symbol: 'x' },
  },
  results: {
    freq: { unit: 'Hz', symbol: 'ν', digits: 2 },
    T: { unit: 's', symbol: 'T', digits: 2 },
    lambda: { unit: 'm', symbol: 'λ', digits: 2 },
    tEnd: { unit: 's', symbol: 't', digits: 2, when: { param: 'mode', value: 0 } },
    delay: { unit: 's', symbol: 'Δt', digits: 2, when: { param: 'mode', value: 0 } },
    lag: { unit: '1', symbol: 'x/λ', digits: 2, when: { param: 'mode', value: 0 } },
    nodes: { unit: '1', symbol: '', digits: 0, when: { param: 'mode', value: 1 } },
    antinodes: { unit: '1', symbol: '', digits: 0, when: { param: 'mode', value: 1 } },
    nodeGap: { unit: 'm', symbol: 'λ/2', digits: 2, when: { param: 'mode', value: 1 } },
    ampPoint: { unit: 'cm', symbol: 'Aₓ', digits: 1 },
  },
  compute: (p) => {
    const freq = waveFrequency(p);
    const lambda = p.v / freq;
    const standing = p.mode === 1;
    return {
      freq,
      T: 1 / freq,
      lambda,
      tEnd: CORD_LENGTH / p.v,
      delay: p.xp / p.v,
      lag: p.xp / lambda,
      nodes: standing ? p.n + 1 : 0,
      antinodes: standing ? p.n : 0,
      nodeGap: lambda / 2,
      ampPoint: standing ? Math.abs(p.A * Math.sin((p.n * Math.PI * p.xp) / CORD_LENGTH)) : p.A,
    };
  },
  assumptions: [
    'labs.assumptions.smallWaves',
    'labs.assumptions.noDamping',
    'labs.assumptions.waveCordEnd',
  ],
};

/** Frequency of the motion: the source's for a travelling wave, the n-th harmonic for a standing one. */
export function waveFrequency(p: WaveParams): number {
  return p.mode === 1 ? (p.n * p.v) / (2 * CORD_LENGTH) : p.f;
}

/** Displacement of the piece of cord at x (m) at time t (s), metres. */
export function waveAt(p: WaveParams, x: number, t: number): number {
  const A = p.A / 100;
  const w = 2 * Math.PI * waveFrequency(p);
  if (p.mode === 1) return A * Math.sin((p.n * Math.PI * x) / CORD_LENGTH) * Math.cos(w * t);
  const tau = t - x / p.v;
  return tau >= 0 ? A * Math.sin(w * tau) : 0;
}

/** Velocity of that piece (∂s/∂t), m/s: across the cord or along it — not the wave speed. */
export function waveVelocityAt(p: WaveParams, x: number, t: number): number {
  const A = p.A / 100;
  const w = 2 * Math.PI * waveFrequency(p);
  if (p.mode === 1) return -A * w * Math.sin((p.n * Math.PI * x) / CORD_LENGTH) * Math.sin(w * t);
  const tau = t - x / p.v;
  return tau >= 0 ? A * w * Math.cos(w * tau) : 0;
}

/** Shape of the cord at time t: s(x) for x along the cord (m), `points` samples. */
export function waveProfile(p: WaveParams, t: number, points = 161) {
  return Array.from({ length: points }, (_, k) => {
    const x = (CORD_LENGTH * k) / (points - 1);
    return { x, y: waveAt(p, x, t) };
  });
}

/** Motion of the marked point: s(t) from 0 to tMax. */
export function wavePointSeries(p: WaveParams, tMax: number, points = 241) {
  return Array.from({ length: points }, (_, k) => {
    const t = (tMax * k) / (points - 1);
    return { x: t, y: waveAt(p, p.xp, t) };
  });
}

/** Positions of the nodes of a standing wave (m), ends included. */
export function waveNodes(p: WaveParams): number[] {
  if (p.mode !== 1) return [];
  return Array.from({ length: p.n + 1 }, (_, k) => (CORD_LENGTH * k) / p.n);
}

/** How far the wave front has gone at time t (m, up to the end of the cord). */
export function waveFront(p: WaveParams, t: number): number {
  return p.mode === 1 ? CORD_LENGTH : Math.min(CORD_LENGTH, Math.max(0, p.v * t));
}
