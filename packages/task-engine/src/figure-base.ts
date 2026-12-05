import { z } from 'zod';

/** Shared pieces of task figures (ADR-0012): number/label schemas, primitives and the error. */
export const num = z.union([z.number(), z.string().min(1).max(200)]);
export const label = z.string().max(40);
export const labels = <K extends string>(keys: readonly K[]) =>
  z
    .object(
      Object.fromEntries(keys.map((k) => [k, label.optional()])) as Record<
        K,
        z.ZodOptional<typeof label>
      >,
    )
    .default({} as never);

export type Pt = [number, number];
export type Tone = 'ink' | 'muted' | 'accent' | 'info' | 'success' | 'liquid';
/** Drawing primitives in figure units, y up. */
export type Prim =
  | { t: 'line'; a: Pt; b: Pt; dash?: boolean; tone?: Tone; width?: number }
  | { t: 'poly'; pts: Pt[]; closed?: boolean; fill?: Tone; tone?: Tone; dash?: boolean }
  | { t: 'circle'; c: Pt; r: number; fill?: Tone; tone?: Tone }
  | { t: 'arc'; c: Pt; r: number; a0: number; a1: number; tone?: Tone }
  | { t: 'mark'; at: Pt; u: Pt; v: Pt; size: number }
  | { t: 'arrow'; a: Pt; b: Pt; tone?: Tone }
  | { t: 'text'; at: Pt; s: string; anchor?: 'start' | 'middle' | 'end'; tone?: Tone }
  | { t: 'dot'; at: Pt; tone?: Tone };

export class FigureError extends Error {}
