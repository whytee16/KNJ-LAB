import { cn } from '@knj/ui';
import { Check, Circle } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { topicProgress } from './queries';

/** What is done and what is left to master the topic (students only). */
export async function TopicMastery({ topicId }: { topicId: string }) {
  const p = await topicProgress(topicId);
  if (p.need.levels === 0) return null;
  const t = await getTranslations('progress.topic');
  const passed = Object.values(p.levels).filter(
    (l) => l.answers >= p.need.answers && l.accuracy >= p.need.accuracy,
  ).length;
  const tested = p.testBest !== null && p.testBest >= p.need.test;
  const mastered = p.masteredAt !== null;
  const rows = [
    {
      done: mastered || passed >= p.need.levels,
      text: t('levels', {
        need: p.need.levels,
        accuracy: Math.round(100 * p.need.accuracy),
        answers: p.need.answers,
        passed: Math.min(passed, p.need.levels),
      }),
    },
    {
      done: mastered || tested,
      text:
        p.testBest === null
          ? t('test', { percent: Math.round(100 * p.need.test) })
          : t('testBest', {
              percent: Math.round(100 * p.need.test),
              best: Math.round(100 * p.testBest),
            }),
    },
  ];
  return (
    <section
      aria-labelledby="mastery"
      data-testid="topic-mastery"
      data-mastered={mastered}
      className="mt-10 max-w-3xl rounded-lg border border-border/70 bg-surface p-5 shadow-card"
    >
      <h2 id="mastery" className="text-lg font-semibold">
        {mastered ? t('done') : t('title')}
      </h2>
      <ul className="mt-3 flex flex-col gap-2 text-sm">
        {rows.map((r) => (
          <li key={r.text} className="flex items-start gap-3">
            {r.done ? (
              <Check aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-success" />
            ) : (
              <Circle aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-text-muted" />
            )}
            <span className={cn(!r.done && 'text-text-muted')}>
              <span className="sr-only">{r.done ? t('stepDone') : t('stepLeft')} </span>
              {r.text}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
