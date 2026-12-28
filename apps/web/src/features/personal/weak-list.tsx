import { useTranslations } from 'next-intl';
import type { TopicTitles } from '@/features/progress/queries';
import { Link } from '@/i18n/navigation';
import type { TopicState } from './plan';

/** Weak topics with the numbers behind them. */
export function WeakList({ topics, titles }: { topics: TopicState[]; titles: TopicTitles }) {
  const t = useTranslations('personal');
  const rows = topics.filter((x) => titles[x.id]);
  if (!rows.length) return <p className="text-sm text-text-muted">{t('weakNone')}</p>;
  return (
    <ul className="flex flex-col" data-testid="personal-weak">
      {rows.map((x) => (
        <li key={x.id}>
          <Link
            href={`/topics/${titles[x.id]!.slug}`}
            className="-mx-2 flex min-h-12 items-center justify-between gap-3 rounded-md px-2 text-sm hover:bg-surface-muted"
          >
            <span className="font-medium">{titles[x.id]!.title}</span>
            <span className="shrink-0 text-text-muted">
              {t('lastAnswers', {
                correct: x.answers.filter((a) => a.correct).length,
                count: x.answers.length,
              })}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
