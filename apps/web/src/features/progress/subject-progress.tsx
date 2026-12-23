import { Progress } from '@knj/ui';
import { useTranslations } from 'next-intl';
import type { StudentProgress } from './schema';

/** Confirmed topics of the student's grade per subject. */
export function SubjectProgress({ subjects }: { subjects: StudentProgress['subjects'] }) {
  const t = useTranslations('progress');
  const s = useTranslations('studio.subjects');
  if (!subjects.length) return <p className="text-sm text-text-muted">{t('noTopics')}</p>;
  return (
    <ul className="flex flex-col gap-4">
      {subjects.map((x) => (
        <li key={x.subject}>
          <span className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-semibold">{s(x.subject)}</span>
            <span className="text-text-muted">
              {t('masteredOf', { mastered: x.mastered, topics: x.topics })}
            </span>
          </span>
          <Progress
            className="mt-2"
            label={s(x.subject)}
            value={x.mastered}
            max={x.topics}
            tone={x.subject}
          />
        </li>
      ))}
    </ul>
  );
}
