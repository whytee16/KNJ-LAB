import { Card } from '@knj/ui';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { TopicTitles } from './queries';
import { percent, type Period } from './schema';
import { WeakTopics } from './weak-topics';

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-border/70 bg-surface p-4 shadow-card">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="mt-1 text-2xl font-bold font-num">{value}</dd>
      {note ? <dd className="text-xs text-text-muted">{note}</dd> : null}
    </div>
  );
}

function Topics({ ids, titles, empty }: { ids: string[]; titles: TopicTitles; empty: string }) {
  const known = ids.filter((id) => titles[id]);
  if (!known.length) return <p className="text-sm text-text-muted">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {known.map((id) => (
        <li key={id}>
          <Link href={`/topics/${titles[id]!.slug}`} className="underline underline-offset-4">
            {titles[id]!.title}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Numbers of a period for the parent: the 14-day report and the child's page use it. */
export function PeriodSummary({ data, titles }: { data: Period; titles: TopicTitles }) {
  const t = useTranslations('report');
  const s = useTranslations('studio.subjects');
  const previous = data.previousSolved;
  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="period-figures">
        <Figure
          label={t('solved')}
          value={String(data.solved)}
          note={previous === undefined ? undefined : t('before', { count: previous })}
        />
        <Figure
          label={t('accuracy')}
          value={data.solved ? `${percent(data.correct, data.solved)}%` : '—'}
        />
        <Figure
          label={t('time')}
          value={t('minutes', { minutes: data.minutes })}
          note={t('activeDays', { count: data.activeDays })}
        />
        <Figure
          label={t('tests')}
          value={String(data.tests)}
          note={
            data.testPercent === null ? undefined : t('testPercent', { percent: data.testPercent })
          }
        />
      </dl>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 text-lg font-semibold">{t('subjects')}</h2>
          {data.subjects.length ? (
            <ul className="flex flex-col gap-2 text-sm">
              {data.subjects.map((x) => (
                <li key={x.subject} className="flex justify-between gap-3">
                  <span className="font-medium">{s(x.subject)}</span>
                  <span className="text-text-muted">
                    {t('subjectLine', { solved: x.solved, percent: percent(x.correct, x.solved) })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-text-muted">{t('nothing')}</p>
          )}
          <p className="mt-3 text-sm text-text-muted">{t('labs', { count: data.labSessions })}</p>
        </Card>
        <Card className="p-5">
          <h2 className="mb-1 text-lg font-semibold">{t('attention')}</h2>
          <p className="mb-2 text-sm text-text-muted">{t('attentionNote')}</p>
          <WeakTopics weak={data.weak} titles={titles} />
        </Card>
        <Card className="p-5">
          <h2 className="mb-3 text-lg font-semibold">{t('mastered')}</h2>
          <Topics ids={data.mastered} titles={titles} empty={t('noMastered')} />
        </Card>
        <Card className="p-5">
          <h2 className="mb-3 text-lg font-semibold">{t('studied')}</h2>
          <Topics ids={data.studied} titles={titles} empty={t('nothing')} />
        </Card>
      </div>
    </div>
  );
}

export const periodTopicIds = (p: Period): string[] => [
  ...p.studied,
  ...p.mastered,
  ...p.weak.map((w) => w.topic),
];
