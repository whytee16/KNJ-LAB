import { checkAnswer, type CheckResult, type Tolerance } from './check.ts';
import { isBlocked } from './issues.ts';
import type { KitLab } from './kit-lab.ts';
import { convertUnit, isKitUnit } from './units.ts';

/** What a task passes to its lab (prompt.lab without the code). */
export interface LabTaskLink {
  values: Record<string, number>;
  options: Record<string, string | number | boolean>;
  ask: string;
  unit?: string;
  tolerance?: Tolerance;
}

export type LabExpected =
  | { ok: true; value: number; unit: string }
  | { ok: false; reason: 'unknownAsk' | 'blocked' | 'noValue' | 'unit' };

/**
 * The model's value of the asked quantity for the task's numbers, in the task's unit. Server and
 * check-drafts only: the value is never sent to the client.
 */
export function labExpected<S>(lab: KitLab<S>, link: LabTaskLink): LabExpected {
  const spec = lab.asks[link.ask];
  if (!spec) return { ok: false, reason: 'unknownAsk' };
  const solution = lab.solve(lab.fromPreset({ values: link.values, options: link.options }));
  if (isBlocked(solution.issues)) return { ok: false, reason: 'blocked' };
  const raw = solution.values[link.ask];
  if (raw === undefined || !Number.isFinite(raw)) return { ok: false, reason: 'noValue' };
  if (!link.unit) return { ok: true, value: raw, unit: spec.unit };
  if (!isKitUnit(link.unit)) return { ok: false, reason: 'unit' };
  const value = convertUnit(raw, spec.unit, link.unit);
  return value === null ? { ok: false, reason: 'unit' } : { ok: true, value, unit: link.unit };
}

export type LabTaskCheck = CheckResult | { status: 'blocked' };

/** Checks a student's answer to the task against the lab model (ADR-0017). */
export function checkLabTask<S>(lab: KitLab<S>, link: LabTaskLink, answer: number): LabTaskCheck {
  const expected = labExpected(lab, link);
  if (!expected.ok)
    return expected.reason === 'blocked' ? { status: 'blocked' } : { status: 'invalid' };
  const state = lab.fromPreset({ values: link.values, options: link.options });
  // Mistakes are recognised in the model's own unit.
  const own =
    link.unit && isKitUnit(link.unit)
      ? convertUnit(answer, link.unit, lab.asks[link.ask]!.unit)
      : answer;
  const mistake = own === null ? null : (lab.mistake?.(state, link.ask, own) ?? null);
  return checkAnswer({ answer, expected: expected.value, tolerance: link.tolerance, mistake });
}
