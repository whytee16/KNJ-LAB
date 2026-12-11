'use server';

import { checkLabTask, parseAnswer } from '@knj/lab-kit';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUser } from '@/server/authz';
import { hit } from '@/server/rate-limit';
import { labAccess } from '../access';
import { getLab } from '../queries';
import { kitLab } from './registry';
import { loadLabTask } from './task';

const checkSchema = z.object({
  code: z.string().max(60),
  instanceId: z.uuid(),
  answer: z.string().max(40),
});

export type LabCheckResponse =
  | {
      status: 'correct' | 'wrong' | 'units' | 'mistake' | 'invalid' | 'blocked';
      mistake?: string;
      /** The model's steps and the asked value may be shown now (correct, or answered in the trainer). */
      reveal: boolean;
    }
  | { status: 'limit' | 'denied' };

/**
 * «Мой ответ» in a lab opened from a task (ADR-0017). The server rebuilds the scene from the
 * stored task instance, solves the model and compares; it answers with the outcome only, never
 * with the expected value. Every check is recorded in lab_checks (no grades).
 */
export async function checkLabAnswer(input: unknown): Promise<LabCheckResponse> {
  const parsed = checkSchema.safeParse(input);
  if (!parsed.success) return { status: 'denied' };
  const lab = kitLab(parsed.data.code);
  const user = await getCurrentUser();
  if (!lab || !user || user.role !== 'student') return { status: 'denied' };
  const row = await getLab(parsed.data.code, 'ru');
  if (!row || row.status !== 'published') return { status: 'denied' };
  if (!(await labAccess(row, user)).student) return { status: 'denied' };
  if (!(await hit('labCheck', `student:${user.id}`))) return { status: 'limit' };
  const task = await loadLabTask(parsed.data.instanceId, user.id, parsed.data.code);
  if (!task) return { status: 'denied' };

  const answer = parseAnswer(parsed.data.answer);
  const result = Number.isFinite(answer)
    ? checkLabTask(lab, task.link, answer)
    : ({ status: 'invalid' } as const);
  const mistake = 'mistake' in result ? result.mistake : undefined;
  await createAdminClient()
    .from('lab_checks')
    .insert({
      student_id: user.id,
      lab_id: row.id,
      instance_id: task.instanceId,
      ask: task.link.ask,
      status: result.status,
      mistake: mistake ?? null,
    });
  return {
    status: result.status,
    ...(mistake ? { mistake } : {}),
    reveal: result.status === 'correct' || task.answered,
  };
}
