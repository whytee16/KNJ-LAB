'use server';

import { isLocale, type Locale } from '@knj/i18n';
import type { Answer } from '@knj/task-engine';
import { z } from 'zod';
import type { Feedback } from '@/features/practice/engine-server';
import type { RenderedPrompt } from '@/features/practice/types';
import { isStaffPreview, previewCheck, previewPrompt } from './server';

const answerSchema = z.union([
  z.string().max(2000),
  z.array(z.string().max(20)).max(20),
  z.record(z.string().max(20), z.string().max(20)),
]);
const idSchema = z.string().uuid();
const seedSchema = z.number().int().min(1).max(2147483646);

const loc = (v: string): Locale => (isLocale(v) ? v : 'ru');

/** Another variant of a template (staff preview only). */
export async function previewVariant(
  templateId: string,
  seed: number,
  locale: string,
): Promise<RenderedPrompt | null> {
  if (!(await isStaffPreview())) return null;
  if (!idSchema.safeParse(templateId).success || !seedSchema.safeParse(seed).success) return null;
  return previewPrompt(templateId, seed, loc(locale));
}

export type PreviewResult =
  | { kind: 'feedback'; feedback: Feedback }
  | { kind: 'invalid'; reason: string }
  | { kind: 'error' };

/** Checks an answer in the staff preview. Nothing is stored. */
export async function checkPreviewAnswer(
  templateId: string,
  seed: number,
  locale: string,
  answer: unknown,
): Promise<PreviewResult> {
  if (!(await isStaffPreview())) return { kind: 'error' };
  const a = answerSchema.safeParse(answer);
  if (!idSchema.safeParse(templateId).success || !seedSchema.safeParse(seed).success || !a.success)
    return { kind: 'error' };
  const r = await previewCheck(templateId, seed, loc(locale), a.data as Answer);
  if (!r) return { kind: 'error' };
  if ('invalid' in r) return { kind: 'invalid', reason: r.invalid };
  return { kind: 'feedback', feedback: r };
}
