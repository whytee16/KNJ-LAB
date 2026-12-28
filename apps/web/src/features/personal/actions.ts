'use server';

import { isLocale, type Locale } from '@knj/i18n';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUser } from '@/server/authz';
import { latestSet } from './server';

async function studentOf(form: FormData): Promise<{ id: string; locale: Locale }> {
  const v = form.get('locale');
  const locale = typeof v === 'string' && isLocale(v) ? v : 'ru';
  const user = await getCurrentUser();
  if (!user) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/app/practice`)}`);
  if (user.role !== 'student') redirect(`/${locale}`);
  return { id: user.id, locale };
}

/** Starts a set, or opens the unfinished one. */
export async function startPersonal(form: FormData): Promise<void> {
  const { id, locale } = await studentOf(form);
  const latest = await latestSet(id);
  if (!latest || latest.finished) {
    const { error } = await createAdminClient()
      .from('attempts')
      .insert({ student_id: id, kind: 'personal' });
    // 23505: another tab has just started the set.
    if (error && error.code !== '23505')
      throw new Error(`personal set create failed: ${error.message}`);
  }
  redirect(`/${locale}/app/practice`);
}

/**
 * "We have not covered this yet": the unanswered diagnostic task is withdrawn and the topic is
 * not offered as new for 30 days. Only for tasks given to check a new topic, so a hard task of
 * a weak topic cannot be skipped this way.
 */
export async function skipTopic(form: FormData): Promise<void> {
  const { id, locale } = await studentOf(form);
  const instanceId = z.uuid().safeParse(form.get('instanceId'));
  if (instanceId.success) {
    const admin = createAdminClient();
    const { data: task } = await admin
      .from('task_instances')
      .select('id, student_id, reason, attempt_answers(id), task_templates(topic_id)')
      .eq('id', instanceId.data)
      .maybeSingle();
    if (
      task?.student_id === id &&
      task.reason === 'new' &&
      !task.attempt_answers &&
      task.task_templates
    ) {
      const { error } = await admin.from('personal_skips').upsert({
        student_id: id,
        topic_id: task.task_templates.topic_id,
        created_at: new Date().toISOString(),
      });
      if (error) throw new Error(`skip failed: ${error.message}`);
      await admin.from('task_instances').delete().eq('id', task.id);
    }
  }
  redirect(`/${locale}/app/practice`);
}
