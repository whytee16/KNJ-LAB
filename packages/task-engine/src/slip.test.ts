import { describe, expect, it } from 'vitest';
import { numberSlip } from './check/number.ts';

const at = (value: number, decimals?: number) => ({ value, decimals, tolerance: {} });

describe('numberSlip', () => {
  it('names a lost sign', () => {
    expect(numberSlip('5', at(-5))).toBe('sign');
    expect(numberSlip('-2,5', at(2.5))).toBe('sign');
  });
  it('names a power of ten', () => {
    expect(numberSlip('500', at(0.5))).toBe('power');
    expect(numberSlip('0,036', at(36))).toBe('power');
    expect(numberSlip('0', at(0.02, 1))).toBeNull();
  });
  it('names a near miss', () => {
    expect(numberSlip('9,9', at(9.8))).toBe('close');
    expect(numberSlip('3,1', at(3.14, 2))).toBe('close');
  });
  it('says nothing when the number does not explain itself', () => {
    expect(numberSlip('7', at(12))).toBeNull();
    expect(numberSlip('20', at(-2))).toBeNull();
    expect(numberSlip('5', at(0))).toBeNull();
    expect(numberSlip('x', at(5))).toBeNull();
    expect(numberSlip('5', at(5))).toBeNull();
  });
});
