import type { z } from 'zod';
import type { Issue } from './issues.ts';
import type { KitUnit } from './units.ts';

/** Numbers and literal options a task passes to its lab (prompt.lab, ADR-0017). */
export interface Preset {
  values: Record<string, number>;
  options: Record<string, string | number | boolean>;
}

/** A quantity the lab can be asked about (the task's `ask`). */
export interface AskSpec {
  unit: KitUnit;
  /** Symbol in formulas and readouts (not translated). */
  symbol: string;
  /** Digits after the decimal point in readouts. */
  digits: number;
}

/** One line of «Как считала модель»: a TeX formula with the numbers substituted. */
export type ExplainStep = string;

export interface KitSolution {
  /** Checkable quantities (keys of `asks`) and any extra readouts. */
  values: Record<string, number>;
  issues: Issue[];
  explain: ExplainStep[];
}

/**
 * A lab model per the lab specification (ADR-0017): its state is a scene document (elements,
 * their parameters and links), validated by `stateSchema`. `solve` is deterministic and has no
 * graphics; scenes draw what it returns.
 */
export interface KitLab<S> {
  /** `labs.code`. */
  code: string;
  /** Number in the specification: «Ф-01», «М-16». */
  specId: string;
  stateSchema: z.ZodType<S>;
  /** Maximum numbers of elements by kind (convenience limits, not physics). */
  limits: Record<string, number>;
  defaultState(): S;
  /** Scene built from a task's numbers. */
  fromPreset(preset: Preset): S;
  solve(state: S): KitSolution;
  asks: Record<string, AskSpec>;
  /** A typical mistake that gives this answer (i18n key suffix), if recognised. */
  mistake?(state: S, ask: string, answer: number): string | null;
  /** Model assumptions (i18n keys), shown to the student. */
  assumptions: string[];
}

/** Untrusted input (URL, saved session, task) → a valid state, or the default one. */
export function parseState<S>(lab: KitLab<S>, input: unknown): S {
  const parsed = lab.stateSchema.safeParse(input);
  return parsed.success ? parsed.data : lab.defaultState();
}

/** Counts elements over the limits; the lab shows `tooMany` instead of failing. */
export function overLimits(
  counts: Record<string, number>,
  limits: Record<string, number>,
): Issue[] {
  const out: Issue[] = [];
  for (const [kind, n] of Object.entries(counts)) {
    const max = limits[kind];
    if (max !== undefined && n > max)
      out.push({ kind: 'impossible', key: 'tooMany', vars: { what: kind, n, max } });
  }
  return out;
}
