import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { TopicTitles } from './queries';
import { percent, type Period } from './schema';

/** Topics with the most mistakes; a topic without a published title is skipped. */
export function WeakTopics({ weak, titles }: { weak: Period['weak']; titles: TopicTitles }) {
  const t = useTranslations('progress');
  const rows = weak.filter((w) => titles[w.topic]);
  if (!rows.length) return <p className="text-sm text-text-muted">{t('noWeak')}</p>;
  return (
    <ul className="flex flex-col" data-testid="weak-topics">
      {rows.map((w) => (
        <li key={w.topic}>
          <Link
            href={`/topics/${titles[w.topic]!.slug}#practice`}
            className="-mx-2 flex min-h-12 items-center justify-between gap-3 rounded-md px-2 hover:bg-surface-muted"
          >
            <span className="text-sm font-medium">{titles[w.topic]!.title}</span>
            <span className="shrink-0 text-sm text-text-muted">
              {t('correctOf', { correct: w.correct, solved: w.solved })}{' '}
              <span className="font-semibold text-text font-num">
                {percent(w.correct, w.solved)}%
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
