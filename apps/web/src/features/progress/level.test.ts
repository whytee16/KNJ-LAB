import { describe, expect, it } from 'vitest';
import { levelOf, levelStart } from './level';

describe('levels', () => {
  it('starts at level 1 and grows by 100 XP per level', () => {
    expect([1, 2, 3, 4, 5].map(levelStart)).toEqual([0, 100, 300, 600, 1000]);
    expect(levelOf(0)).toEqual({ level: 1, into: 0, size: 100 });
    expect(levelOf(99)).toEqual({ level: 1, into: 99, size: 100 });
    expect(levelOf(100)).toEqual({ level: 2, into: 0, size: 200 });
    expect(levelOf(1890)).toEqual({ level: 6, into: 390, size: 600 });
  });
  it('is exact at every threshold and never negative', () => {
    for (let n = 1; n <= 300; n++) {
      expect(levelOf(levelStart(n)).level).toBe(n);
      if (n > 1) expect(levelOf(levelStart(n) - 1).level).toBe(n - 1);
    }
    expect(levelOf(-5)).toEqual({ level: 1, into: 0, size: 100 });
  });
});
