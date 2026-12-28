import type { TaskPrompt } from '@knj/task-engine';
import type { Locale } from '@knj/i18n';
import { Alert, Badge, Button, Card, Progress } from '@knj/ui';
import { Check, X } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { pickLocale } from '@/features/content/queries';
import { renderPrompt } from '@/features/practice/render';
import { TaskView } from '@/features/practice/task-view';
import { Link } from '@/i18n/navigation';
import { createUserClient } from '@/lib/supabase/server';
import { skipTopic, startPersonal } from './actions';
import { SET_SIZE, type Reason } from './plan';
import { finishPersonal, issuePersonalTask, type PersonalSet } from './server';

const taskColumns =
  'id, prompt, position, reason, template_id, attempt_answers(status), task_templates(topics(slug, topic_contents(locale, title)))' as const;

/** Tasks of the set, or only the one just issued (repeating the same query in one render would
 * return the memoized answer without the new task). */
async function setTasks(attemptId: string, onlyId?: string) {
  const supabase = await createUserClient();
  const query = supabase.from('task_instances').select(taskColumns).eq('attempt_id', attemptId);
  const { data, error } = await (onlyId ? query.eq('id', onlyId) : query).order('position');
  if (error) throw new Error(`personal set query failed: ${error.message}`);
  return data;
}

export async function StartForm({ locale, label }: { locale: Locale; label: string }) {
  return (
    <form action={startPersonal}>
      <input type="hidden" name="locale" value={locale} />
      <Button type="submit">{label}</Button>
    </form>
  );
}

/** The set: the current task with the reason it was given, or the summary of a finished set. */
export async function PersonalPanel({
  studentId,
  set,
  openMistakes,
  locale,
}: {
  studentId: string;
  set: PersonalSet;
  /** Templates that still are open mistakes. */
  openMistakes: Set<string>;
  locale: Locale;
}) {
  const t = await getTranslations('personal');
  let tasks = await setTasks(set.id);
  let finished = set.finished;

  let current = tasks.at(-1);
  if (!finished && (!current || current.attempt_answers)) {
    const id = await issuePersonalTask({ studentId, attemptId: set.id, locale });
    if (id) {
      tasks = [...tasks, ...(await setTasks(set.id, id))];
      current = tasks.at(-1);
    } else {
      finished = await finishPersonal(set.id, true);
      if (!finished) return <Alert tone="info">{t('empty')}</Alert>;
    }
  }

  const topicOf = (task: (typeof tasks)[number]) => {
    const topic = task.task_templates?.topics;
    return topic
      ? { slug: topic.slug, title: pickLocale(topic.topic_contents, locale)?.title ?? topic.slug }
      : null;
  };

  if (finished) {
    const answered = tasks.filter((x) => x.attempt_answers);
    const right = answered.filter((x) => x.attempt_answers!.status === 'correct');
    const fixed = new Set(
      right
        .filter((x) => x.reason === 'mistake' && !openMistakes.has(x.template_id))
        .map((x) => x.template_id),
    ).size;
    return (
      <Card className="flex flex-col gap-4" data-testid="set-summary">
        <div>
          <h2 className="text-lg font-semibold">{t('doneTitle')}</h2>
          <p className="mt-1">
            {t('doneScore', { correct: right.length, total: answered.length })}
          </p>
          {fixed ? <p className="mt-1 text-success">{t('doneFixed', { count: fixed })}</p> : null}
        </div>
        <ul aria-label={t('doneTopics')} className="flex flex-col divide-y divide-border">
          {answered.map((x) => {
            const topic = topicOf(x);
            const ok = x.attempt_answers!.status === 'correct';
            return (
              <li key={x.id} className="flex min-h-12 items-center gap-3 py-2 text-sm">
                {ok ? (
                  <Check aria-hidden="true" size={18} className="shrink-0 text-success" />
                ) : (
                  <X aria-hidden="true" size={18} className="shrink-0 text-danger" />
                )}
                <span className="sr-only">{ok ? t('right') : t('wrong')}</span>
                <span className="min-w-0 flex-1">
                  {topic ? (
                    <Link href={`/topics/${topic.slug}`} className="hover:underline">
                      {topic.title}
                    </Link>
                  ) : null}
                </span>
                {x.reason ? (
                  <span className="shrink-0 text-text-muted">
                    {t(`reason.${x.reason as Reason}`)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
        <StartForm locale={locale} label={t('again')} />
      </Card>
    );
  }

  const task = current!;
  const topic = topicOf(task);
  const done = tasks.filter((x) => x.attempt_answers).length;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-sm text-text-muted" data-testid="set-progress">
          {t('progress', { n: done + 1, total: SET_SIZE })}
        </span>
        <Progress label={t('progressLabel')} value={done} max={SET_SIZE} />
      </div>
      <Card className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
            {task.reason ? (
              <Badge
                tone={task.reason === 'mistake' ? 'accent' : 'neutral'}
                data-testid="task-reason"
              >
                {t(`reason.${task.reason as Reason}`)}
              </Badge>
            ) : null}
            {topic ? <span className="text-text-muted">{topic.title}</span> : null}
          </div>
          {task.reason === 'new' ? (
            <form action={skipTopic}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="instanceId" value={task.id} />
              <Button type="submit" size="sm" variant="secondary">
                {t('notCovered')}
              </Button>
            </form>
          ) : null}
        </div>
        <TaskView
          key={task.id}
          prompt={await renderPrompt(task.id, task.prompt as unknown as TaskPrompt)}
          locale={locale}
          nextLabel={done + 1 >= SET_SIZE ? t('finish') : t('next')}
          afterMistake={
            topic
              ? { note: t('mistakeReturns'), href: `/topics/${topic.slug}`, linkLabel: t('theory') }
              : undefined
          }
        />
      </Card>
    </div>
  );
}
