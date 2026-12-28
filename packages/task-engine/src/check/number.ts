import { correct, invalid, wrong, type CheckResult } from './types.ts';

/** Parses "3,5", "-2.25", "−4", "3/4", " 1 200 " into a number, or null. */
export function parseNumberInput(raw: string): number | null {
  const s = raw.trim().replace(/[\s ]/g, '').replace(/[−–]/g, '-').replace(',', '.');
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  const frac = s.match(/^(-?\d+)\/(\d+)$/);
  if (frac && Number(frac[2]) !== 0) return Number(frac[1]) / Number(frac[2]);
  return null;
}

export function checkNumber(
  raw: string,
  expected: { value: number; decimals?: number; tolerance: { abs?: number; rel?: number } },
): CheckResult {
  if (!raw.trim()) return invalid('empty');
  const v = parseNumberInput(raw);
  if (v === null) return invalid('unparseable');
  const halfUnit = expected.decimals !== undefined ? 0.5 * 10 ** -expected.decimals : 0;
  const tol = Math.max(
    expected.tolerance.abs ?? 0,
    (expected.tolerance.rel ?? 0) * Math.abs(expected.value),
    halfUnit,
    1e-9,
  );
  return Math.abs(v - expected.value) <= tol + 1e-12 ? correct : wrong();
}

/** Likely cause of a wrong number, only where the value itself gives it away. */
export type NumberSlip = 'sign' | 'power' | 'close';

/**
 * Names the slip behind a wrong number: a lost sign, a shifted decimal point or unit prefix
 * (the ratio is a power of ten), or a value within 2% (rounding or arithmetic at the end).
 */
export function numberSlip(
  raw: string,
  expected: { value: number; decimals?: number; tolerance: { abs?: number; rel?: number } },
): NumberSlip | null {
  const v = parseNumberInput(raw);
  if (v === null || v === 0 || expected.value === 0) return null;
  const ok = (x: number) => checkNumber(String(x), expected).status === 'correct';
  if (ok(v)) return null;
  if (ok(-v)) return 'sign';
  const ratio = v / expected.value;
  if (ratio <= 0) return null;
  const power = Math.round(Math.log10(ratio));
  // Compared by ratio: a tolerance of 0.05 must not make every small number "a power of ten".
  if (power !== 0 && Math.abs(power) <= 6 && Math.abs(ratio / 10 ** power - 1) < 0.005)
    return 'power';
  return Math.abs(ratio - 1) <= 0.02 ? 'close' : null;
}
