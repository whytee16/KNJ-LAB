'use server';

import { autocheckTopic, AUTOCHECK_RUNS, type AutocheckFlag } from '@knj/task-engine';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createUserClient } from '@/lib/supabase/server';
import type { Json } from '@/lib/supabase/database.types';
import { errorState, type FormState } from '@/features/forms/form-state';
import { actingReviewer, actingStaff } from './guard';
import { publishTopicBundle, type BundleState } from './review-actions';

/** Flags kept per check: enough to read, bounded so one broken template cannot flood the table. */
const MAX_FLAGS = 300;

/**
 * Runs the automatic checks of a topic (ADR-0018) on the current versions of its RU text and of
 * every template, and stores the result. Any staff member may run it; approving is for reviewers.
 */
export async function runTopicAutocheck(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await actingStaff())) return errorState('auth.errors.forbidden');
  const topicId = String(form.get('topicId') ?? '');
  if (!z.uuid().safeParse(topicId).success) return errorState('auth.errors.generic');
  const supabase = await createUserClient();

  // Versions first: if anything changes while the checks run, the database refuses the result.
  const { data: state, error: stateError } = await supabase.rpc('topic_autocheck_state', {
    p_topic: topicId,
    p_locale: 'ru',
  });
  if (stateError || !state?.[0]) return errorState('auth.errors.generic');
  const [{ data: draft }, { data: templates }] = await Promise.all([
    supabase
      .from('topic_drafts')
      .select('theory')
      .eq('topic_id', topicId)
      .eq('locale', 'ru')
      .maybeSingle(),
    supabase
      .from('task_templates')
      .select('id, spec, task_template_texts(locale, texts)')
      .eq('topic_id', topicId)
      .order('created_at'),
  ]);

  const report = autocheckTopic(
    draft ? { theory: draft.theory, locale: 'ru' } : null,
    (templates ?? []).map((t) => ({
      id: t.id,
      spec: t.spec,
      texts: Object.fromEntries(t.task_template_texts.map((x) => [x.locale, x.texts])),
    })),
  );
  const flags: AutocheckFlag[] = [
    ...report.flags.filter((f) => f.level === 'error'),
    ...report.flags.filter((f) => f.level !== 'error'),
  ].slice(0, MAX_FLAGS);

  const { error } = await supabase.rpc('record_topic_autocheck', {
    p_topic: topicId,
    p_locale: 'ru',
    p_topic_version: state[0].topic_version,
    p_template_versions: state[0].template_versions,
    p_flags: flags as unknown as Json,
    p_runs: AUTOCHECK_RUNS,
  });
  if (error)
    return errorState(error.code === '40001' ? 'studio.autocheck.changed' : 'auth.errors.generic');
  revalidatePath('/[locale]/studio/topics/[id]', 'page');
  return {
    status: 'success',
    messageKey: report.ok ? 'studio.autocheck.clean' : 'studio.autocheck.found',
  };
}

/**
 * One button: approves the topic text and all its templates by the latest automatic check, then
 * publishes them. The database refuses a check with errors, a stale check, or unread flags.
 */
export async function approveAndPublishTopic(
  prev: BundleState,
  form: FormData,
): Promise<BundleState> {
  if (!(await actingReviewer())) return errorState('auth.errors.forbidden');
  const topicId = String(form.get('topicId') ?? '');
  const autocheckId = String(form.get('autocheckId') ?? '');
  if (!z.uuid().safeParse(topicId).success || !z.uuid().safeParse(autocheckId).success)
    return errorState('auth.errors.generic');
  const supabase = await createUserClient();
  const { error } = await supabase.rpc('approve_topic_bundle', {
    p_topic: topicId,
    p_locale: 'ru',
    p_autocheck: autocheckId,
    p_flags_read: form.get('flagsRead') === 'on',
  });
  if (error) return errorState(approveErrorKey(error));
  const published = await publishTopicBundle(prev, form);
  if (published.status !== 'success') return published;
  return { ...published, messageKey: 'studio.autocheck.approved' };
}

function approveErrorKey(e: { code?: string; message?: string }): string {
  if (e.code === '42501') return 'auth.errors.forbidden';
  const m = e.message ?? '';
  if (m.includes('found errors')) return 'studio.autocheck.hasErrors';
  if (m.includes('must be read')) return 'studio.autocheck.readFirst';
  if (m.includes('changed after')) return 'studio.autocheck.stale';
  if (m.includes('run the automatic check')) return 'studio.autocheck.runFirst';
  return 'auth.errors.generic';
}
