import { Alert, Card, Container } from '@knj/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PersonalPanel, StartForm } from '@/features/personal/personal-panel';
import { isDiagnostic, levelFor, SET_SIZE, weakTopics } from '@/features/personal/plan';
import { latestSet, personalState } from '@/features/personal/server';
import { WeakList } from '@/features/personal/weak-list';
import { topicTitles } from '@/features/progress/queries';
import { pageLocale } from '@/features/shell/page-locale';
import { Link } from '@/i18n/navigation';
import { requireUser } from '@/server/authz';
import { activePass } from '@/server/entitlements';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/app/practice'>): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as 'ru', namespace: 'personal' });
  return { title: t('title'), robots: { index: false } };
}

/** Personal practice (ADR-0023): the set, the student's weak topics and open mistakes. */
export default async function PracticePage({ params }: PageProps<'/[locale]/app/practice'>) {
  const locale = await pageLocale(params);
  const user = await requireUser(locale, {
    roles: ['student'],
    next: `/${locale}/app/practice`,
  });
  const [state, set, pass] = await Promise.all([
    personalState(user.id),
    latestSet(user.id),
    activePass(user.id),
  ]);
  const t = await getTranslations('personal');
  const weak = weakTopics(state).slice(0, 5);
  const titles = await topicTitles(
    weak.map((x) => x.id),
    locale,
  );
  const hasTasks = state.topics.some((x) => levelFor(x, pass !== null));
  const solving = set !== null && !set.finished;

  return (
    <Container className="flex max-w-3xl flex-col gap-6 py-10">
      <div>
        <h1 className="type-h2">{t('title')}</h1>
        {!solving ? <p className="mt-2 text-text-muted">{t('subtitle')}</p> : null}
      </div>

      {set ? (
        <PersonalPanel
          studentId={user.id}
          set={set}
          openMistakes={new Set(state.mistakes.map((m) => m.template))}
          locale={locale}
        />
      ) : hasTasks ? (
        <Card className="flex flex-col gap-4">
          {isDiagnostic(state) ? <p>{t('diagnostic')}</p> : null}
          <p className="text-sm text-text-muted">{t('size', { count: SET_SIZE })}</p>
          <StartForm
            locale={locale}
            label={isDiagnostic(state) ? t('startDiagnostic') : t('start')}
          />
        </Card>
      ) : (
        <Alert tone="info">{t('empty')}</Alert>
      )}
      {!pass && hasTasks ? <p className="text-sm text-text-muted">{t('freeOnly')}</p> : null}

      {!solving ? (
        <>
          <Card className="p-5">
            <h2 className="text-lg font-semibold">{t('weakTitle')}</h2>
            <p className="mt-1 mb-3 text-sm text-text-muted">{t('weakNote')}</p>
            <WeakList topics={weak} titles={titles} />
          </Card>
          <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <h2 className="text-lg font-semibold">{t('mistakesTitle')}</h2>
              <p className="mt-1 text-sm text-text-muted">
                {state.mistakes.length
                  ? t('mistakesOpen', { count: state.mistakes.length })
                  : t('mistakesNone')}
              </p>
            </div>
            <Link href="/app/practice/mistakes" className="text-sm underline underline-offset-4">
              {t('toMistakes')}
            </Link>
          </Card>
        </>
      ) : null}
    </Container>
  );
}
