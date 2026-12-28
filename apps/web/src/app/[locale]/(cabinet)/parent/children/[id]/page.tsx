import { Card, Container } from '@knj/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { suspiciousAnswers } from '@/features/integrity/server';
import { SignalList } from '@/features/integrity/signal-list';
import { listChildren } from '@/features/parent/queries';
import { Achievements } from '@/features/progress/achievements';
import { ActivityChart } from '@/features/progress/activity-chart';
import { formatPeriod } from '@/features/progress/format';
import { PeriodSummary, periodTopicIds } from '@/features/progress/period-summary';
import { childReports, studentProgress, topicTitles } from '@/features/progress/queries';
import { SubjectProgress } from '@/features/progress/subject-progress';
import { pageLocale } from '@/features/shell/page-locale';
import { recentResults } from '@/features/tests/queries';
import { Link } from '@/i18n/navigation';
import { requireParent } from '@/server/authz';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/parent/children/[id]'>): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as 'ru', namespace: 'parent' });
  return { title: t('child.title'), robots: { index: false } };
}

/** One child for the parent: last 30 days, mastered topics, tests and the 14-day reports. */
export default async function ChildPage({ params }: PageProps<'/[locale]/parent/children/[id]'>) {
  const locale = await pageLocale(params);
  const { id } = await params;
  const user = await requireParent(locale, `/${locale}/parent/children/${id}`);
  const child = (await listChildren(user.id)).find((c) => c.id === id);
  if (!child) notFound();
  const t = await getTranslations('parent');
  const p = await getTranslations('progress');
  const i = await getTranslations('integrity');
  const [progress, reports, results, signals] = await Promise.all([
    studentProgress(child.id),
    childReports(child.id),
    recentResults(child.id, locale, 10),
    suspiciousAnswers(child.id, locale),
  ]);
  const titles = await topicTitles(periodTopicIds(progress.month), locale);

  return (
    <Container className="py-10 md:py-14">
      <p className="text-sm">
        <Link href="/parent" className="underline underline-offset-4">
          {t('title')}
        </Link>
      </p>
      <h1 className="mt-1 type-h1">{child.displayName}</h1>
      <p className="mt-2 text-text-muted">
        {t('children.gradeValue', { grade: child.grade })} ·{' '}
        <span className="font-mono text-sm">{child.username}</span>
      </p>

      <section aria-labelledby="reports" className="mt-10">
        <h2 id="reports" className="type-h2">
          {t('child.reports')}
        </h2>
        <p className="mt-1 text-sm text-text-muted">{t('child.reportsNote')}</p>
        {reports.length ? (
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="reports">
            {reports.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/parent/reports/${r.id}`}
                  className="flex min-h-16 flex-col justify-center rounded-lg border border-border/70 bg-surface px-5 py-3 shadow-card hover:shadow-raised"
                >
                  <span className="font-semibold">{formatPeriod(r.start, r.end, locale)}</span>
                  <span className="text-sm text-text-muted">
                    {t('child.reportSolved', { count: r.data.solved })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-text-muted">{t('child.noReports')}</p>
        )}
      </section>

      <section aria-labelledby="month" className="mt-12">
        <h2 id="month" className="mb-5 type-h2">
          {t('child.month')}
        </h2>
        <Card className="mb-6 p-5">
          <ActivityChart days={progress.days} locale={locale} />
        </Card>
        <PeriodSummary data={progress.month} titles={titles} />
      </section>

      <section aria-labelledby="integrity" className="mt-12">
        <h2 id="integrity" className="type-h2">
          {i('title')}
        </h2>
        <p className="mt-1 mb-5 text-sm text-text-muted">{i('subtitle')}</p>
        <SignalList entries={signals} />
      </section>

      <div className="mt-12 grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-4 text-lg font-semibold">{p('mastered')}</h2>
          <SubjectProgress subjects={progress.subjects} />
          <p className="mt-4 text-xs text-text-muted">{t('child.masteredNote')}</p>
        </Card>
        <Card className="p-5">
          <h2 className="mb-2 text-lg font-semibold">{t('child.tests')}</h2>
          {results.length ? (
            <ul className="flex flex-col">
              {results.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/app/results/${r.id}`}
                    className="-mx-2 flex min-h-12 items-center justify-between gap-3 rounded-md px-2 text-sm hover:bg-surface-muted"
                  >
                    <span className="font-medium">{r.title}</span>
                    <span className="font-semibold font-num">
                      {Math.round(r.max ? (100 * r.score) / r.max : 0)}%
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-text-muted">{t('child.noTests')}</p>
          )}
        </Card>
      </div>

      <section aria-labelledby="child-achievements" className="mt-12">
        <h2 id="child-achievements" className="mb-5 type-h2">
          {p('achievements.heading')}
        </h2>
        <Achievements items={progress.achievements} locale={locale} />
      </section>
    </Container>
  );
}
