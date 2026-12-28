import 'server-only';
import type { Difficulty } from '@knj/task-engine';
import type { Locale } from '@knj/i18n';
import { pickLocale } from '@/features/content/queries';
import { createAdminClient } from '@/lib/supabase/admin';
import { createUserClient } from '@/lib/supabase/server';
import { hasSignals, isSuspicious, type Signals, type TestSignals } from './signals';

const row = (s: Signals) => ({
  leaves: s.leaves,
  away_s: s.awayS,
  pastes: s.pastes,
  return_pastes: s.returnPastes,
  copies: s.copies,
});

/** Signals never cost the student an answer: a failure here is only logged. */
async function save(
  rows: ({ student_id: string; attempt_id: string; instance_id: string | null } & ReturnType<
    typeof row
  >)[],
) {
  if (!rows.length) return;
  const { error } = await createAdminClient().from('answer_signals').insert(rows);
  if (error) console.error(`answer signals insert failed: ${error.message}`);
}

/** Signals of one task of the trainer or a lab, after its answer was recorded. */
export async function saveAnswerSignals(studentId: string, instanceId: string, signals: Signals) {
  if (!hasSignals(signals)) return;
  const { data: task } = await createAdminClient()
    .from('task_instances')
    .select('attempt_id')
    .eq('id', instanceId)
    .eq('student_id', studentId)
    .maybeSingle();
  if (!task) return;
  await save([
    {
      student_id: studentId,
      attempt_id: task.attempt_id,
      instance_id: instanceId,
      ...row(signals),
    },
  ]);
}

/** Signals of a finished test. Task ids come from the browser: only tasks of this attempt count. */
export async function saveTestSignals(studentId: string, attemptId: string, signals: TestSignals) {
  const items = Object.entries(signals.items).filter(([, s]) => hasSignals(s));
  if (!items.length && !hasSignals(signals.attempt)) return;
  const { data: tasks } = await createAdminClient()
    .from('task_instances')
    .select('id')
    .eq('attempt_id', attemptId)
    .eq('student_id', studentId);
  const own = new Set((tasks ?? []).map((x) => x.id));
  const base = { student_id: studentId, attempt_id: attemptId };
  await save([
    ...(hasSignals(signals.attempt)
      ? [{ ...base, instance_id: null, ...row(signals.attempt) }]
      : []),
    ...items
      .filter(([id]) => own.has(id))
      .map(([id, s]) => ({ ...base, instance_id: id, ...row(s) })),
  ]);
}

export interface SignalEntry extends Signals {
  id: string;
  at: string;
  title: string;
  /** Only for a single task, not for a test. */
  difficulty: Difficulty | null;
  correct: boolean | null;
  /** Only for a test: its result page shows which tasks. */
  attemptId: string | null;
}

const PERIOD_DAYS = 30;

/**
 * Suspicious answers and tests of the last 30 days, newest first; a test is one entry.
 * RLS lets only the student and their parent read them.
 */
export async function suspiciousAnswers(studentId: string, locale: Locale): Promise<SignalEntry[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from('answer_signals')
    .select(
      `id, attempt_id, leaves, away_s, pastes, return_pastes, copies, created_at,
       attempts(kind, tests(test_texts(locale, title))),
       task_instances(attempt_answers(status), task_templates(difficulty, topics(slug, topic_contents(locale, title))))`,
    )
    .eq('student_id', studentId)
    .gte('created_at', new Date(Date.now() - PERIOD_DAYS * 86_400_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw new Error(`answer signals query failed: ${error.message}`);

  const entries = new Map<string, SignalEntry>();
  for (const r of data ?? []) {
    const signals = {
      leaves: r.leaves,
      awayS: r.away_s,
      pastes: r.pastes,
      returnPastes: r.return_pastes,
      copies: r.copies,
    };
    const isTest = r.attempts?.kind === 'test';
    if (isTest) {
      const known = entries.get(r.attempt_id);
      if (known) {
        for (const k of ['leaves', 'awayS', 'pastes', 'returnPastes', 'copies'] as const)
          known[k] += signals[k];
        continue;
      }
    }
    const template = r.task_instances?.task_templates;
    entries.set(isTest ? r.attempt_id : r.id, {
      ...signals,
      id: r.id,
      at: r.created_at,
      title:
        (isTest
          ? pickLocale(r.attempts?.tests?.test_texts, locale)?.title
          : (pickLocale(template?.topics?.topic_contents, locale)?.title ??
            template?.topics?.slug)) ?? '—',
      difficulty: isTest ? null : (template?.difficulty ?? null),
      correct:
        isTest || !r.task_instances?.attempt_answers
          ? null
          : r.task_instances.attempt_answers.status === 'correct',
      attemptId: isTest ? r.attempt_id : null,
    });
  }
  return [...entries.values()].filter(isSuspicious);
}

/** Signals of one test for its result page: `''` is the whole test, other keys are tasks. */
export async function attemptSignals(attemptId: string): Promise<Record<string, Signals>> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from('answer_signals')
    .select('instance_id, leaves, away_s, pastes, return_pastes, copies')
    .eq('attempt_id', attemptId);
  if (error) throw new Error(`answer signals query failed: ${error.message}`);
  return Object.fromEntries(
    (data ?? []).map((r) => [
      r.instance_id ?? '',
      {
        leaves: r.leaves,
        awayS: r.away_s,
        pastes: r.pastes,
        returnPastes: r.return_pastes,
        copies: r.copies,
      },
    ]),
  );
}
