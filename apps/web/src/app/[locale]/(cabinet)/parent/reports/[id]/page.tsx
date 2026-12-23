import { Container } from '@knj/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { listChildren } from '@/features/parent/queries';
import { formatPeriod } from '@/features/progress/format';
import { PeriodSummary, periodTopicIds } from '@/features/progress/period-summary';
import { reportById, topicTitles } from '@/features/progress/queries';
import { pageLocale } from '@/features/shell/page-locale';
import { Link } from '@/i18n/navigation';
import { requireParent } from '@/server/authz';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/parent/reports/[id]'>): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as 'ru', namespace: 'report' });
  return { title: t('title'), robots: { index: false } };
}

export default async function ReportPage({ params }: PageProps<'/[locale]/parent/reports/[id]'>) {
  const locale = await pageLocale(params);
  const { id } = await params;
  const user = await requireParent(locale, `/${locale}/parent/reports/${id}`);
  if (!z.uuid().safeParse(id).success) notFound();
  const report = await reportById(id);
  if (!report) notFound();
  const child = (await listChildren(user.id)).find((c) => c.id === report.studentId);
  if (!child) notFound();
  const t = await getTranslations('report');
  const titles = await topicTitles(periodTopicIds(report.data), locale);
  return (
    <Container className="py-10 md:py-14">
      <p className="text-sm">
        <Link href={`/parent/children/${child.id}`} className="underline underline-offset-4">
          {child.displayName}
        </Link>
      </p>
      <h1 className="mt-1 type-h1">{t('title')}</h1>
      <p className="mt-2 mb-8 text-text-muted" data-testid="report-period">
        {formatPeriod(report.start, report.end, locale)}
      </p>
      <PeriodSummary data={report.data} titles={titles} />
    </Container>
  );
}
