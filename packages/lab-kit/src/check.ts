import { looksLikeUnitSlip } from './units.ts';

export interface Tolerance {
  abs?: number;
  rel?: number;
}

/** Spec default: 1 % unless the task sets its own tolerance (open question 7). */
export const DEFAULT_TOLERANCE: Required<Pick<Tolerance, 'rel'>> = { rel: 0.01 };

export type CheckStatus = 'correct' | 'wrong' | 'units' | 'mistake' | 'invalid';

export interface CheckResult {
  status: CheckStatus;
  /** i18n key suffix of a recognised typical mistake. */
  mistake?: string;
}

export function withinTolerance(answer: number, expected: number, tol: Tolerance = {}): boolean {
  const rel = tol.rel ?? (tol.abs === undefined ? DEFAULT_TOLERANCE.rel : 0);
  const abs = tol.abs ?? 0;
  const diff = Math.abs(answer - expected);
  return diff <= abs + 1e-12 || diff <= rel * Math.abs(expected) + 1e-12;
}

/**
 * Compares a student's answer with the model's value. Never returns the expected value: the
 * caller (the server) shows only the status.
 */
export function checkAnswer(opts: {
  answer: number;
  expected: number;
  tolerance?: Tolerance;
  mistake?: string | null;
}): CheckResult {
  const { answer, expected } = opts;
  if (!Number.isFinite(answer) || !Number.isFinite(expected)) return { status: 'invalid' };
  if (withinTolerance(answer, expected, opts.tolerance)) return { status: 'correct' };
  if (opts.mistake) return { status: 'mistake', mistake: opts.mistake };
  if (looksLikeUnitSlip(answer, expected)) return { status: 'units' };
  return { status: 'wrong' };
}

/** Parses a typed number: comma or dot, spaces, «1,2·10^3» / «1.2e3». */
export function parseAnswer(text: string): number {
  const t = text
    .trim()
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/[−–]/g, '-')
    .replace(/(?:·|\*|×)10\^?\(?(-?\d+)\)?$/, 'e$1');
  if (!/^-?(\d+\.?\d*|\.\d+)(e-?\d+)?$/i.test(t)) return NaN;
  return Number(t);
}
