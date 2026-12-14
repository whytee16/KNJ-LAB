import type { Issue } from './issues.ts';
import type { KitLab } from './kit-lab.ts';
import { dimensionOf, isKitUnit } from './units.ts';

/**
 * Task mode: which readouts must not be shown before the answer is accepted (ADR-0017).
 * A readout is hidden when it is the asked quantity, has the same dimension (all times, all
 * lengths, all speeds…: they are often equal or trivially related, e.g. the rise and the greatest
 * height at h = 0) or simply has the same value as the answer (up to the sign).
 */
export function concealer(
  lab: Pick<KitLab<unknown>, 'asks'>,
  values: Record<string, number>,
  ask: string | null,
): (name: string) => boolean {
  if (ask === null) return () => false;
  const unit = lab.asks[ask]?.unit;
  const dim = unit && !['1', '%'].includes(unit) ? dimension(unit) : null;
  const answer = values[ask];
  return (name) => {
    if (name === ask) return true;
    const u = lab.asks[name]?.unit;
    if (dim !== null && u && dimension(u) === dim) return true;
    const v = values[name];
    return answer !== undefined && v !== undefined && sameMagnitude(v, answer);
  };
}

/** Numbers in issue texts that equal the answer are replaced by «?» in task mode. */
export function concealIssue(issue: Issue, answer: number | undefined): Issue {
  if (answer === undefined || !issue.vars) return issue;
  const vars: Issue['vars'] = {};
  let changed = false;
  for (const [k, v] of Object.entries(issue.vars)) {
    // Issue numbers are rounded for display (3 decimals): compare loosely.
    if (typeof v === 'number' && sameMagnitude(v, answer, 1e-3)) {
      vars[k] = '?';
      changed = true;
    } else vars[k] = v;
  }
  return changed ? { ...issue, vars } : issue;
}

function sameMagnitude(a: number, b: number, rel = 1e-6): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(Math.abs(a) - Math.abs(b)) <= rel * Math.max(1, Math.abs(b));
}

function dimension(unit: string): string {
  return isKitUnit(unit) ? dimensionOf(unit) : unit;
}
