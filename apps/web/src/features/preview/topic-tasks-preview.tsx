import 'server-only';
import type { Locale } from '@knj/i18n';
import { DIFFICULTIES, type Difficulty } from '@knj/task-engine';
import { Alert, Badge, cn } from '@knj/ui';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { PreviewTask } from './preview-task';
import { previewPrompt, previewTemplates, seedOf } from './server';

/**
 * Staff preview of every task of a topic level, published or not. Shown instead of the student
 * trainer to content managers, reviewers and admins; nothing is recorded.
 */
export async function TopicTasksPreview({
  topicId,
  slug,
  locale,
  level = 'easy',
}: {
  topicId: string;
  slug: string;
  locale: Locale;
  level?: Difficulty;
}) {
  const t = await getTranslations('preview');
  const levels = await getTranslations('practice.levels');
  const templates = await previewTemplates(topicId, level);
  const items = (
    await Promise.all(
      templates.map(async (tpl) => {
        const seed = seedOf(tpl.id);
        const prompt = await previewPrompt(tpl.id, seed, locale);
        return prompt ? { ...tpl, seed, prompt } : null;
      }),
    )
  ).filter((x) => x !== null);

  return (
    <section
      aria-labelledby="practice"
      data-testid="topic-tasks-preview"
      className="mt-10 max-w-3xl border-t border-border pt-8"
    >
      <h2 id="practice" className="type-h2">
        {t('tasksTitle')}
      </h2>
      <Alert tone="info" className="mt-3">
        {t('tasksNote')}
      </Alert>
      <nav aria-label={t('levelsNav')} className="mt-5 flex flex-wrap gap-2">
        {DIFFICULTIES.map((l) => (
          <Link
            key={l}
            href={`/topics/${slug}?level=${l}#practice`}
            aria-current={l === level ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-11 items-center rounded-full border px-4 text-sm',
              l === level
                ? 'border-text bg-text text-surface'
                : 'border-border bg-surface hover:bg-surface-muted',
            )}
          >
            {levels(l)}
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <p className="mt-6 text-text-muted">{t('noTasks')}</p>
      ) : (
        <ol className="mt-6 flex flex-col gap-6">
          {items.map((it, i) => (
            <li
              key={it.id}
              className="rounded-lg border border-border bg-surface p-5"
              data-testid="preview-task"
            >
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold">{t('number', { n: i + 1 })}</span>
                <Badge tone={it.status === 'published' ? 'neutral' : 'accent'}>
                  {it.status === 'published' ? t('published') : t('draft')}
                </Badge>
                {it.origin === 'ai_draft' ? <Badge tone="neutral">{t('aiDraft')}</Badge> : null}
                <Link
                  href={`/studio/tasks/${it.id}`}
                  className="ms-auto text-text-muted underline underline-offset-4"
                >
                  {t('openInStudio')}
                </Link>
              </div>
              <PreviewTask
                templateId={it.id}
                initialSeed={it.seed}
                initialPrompt={it.prompt}
                locale={locale}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
