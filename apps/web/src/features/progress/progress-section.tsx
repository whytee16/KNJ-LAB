import type { Locale } from '@knj/i18n';
import { Card } from '@knj/ui';
import { getTranslations } from 'next-intl/server';
import { Achievements } from './achievements';
import { ActivityChart } from './activity-chart';
import { levelOf } from './level';
import type { TopicTitles } from './queries';
import { percent, type StudentProgress } from './schema';
import { SubjectProgress } from './subject-progress';
import { WeakTopics } from './weak-topics';

/** Student cabinet: level, streak, activity, mastered topics, what to repeat, achievements. */
export async function ProgressSection({
  progress,
  titles,
  locale,
}: {
  progress: StudentProgress;
  titles: TopicTitles;
  locale: Locale;
}) {
  const t = await getTranslations('progress');
  const level = levelOf(progress.xp);
  return (
    <section aria-labelledby="progress" className="mt-12">
      <h2 id="progress" className="type-h2">
        {t('title')}
      </h2>
      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Card className="flex flex-col gap-5 p-5">
          <div data-testid="level">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-lg font-semibold">{t('level', { level: level.level })}</h3>
              <span className="text-sm text-text-muted" data-testid="xp">
                {t('xp', { xp: progress.xp })}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={t('level', { level: level.level })}
              aria-valuemin={0}
              aria-valuemax={level.size}
              aria-valuenow={level.into}
              className="mt-3 h-2 overflow-hidden rounded-full bg-surface-muted"
            >
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${(100 * level.into) / level.size}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-text-muted">
              {t('toNext', { xp: level.size - level.into })}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-4 border-t border-border pt-4">
            <div data-testid="streak">
              <dt className="text-xs text-text-muted">{t('streak')}</dt>
              <dd className="mt-1 text-2xl font-bold font-num">{progress.streak.current}</dd>
              <dd className="text-xs text-text-muted">
                {t('bestStreak', { count: progress.streak.best })}
              </dd>
            </div>
            <div data-testid="solved">
              <dt className="text-xs text-text-muted">{t('solved')}</dt>
              <dd className="mt-1 text-2xl font-bold font-num">{progress.solved}</dd>
              <dd className="text-xs text-text-muted">
                {t('accuracy', { percent: percent(progress.correct, progress.solved) })}
              </dd>
            </div>
          </dl>
        </Card>
        <Card className="p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-lg font-semibold">{t('activity')}</h3>
            <p className="text-sm text-text-muted">
              {t('weekMonth', { week: progress.week.solved, month: progress.month.solved })}
            </p>
          </div>
          <ActivityChart days={progress.days} locale={locale} />
        </Card>
        <Card className="p-5">
          <h3 className="mb-4 text-lg font-semibold">{t('mastered')}</h3>
          <SubjectProgress subjects={progress.subjects} />
        </Card>
        <Card className="p-5 lg:col-span-2">
          <h3 className="mb-2 text-lg font-semibold">{t('repeat')}</h3>
          <WeakTopics weak={progress.month.weak} titles={titles} />
        </Card>
      </div>
      <h3 className="mt-10 mb-4 text-lg font-semibold">{t('achievements.heading')}</h3>
      <Achievements items={progress.achievements} locale={locale} />
    </section>
  );
}
