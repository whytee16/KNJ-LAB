import { Card, Container } from '@knj/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { studentsWithSignals } from '@/features/integrity/server';
import { SignalEntries } from '@/features/integrity/signal-list';
import { pageLocale } from '@/features/shell/page-locale';
import { requireStaff } from '@/server/authz';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/studio/signals'>): Promise<Metadata> {
  const t = await getTranslations({
    locale: (await params).locale as 'ru',
    namespace: 'integrity.admin',
  });
  return { title: t('title'), robots: { index: false } };
}

/** Students with signs of copying over the last 30 days: administrators only (ADR-0024). */
export default async function SignalsPage({ params }: PageProps<'/[locale]/studio/signals'>) {
  const locale = await pageLocale(params);
  // The query below uses the service role: the check must come first.
  await requireStaff(locale, `/${locale}/studio/signals`, ['admin']);
  const students = await studentsWithSignals(locale);
  const t = await getTranslations('integrity');
  return (
    <Container className="py-10">
      <h1 className="mb-2 type-h1">{t('admin.title')}</h1>
      <p className="mb-6 max-w-2xl text-text-muted">{t('admin.subtitle')}</p>
      {students.length ? (
        <ul className="flex flex-col gap-3" data-testid="signal-students">
          {students.map((s) => (
            <li key={s.id}>
              <Card className="p-5">
                <details>
                  <summary className="cursor-pointer">
                    <span className="font-semibold">{s.name}</span>
                    <span className="text-sm text-text-muted">
                      {' '}
                      · {t('admin.grade', { grade: s.grade })} · {s.username} ·{' '}
                      {t('summary', { count: s.entries.length })}
                    </span>
                  </summary>
                  <div className="mt-3">
                    <SignalEntries entries={s.entries} linkTests={false} />
                  </div>
                </details>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-text-muted">{t('empty')}</p>
      )}
      <p className="mt-6 max-w-2xl text-sm text-text-muted">{t('caution')}</p>
    </Container>
  );
}
