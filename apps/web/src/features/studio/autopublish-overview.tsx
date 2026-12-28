import { getFormatter, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { AutopublishOverview } from './review-queries';

/** Studio home: how much the automatic check published and what waits for a person (ADR-0022). */
export async function AutopublishSummary({
  overview,
  topics,
}: {
  overview: AutopublishOverview;
  topics: { id: string; title: string; locales: { ru: { version: number | null } } }[];
}) {
  const t = await getTranslations('studio.autopublish');
  const format = await getFormatter();
  const titles = new Map(topics.map((x) => [x.id, x.title]));
  return (
    <section aria-labelledby="autopublish" data-testid="autopublish">
      <h2 id="autopublish" className="mb-3 text-xl font-semibold">
        {t('title')}
      </h2>
      <p>
        {t('published', {
          topics: topics.filter((x) => x.locales.ru.version).length,
          topicsTotal: topics.length,
          tasks: overview.tasksPublished,
          tasksTotal: overview.tasks,
        })}
      </p>
      <p className="mt-1 text-sm text-text-muted">
        {overview.lastRun
          ? t('lastRun', {
              date: format.dateTime(new Date(overview.lastRun), {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'Asia/Almaty',
              }),
            })
          : t('never')}
      </p>
      {overview.attention.length ? (
        <>
          <h3 className="mt-4 mb-2 font-medium">{t('attention')}</h3>
          <ul className="flex flex-col gap-2" data-testid="autopublish-attention">
            {overview.attention.map((x) => (
              <li key={x.id}>
                <Link
                  href={`/studio/topics/${x.id}?lang=ru`}
                  className="underline underline-offset-4"
                >
                  {titles.get(x.id) ?? x.id}
                </Link>{' '}
                <span className="text-sm text-text-muted">
                  {[
                    x.textHeld ? t('textHeld') : null,
                    x.held ? t('held', { count: x.held }) : null,
                    x.reported ? t('reported', { count: x.reported }) : null,
                    x.lowSuccess ? t('lowSuccess', { count: x.lowSuccess }) : null,
                  ]
                    .filter(Boolean)
                    .join('; ')}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : overview.lastRun ? (
        <p className="mt-1 text-sm text-text-muted">{t('nothing')}</p>
      ) : null}
    </section>
  );
}
