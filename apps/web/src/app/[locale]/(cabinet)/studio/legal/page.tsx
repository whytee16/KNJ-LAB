import { Badge, Card, Container } from '@knj/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { LegalForm } from '@/features/billing/legal-form';
import { pageLocale } from '@/features/shell/page-locale';
import { Link } from '@/i18n/navigation';
import { requireStaff } from '@/server/authz';
import { currentDocument, type LegalType } from '@/server/legal';

const TYPES: LegalType[] = ['offer', 'pd_processing', 'child_pd_processing', 'terms'];

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/studio/legal'>): Promise<Metadata> {
  const t = await getTranslations({
    locale: (await params).locale as 'ru',
    namespace: 'studio.legal',
  });
  return { title: t('title'), robots: { index: false } };
}

/** The admin publishes the lawyer's texts here; the platform does not write them. */
export default async function StudioLegalPage({ params }: PageProps<'/[locale]/studio/legal'>) {
  const locale = await pageLocale(params);
  const user = await requireStaff(locale, `/${locale}/studio/legal`);
  if (user.role !== 'admin') redirect(`/${locale}/studio`);
  const t = await getTranslations('studio.legal');
  const docs = await Promise.all(TYPES.map((type) => currentDocument(type, 'ru')));
  return (
    <Container className="py-10">
      <h1 className="type-h1">{t('title')}</h1>
      <p className="mt-2 mb-8 max-w-2xl text-text-muted">{t('subtitle')}</p>
      <ul className="mb-10 grid gap-3 md:grid-cols-2">
        {TYPES.map((type, i) => {
          const doc = docs[i];
          return (
            <li key={type}>
              <Card className="flex flex-col gap-2 p-5" data-testid={`legal-${type}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold">{t(`types.${type}`)}</h2>
                  <Badge tone={doc && !doc.isDraft ? 'geometry' : 'neutral'}>
                    {!doc ? t('missing') : doc.isDraft ? t('draft') : t('live')}
                  </Badge>
                </div>
                {doc ? (
                  <Link
                    href={`/legal/${type}`}
                    className="text-sm text-text-muted underline underline-offset-4"
                  >
                    {t('open', { version: doc.version })}
                  </Link>
                ) : (
                  <p className="text-sm text-text-muted">{t(`missingNote.${type}`)}</p>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
      <section aria-labelledby="publish" className="max-w-3xl">
        <h2 id="publish" className="mb-4 type-h2">
          {t('newVersion')}
        </h2>
        <Card>
          <LegalForm />
        </Card>
      </section>
    </Container>
  );
}
