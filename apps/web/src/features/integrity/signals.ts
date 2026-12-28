import { z } from 'zod';

/** What the page noticed while the student was solving. Counts only, never any text. */
export interface Signals {
  leaves: number;
  awayS: number;
  pastes: number;
  /** Of the pastes, those made right after coming back to the page: the strongest sign. */
  returnPastes: number;
  copies: number;
}

export const NO_SIGNALS: Signals = { leaves: 0, awayS: 0, pastes: 0, returnPastes: 0, copies: 0 };

/** A shorter absence is a notification or a slip of the finger, not a search for an answer. */
export const MIN_AWAY_MS = 3000;
/** Copying a single number out of the statement is normal; copying the statement is a sign. */
export const MIN_COPY_CHARS = 20;
/** A paste this soon after coming back was most likely found while away. */
export const RETURN_PASTE_MS = 60_000;
/** Leaving the page this many times during one task (or one test) is a sign by itself. */
export const MANY_LEAVES = 3;

const count = (max: number) =>
  z
    .number()
    .catch(0)
    .transform((n) => Math.min(max, Math.max(0, Math.round(n))));

export const signalsSchema = z
  .object({
    leaves: count(999),
    awayS: count(86_400),
    pastes: count(999),
    returnPastes: count(999),
    copies: count(999),
  })
  .transform((s) => ({ ...s, returnPastes: Math.min(s.returnPastes, s.pastes) }))
  .catch(NO_SIGNALS);

/** Signals of a whole test: absences belong to the attempt, pastes and copies to its tasks. */
export const testSignalsSchema = z
  .object({ attempt: signalsSchema, items: z.record(z.uuid(), signalsSchema).catch({}) })
  .catch({ attempt: NO_SIGNALS, items: {} });
export type TestSignals = z.infer<typeof testSignalsSchema>;

export const hasSignals = (s: Signals): boolean => s.leaves + s.pastes + s.copies > 0;

/**
 * Worth the parent's attention: a pasted answer, a copied statement followed by leaving the page,
 * or leaving several times. One absence alone (a call, a locked phone) is not.
 */
export const isSuspicious = (s: Signals): boolean =>
  s.pastes > 0 || (s.copies > 0 && s.leaves > 0) || s.leaves >= MANY_LEAVES;

export function parseJson(value: unknown): unknown {
  try {
    return JSON.parse(String(value));
  } catch {
    return undefined;
  }
}
