import type { Expected, TaskPrompt } from '@knj/task-engine';
import { Card, Container } from '@knj/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { pickLocale } from '@/features/content/queries';
import { StartForm } from '@/features/personal/personal-panel';
import { latestSet, personalState } from '@/features/personal/server';
import { expectedHtml, givenAnswerHtml } from '@/features/practice/engine-server';
import { TaskFigure } from '@/features/practice/figure';
import { pageLocale } from '@/features/shell/page-locale';
import { Link } from '@/i18n/navigation';
import { renderMarkdown } from '@/lib/content/markdown';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireUser } from '@/server/authz';

const SHOWN = 20;

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/app/practice/mistakes'>): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as 'ru', namespace: 'personal' });
  return { title: t('mistakesTitle'), robots: { index: false } };
}

/** The student's open mistakes: the task, their answer, the right one and when it comes back. */
export default async function MistakesPage({
  params,
}: PageProps<'/[locale]/app/practice/mistakes'>) {
  const locale = await pageLocale(params);
  const user = await requireUser(locale, {
    roles: ['student'],
    next: `/${locale}/app/practice/mistakes`,
  });
  const [state, set] = await Promise.all([personalState(user.id), latestSet(user.id)]);
  const open = state.mistakes.slice(0, SHOWN);
  // Keys are read with the service role: only for this student's own answered tasks.
  const { data, error } = await createAdminClient()
    .from('task_instances')
    .select(
      'id, prompt, task_instance_keys(expected, solution), attempt_answers!inner(answer), task_templates(topics(slug, topic_contents(locale, title)))',
    )
    .eq('student_id', user.id)
    .in(
      'id',
      open.map((m) => m.instance),
    );
  if (error) throw new Error(`mistakes query failed: ${error.message}`);
  const t = await getTranslations('personal');
  const r = await getTranslations('results');
  const date = new Intl.DateTimeFormat(locale === 'kk' ? 'kk-KZ' : 'ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  const rows = await Promise.all(
    open.flatMap((m) => {
      const item = data.find((d) => d.id === m.instance);
      if (!item) return [];
      const prompt = item.prompt as unknown as TaskPrompt;
      const key = item.task_instance_keys;
      const topic = item.task_templates?.topics;
      return [
        (async () => ({
          ...m,
          figure: prompt.figure,
          topic: topic && {
            slug: topic.slug,
            title: pickLocale(topic.topic_contents, locale)?.title ?? topic.slug,
          },
          statementHtml: (await renderMarkdown(prompt.statement)).html,
          givenHtml: await givenAnswerHtml(item.attempt_answers.answer, prompt),
          expectedHtml: key
            ? await expectedHtml(key.expected as unknown as Expected, prompt, locale)
            : '',
          solutionHtml: key?.solution ? (await renderMarkdown(key.solution)).html : '',
        }))(),
      ];
    }),
  );

  return (
    <Container className="flex max-w-3xl flex-col gap-6 py-10">
      <div>
        <p className="text-sm">
          <Link href="/app/practice" className="underline underline-offset-4">
            {t('title')}
          </Link>
        </p>
        <h1 className="mt-1 type-h2">{t('mistakesTitle')}</h1>
        <p className="mt-2 text-text-muted">{t('mistakesSubtitle')}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm" data-testid="mistakes-count">
          {state.mistakes.length
            ? t('mistakesOpen', { count: state.mistakes.length })
            : t('mistakesNone')}
          {state.fixed ? (
            <span className="text-text-muted"> {t('mistakesFixed', { count: state.fixed })}</span>
          ) : null}
        </p>
        {state.mistakes.length ? (
          <StartForm locale={locale} label={set && !set.finished ? t('continue') : t('start')} />
        ) : null}
      </div>
      <ul className="flex flex-col gap-4">
        {rows.map((m) => (
          <li key={m.template}>
            <Card className="flex flex-col gap-3" data-testid="mistake">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-text-muted">
                {m.topic ? (
                  <Link
                    href={`/topics/${m.topic.slug}`}
                    className="font-medium text-text underline underline-offset-4"
                  >
                    {m.topic.title}
                  </Link>
                ) : null}
                <span>
                  {m.rightDays ? `${t('halfway')}. ` : ''}
                  {m.due <= state.today
                    ? t('dueNow')
                    : t('dueOn', { date: date.format(new Date(`${m.due}T00:00:00Z`)) })}
                </span>
              </div>
              <div className="prose-topic" dangerouslySetInnerHTML={{ __html: m.statementHtml }} />
              {m.figure ? <TaskFigure figure={m.figure} label={r('figure')} /> : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-sm font-medium">{t('yourAnswer')}</p>
                  <div className="prose-topic" dangerouslySetInnerHTML={{ __html: m.givenHtml }} />
                </div>
                <div>
                  <p className="text-sm font-medium">{r('rightAnswer')}</p>
                  <div
                    className="prose-topic"
                    dangerouslySetInnerHTML={{ __html: m.expectedHtml }}
                  />
                </div>
              </div>
              {m.solutionHtml ? (
                <details>
                  <summary className="cursor-pointer text-sm font-medium">{r('solution')}</summary>
                  <div
                    className="prose-topic mt-2"
                    dangerouslySetInnerHTML={{ __html: m.solutionHtml }}
                  />
                </details>
              ) : null}
            </Card>
          </li>
        ))}
      </ul>
      {state.mistakes.length > rows.length ? (
        <p className="text-sm text-text-muted">
          {t('mistakesShown', { shown: rows.length, total: state.mistakes.length })}
        </p>
      ) : null}
    </Container>
  );
}
