import { describe, expect, it } from 'vitest';
import { solveWord, wordLab, wordStateSchema, type WordState } from './index.ts';

const st = (raw: Record<string, unknown>): WordState => wordStateSchema.parse(raw);
const keys = (s: WordState) => solveWord(s).issues.map((i) => i.key);

describe('motion', () => {
  it('towards each other: 240 km, 60 and 80 km/h', () => {
    const v = solveWord(st({ motion: { s: 280, v1: 60, v2: 80 } })).values;
    expect(v.tMeet).toBeCloseTo(2, 9);
    expect(v.xMeet).toBeCloseTo(120, 9);
    expect(v.vRel).toBe(140);
  });
  it('the second leaves later', () => {
    // 60·t + 80·(t − 1) = 340 → t = 3
    const v = solveWord(st({ motion: { s: 340, v1: 60, v2: 80, delay: 1 } })).values;
    expect(v.tMeet).toBeCloseTo(3, 9);
  });
  it('a chase: the cyclist 12 km/h, the motorcyclist 36 km/h two hours later', () => {
    const v = solveWord(st({ motion: { mode: 'chase', s: 0, v1: 12, v2: 36, delay: 2 } })).values;
    expect(v.tCatch).toBeCloseTo(1, 9);
    expect(v.xCatch).toBeCloseTo(36, 9);
  });
  it('a slower chaser never catches up', () => {
    expect(keys(st({ motion: { mode: 'chase', s: 10, v1: 20, v2: 15 } }))).toContain(
      'word.neverCatch',
    );
  });
  it('a boat on a river, and the average speed is not the mean', () => {
    const v = solveWord(st({ motion: { mode: 'river', s: 36, v1: 15, u: 3 } })).values;
    expect(v.tDown).toBeCloseTo(2, 9);
    expect(v.tUp).toBeCloseTo(3, 9);
    expect(v.vAvg).toBeCloseTo(14.4, 9);
    const s = st({ motion: { mode: 'river', s: 36, v1: 15, u: 3 } });
    expect(wordLab.mistake!(s, 'vAvg', 15)).toBe('wordAvgMean');
    expect(wordLab.mistake!(s, 'tDown', 36 / 15)).toBe('wordCurrentForgotten');
  });
  it('a boat slower than the current', () => {
    expect(keys(st({ motion: { mode: 'river', s: 10, v1: 2, u: 3 } }))).toContain('word.upstream');
  });
  it('towards: subtracting the speeds is a mistake', () => {
    const s = st({ motion: { s: 280, v1: 60, v2: 80 } });
    expect(wordLab.mistake!(s, 'tMeet', 14)).toBe('wordSpeedsSubtracted');
  });
});

describe('work', () => {
  it('two pipes 3 h and 6 h fill together in 2 h', () => {
    const s = st({ scene: 'work', work: { a: 3, b: 6 } });
    expect(solveWord(s).values.tJoint).toBeCloseTo(2, 9);
    expect(wordLab.mistake!(s, 'tJoint', 9)).toBe('workTimesAdded');
    expect(wordLab.mistake!(s, 'tJoint', 4.5)).toBe('workTimesAdded');
  });
  it('a drain: 4 h filling, 12 h draining → 6 h', () => {
    const s = st({ scene: 'work', work: { a: 4, b: 12, drain: true } });
    expect(solveWord(s).values.tJoint).toBeCloseTo(6, 9);
    expect(wordLab.mistake!(s, 'tJoint', 3)).toBe('workDrainIgnored');
  });
  it('a drain faster than the pipe never fills', () => {
    expect(keys(st({ scene: 'work', work: { a: 6, b: 3, drain: true } }))).toContain(
      'word.neverFill',
    );
  });
  it('the first works alone first: 12 and 6 days, 3 days alone', () => {
    const v = solveWord(st({ scene: 'work', work: { a: 12, b: 6, head: 3 } })).values;
    expect(v.tRest).toBeCloseTo(3, 9);
    expect(v.tTotal).toBeCloseTo(6, 9);
  });
  it('rates: 12 and 8 parts per hour, 100 parts', () => {
    const v = solveWord(
      st({ scene: 'work', work: { mode: 'rates', a: 12, b: 8, job: 100 } }),
    ).values;
    expect(v.tJoint).toBeCloseTo(5, 9);
  });
});

describe('mixture', () => {
  it('4 kg of 30 % and 1 kg of water give 24 %', () => {
    const s = st({ scene: 'mixture', mixture: { m1: 4, p1: 30, m2: 1, p2: 0, target: 10 } });
    const v = solveWord(s).values;
    expect(v.q).toBeCloseTo(24, 9);
    expect(v.addWater).toBeCloseTo(7, 9);
    expect(wordLab.mistake!(s, 'q', 15)).toBe('mixAverage');
  });
  it('evaporation: 400 g of 10 % to 20 % → 200 g of water', () => {
    const s = st({ scene: 'mixture', mixture: { m1: 400, p1: 10, m2: 0, target: 20 } });
    expect(solveWord(s).values.evapNeed).toBeCloseTo(200, 9);
  });
  it('adding the pure substance: 10 kg of 20 % tin to 50 % → 6 kg', () => {
    const s = st({ scene: 'mixture', mixture: { m1: 10, p1: 20, m2: 0, target: 50 } });
    expect(solveWord(s).values.addPure).toBeCloseTo(6, 9);
  });
  it('cannot evaporate more water than there is', () => {
    expect(keys(st({ scene: 'mixture', mixture: { m1: 10, p1: 50, m2: 0, evap: 6 } }))).toContain(
      'word.evapTooMuch',
    );
  });
});

describe('percent', () => {
  it('+20 % then −20 % is −4 %, not 0', () => {
    const s = st({ scene: 'percent', percent: { c: 1000, p1: 20, p2: -20 } });
    expect(solveWord(s).values.total).toBeCloseTo(-4, 9);
    expect(solveWord(s).values.c2).toBeCloseTo(960, 9);
    expect(wordLab.mistake!(s, 'total', 0)).toBe('percentAdded');
  });
  it('compound and simple interest', () => {
    const c = st({ scene: 'percent', percent: { mode: 'deposit', c: 10000, p1: 10, years: 2 } });
    expect(solveWord(c).values.final).toBeCloseTo(12100, 6);
    expect(wordLab.mistake!(c, 'final', 12000)).toBe('percentSimple');
    const s = st({
      scene: 'percent',
      percent: { mode: 'deposit', c: 10000, p1: 10, years: 2, compound: false },
    });
    expect(solveWord(s).values.final).toBeCloseTo(12000, 6);
  });
  it('the price before a 20 % discount', () => {
    const s = st({ scene: 'percent', percent: { mode: 'reverse', c: 800, p1: -20 } });
    expect(solveWord(s).values.base).toBeCloseTo(1000, 9);
    expect(wordLab.mistake!(s, 'base', 960)).toBe('percentOfNew');
  });
});

describe('fromPreset', () => {
  it('reads the scene and mode from options and drops junk', () => {
    const s = wordLab.fromPreset({
      values: { s: 36, v1: 15, u: 3, junk: 1 },
      options: { scene: 'motion', mode: 'river' },
    });
    expect(s.motion.mode).toBe('river');
    expect(s.motion.s).toBe(36);
  });
});
