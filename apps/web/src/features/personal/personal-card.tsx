import type { Locale } from '@knj/i18n';
import { buttonVariants, cn } from '@knj/ui';
import { Target } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { activePass } from '@/server/entitlements';
import { dueMistakes, isDiagnostic, levelFor, weakTopics } from './plan';
import { StartForm } from './personal-panel';
import { latestSet, personalState } from './server';

/** Student cabinet: what the next set is about and the button that starts it. */
export async function PersonalCard({ studentId, locale }: { studentId: string; locale: Locale }) {
  const [state, set, pass] = await Promise.all([
    personalState(studentId),
    latestSet(studentId),
    activePass(studentId),
  ]);
  const t = await getTranslations('personal');
  const open = set !== null && !set.finished;
  const hasTasks = state.topics.some((x) => levelFor(x, pass !== null));
  const due = dueMistakes(state, pass !== null).length;
  const weak = weakTopics(state).length;
  const facts = [
    ...(due ? [t('card.due', { count: due })] : []),
    ...(weak ? [t('card.weak', { count: weak })] : []),
  ];
  return (
    <section
      aria-labelledby="personal"
      data-testid="personal-card"
      className="mt-8 flex flex-wrap items-center justify-between gap-5 rounded-xl border border-border/70 bg-surface p-6 shadow-card"
    >
      <div className="flex min-w-0 items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-md bg-accent/10 text-accent">
          <Target aria-hidden="true" size={22} strokeWidth={1.75} />
        </span>
        <div className="min-w-0">
          <h2 id="personal" className="text-lg font-semibold">
            {t('card.title')}
          </h2>
          <p className="mt-1 max-w-xl text-sm text-text-muted">
            {!hasTasks
              ? t('empty')
              : facts.length
                ? facts.join(' · ')
                : isDiagnostic(state)
                  ? t('diagnostic')
                  : t('card.fresh')}
          </p>
        </div>
      </div>
      {open ? (
        <Link href="/app/practice" className={cn(buttonVariants())}>
          {t('continue')}
        </Link>
      ) : hasTasks ? (
        <StartForm
          locale={locale}
          label={isDiagnostic(state) ? t('startDiagnostic') : t('start')}
        />
      ) : null}
    </section>
  );
}
