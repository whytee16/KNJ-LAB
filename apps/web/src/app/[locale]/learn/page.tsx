import { cn, Container } from '@knj/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { GRADES, SUBJECTS } from '@/features/content/queries';
import { SubjectArt } from '@/features/content/subject-art';
import { PublicShell } from '@/features/shell/public-shell';
import { pageLocale } from '@/features/shell/page-locale';
import { Link } from '@/i18n/navigation';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/learn'>): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as 'ru', namespace: 'learn' });
  return { title: t('title') };
}

const tint = {
  algebra: 'bg-algebra/[0.09] text-algebra',
  geometry: 'bg-geometry/[0.09] text-geometry',
  physics: 'bg-physics/[0.09] text-physics',
} as const;

export default async function LearnPage({ params }: PageProps<'/[locale]/learn'>) {
  await pageLocale(params);
  const t = await getTranslations('learn');
  const s = await getTranslations('studio.subjects');
  return (
    <PublicShell>
      <Container className="py-10 md:py-14">
        <h1 className="type-display">{t('title')}</h1>
        <p className="mt-2 max-w-2xl text-text-muted">{t('subtitle')}</p>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {SUBJECTS.map((subject) => (
            <section
              key={subject}
              aria-labelledby={`subject-${subject}`}
              className="flex flex-col rounded-lg border border-border/70 bg-surface p-2 shadow-card"
            >
              <div className={cn('rounded-md px-3 py-3', tint[subject])}>
                <SubjectArt subject={subject} className="h-20 w-full" />
              </div>
              <div className="flex flex-col gap-4 px-3 pt-4 pb-3">
                <h2 id={`subject-${subject}`} className="text-xl font-bold tracking-tight">
                  {s(subject)}
                </h2>
                <ul className="flex flex-wrap gap-2">
                  {GRADES.map((g) => (
                    <li key={g}>
                      <Link
                        href={`/learn/${subject}/${g}`}
                        className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium transition-colors duration-150 hover:border-ink hover:bg-ink hover:text-ink-text"
                      >
                        {t('grade', { grade: g })}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ))}
        </div>
      </Container>
    </PublicShell>
  );
}
