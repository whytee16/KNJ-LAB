import { describe, expect, it } from 'vitest';
import {
  probability,
  probConvergence,
  probCounts,
  probExpectation,
  probOutcomes,
  probRun,
  probStateSchema,
  type ProbState,
} from './index.ts';

const state = (p: Partial<ProbState> = {}): ProbState => ({ ...probStateSchema.parse({}), ...p });

describe('classical probabilities', () => {
  it('add up to one for every experiment', () => {
    for (const experiment of ['coin', 'die', 'twoDice', 'urn'] as const) {
      const total = probOutcomes(state({ experiment })).reduce((a, o) => a + o.p, 0);
      expect(total).toBeCloseTo(1, 12);
    }
  });

  it('counts the pairs of two dice: 7 is the most likely sum', () => {
    const o = probOutcomes(state({ experiment: 'twoDice' }));
    expect(o.map((x) => x.m)).toEqual([1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1]);
    expect(o[5]!.key).toBe('7');
    expect(o[5]!.p).toBeCloseTo(1 / 6, 12);
    expect(probExpectation(state({ experiment: 'twoDice' }))).toBeCloseTo(7, 12);
    expect(probExpectation(state({ experiment: 'die' }))).toBeCloseTo(3.5, 12);
    expect(probExpectation(state({ experiment: 'coin' }))).toBeNaN();
  });

  it('takes the drum contents: P(red) = red / all balls', () => {
    const s = state({ experiment: 'urn', red: 3, blue: 2, green: 1, focus: 0 });
    const r = probability.solve(s);
    expect(r.values.p).toBeCloseTo(0.5, 12);
    expect(r.values.expected).toBeCloseTo(500, 9);
    expect(
      probability.solve(state({ experiment: 'urn', red: 0, blue: 0, green: 0 })).issues[0]!.key,
    ).toBe('urnEmpty');
  });
});

describe('simulation', () => {
  it('repeats a run exactly for the same seed and changes with the seed', () => {
    const s = state({ experiment: 'die', trials: 500 });
    expect(probRun(s).results).toEqual(probRun(s).results);
    expect(probRun({ ...s, seed: 2 }).results).not.toEqual(probRun(s).results);
  });

  it('settles near the probability with many trials (law of large numbers)', () => {
    for (const experiment of ['coin', 'die', 'twoDice', 'urn'] as const)
      for (const seed of [1, 2, 3, 4, 5]) {
        const s = state({ experiment, trials: 10000, seed, focus: 0 });
        const run = probRun(s);
        const counts = probCounts(s, run);
        expect(counts.reduce((a, b) => a + b, 0)).toBe(10000);
        probOutcomes(s).forEach((o, i) => {
          // 4 standard deviations of the frequency: practically never exceeded.
          const sd = Math.sqrt((o.p * (1 - o.p)) / 10000);
          expect(Math.abs(counts[i]! / 10000 - o.p)).toBeLessThan(4 * sd + 1e-12);
        });
      }
  });

  it('draws the two-dice sums from the faces and follows the frequency', () => {
    const s = state({ experiment: 'twoDice', trials: 300, focus: 5 });
    const run = probRun(s);
    run.faces.forEach(([a, b], k) => expect(run.results[k]).toBe(a + b - 2));
    const conv = probConvergence(s, run, 300);
    const last = conv[conv.length - 1]!;
    expect(last.x).toBe(300);
    expect(last.y).toBeCloseTo(probCounts(s, run)[5]! / 300, 12);
    expect(probConvergence(s, run, 50).at(-1)!.x).toBe(50);
  });
});
