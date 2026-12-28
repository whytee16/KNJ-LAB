import 'server-only';
import type { Locale } from '@knj/i18n';
import { issueTask, PositionTakenError } from '@/features/practice/engine-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { activePass } from '@/server/entitlements';
import {
  nextTask,
  SET_SIZE,
  stateSchema,
  type Given,
  type PersonalState,
  type Reason,
} from './plan';

/** Answers, weak topics and mistakes of one student. The caller has checked who is asking. */
export async function personalState(studentId: string): Promise<PersonalState> {
  const { data, error } = await createAdminClient().rpc('personal_state', {
    p_student: studentId,
  });
  if (error) throw new Error(`personal state query failed: ${error.message}`);
  return stateSchema.parse(data);
}

export interface PersonalSet {
  id: string;
  finished: boolean;
}

/** The latest set of the student: the unfinished one, if there is one. */
export async function latestSet(studentId: string): Promise<PersonalSet | null> {
  const { data, error } = await createAdminClient()
    .from('attempts')
    .select('id, finished_at')
    .eq('student_id', studentId)
    .eq('kind', 'personal')
    .order('started_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(`personal set query failed: ${error.message}`);
  return data[0] ? { id: data[0].id, finished: data[0].finished_at !== null } : null;
}

/** Closes the set after its last answer; `force` when no task is left to give. */
export async function finishPersonal(attemptId: string, force = false): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc('finish_personal', {
    p_attempt: attemptId,
    p_size: SET_SIZE,
    p_force: force,
  });
  if (error) throw new Error(`personal set close failed: ${error.message}`);
  return data;
}

/**
 * The template of the level this student has not seen, or has seen the longest ago. Open mistakes
 * are left out: they come back on their own day.
 */
async function pickTemplate(
  studentId: string,
  topicId: string,
  level: 'easy' | 'medium' | 'sufficient' | 'hard',
  mistakes: Set<string>,
): Promise<string | null> {
  const admin = createAdminClient();
  const [{ data: templates, error }, { data: seen, error: seenError }] = await Promise.all([
    admin
      .from('task_templates')
      .select('id')
      .eq('topic_id', topicId)
      .eq('difficulty', level)
      .eq('status', 'published'),
    admin
      .from('task_instances')
      .select('template_id, created_at, task_templates!inner(topic_id, difficulty)')
      .eq('student_id', studentId)
      .eq('task_templates.topic_id', topicId)
      .eq('task_templates.difficulty', level)
      .order('created_at', { ascending: false })
      .limit(1000),
  ]);
  if (error ?? seenError)
    throw new Error(`template query failed: ${(error ?? seenError)!.message}`);
  const calm = templates!.filter((t) => !mistakes.has(t.id));
  const pool = calm.length ? calm : templates!;
  const order = new Map<string, number>();
  seen!.forEach((s, i) => {
    if (!order.has(s.template_id)) order.set(s.template_id, i);
  });
  const unseen = pool.filter((t) => !order.has(t.id));
  if (unseen.length) return unseen[Math.floor(Math.random() * unseen.length)]!.id;
  return [...pool].sort((a, b) => order.get(b.id)! - order.get(a.id)!)[0]?.id ?? null;
}

/** Chooses and issues the next task of the set. Null when there is nothing to give. */
export async function issuePersonalTask(opts: {
  studentId: string;
  attemptId: string;
  locale: Locale;
}): Promise<string | null> {
  const [state, pass, { data: rows, error }] = await Promise.all([
    personalState(opts.studentId),
    activePass(opts.studentId),
    createAdminClient()
      .from('task_instances')
      .select('template_id, reason, position, task_templates(topic_id)')
      .eq('attempt_id', opts.attemptId)
      .order('position'),
  ]);
  if (error) throw new Error(`personal set query failed: ${error.message}`);
  const given: Given[] = rows.map((r) => ({
    template: r.template_id,
    topic: r.task_templates?.topic_id ?? '',
    reason: r.reason as Reason | null,
  }));
  const pick = nextTask(state, given, pass !== null);
  if (!pick) return null;
  const template =
    pick.reason === 'mistake'
      ? pick.template
      : await pickTemplate(
          opts.studentId,
          pick.topic,
          pick.level,
          new Set(state.mistakes.map((m) => m.template)),
        );
  if (!template) return null;
  const position = (rows.at(-1)?.position ?? 0) + 1;
  try {
    return await issueTask({
      studentId: opts.studentId,
      attemptId: opts.attemptId,
      locale: opts.locale,
      position,
      templateIds: [template],
      reason: pick.reason,
    });
  } catch (e) {
    if (!(e instanceof PositionTakenError)) throw e;
    // Two renders at once (a redirect plus a refresh): both show the task that was issued first.
    const { data: taken, error: takenError } = await createAdminClient()
      .from('task_instances')
      .select('id')
      .eq('attempt_id', opts.attemptId)
      .eq('position', position)
      .single();
    if (takenError) throw new Error(`personal task query failed: ${takenError.message}`);
    return taken.id;
  }
}
