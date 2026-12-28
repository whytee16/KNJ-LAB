import { Badge, Card } from '@knj/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { SignalEntry } from './server';
import type { Signals } from './signals';

/** What was noticed, in words: facts, not a verdict. */
export function SignalFacts({ signals }: { signals: Signals }) {
  const t = useTranslations('integrity');
  const time =
    signals.awayS >= 60
      ? t('minutes', { count: Math.round(signals.awayS / 60) })
      : t('seconds', { count: signals.awayS });
  return (
    <ul className="flex flex-wrap gap-2" data-testid="signal-facts">
      {signals.pastes > 0 ? (
        <li>
          <Badge tone="accent">
            {t(signals.returnPastes > 0 ? 'pastedOnReturn' : 'pasted', { count: signals.pastes })}
          </Badge>
        </li>
      ) : null}
      {signals.copies > 0 ? (
        <li>
          <Badge>{t('copied', { count: signals.copies })}</Badge>
        </li>
      ) : null}
      {signals.leaves > 0 ? (
        <li>
          <Badge>{t('left', { count: signals.leaves, time })}</Badge>
        </li>
      ) : null}
    </ul>
  );
}

const VISIBLE = 10;

function Entry({ entry, linkTests }: { entry: SignalEntry; linkTests: boolean }) {
  const t = useTranslations('integrity');
  const levels = useTranslations('practice.levels');
  const format = useFormatter();
  return (
    <li className="flex flex-col gap-2 border-t border-border/70 py-3 first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <span>
          {entry.attemptId && linkTests ? (
            <Link
              href={`/app/results/${entry.attemptId}`}
              className="font-medium underline underline-offset-4"
            >
              {t('test', { title: entry.title })}
            </Link>
          ) : (
            <span className="font-medium">
              {entry.attemptId ? t('test', { title: entry.title }) : entry.title}
            </span>
          )}
          <span className="text-text-muted">
            {entry.difficulty ? ` · ${levels(entry.difficulty)}` : ''}
            {entry.correct === null ? '' : ` · ${entry.correct ? t('correct') : t('wrong')}`}
          </span>
        </span>
        <time dateTime={entry.at} className="text-text-muted">
          {format.dateTime(new Date(entry.at), {
            day: 'numeric',
            month: 'long',
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Asia/Almaty',
          })}
        </time>
      </div>
      <SignalFacts signals={entry} />
    </li>
  );
}

/** The list itself. Only the family may open a test's result, so staff get no link to it. */
export function SignalEntries({
  entries,
  linkTests,
}: {
  entries: SignalEntry[];
  linkTests: boolean;
}) {
  const t = useTranslations('integrity');
  const rest = entries.slice(VISIBLE);
  return (
    <>
      <ul>
        {entries.slice(0, VISIBLE).map((e) => (
          <Entry key={e.id} entry={e} linkTests={linkTests} />
        ))}
      </ul>
      {rest.length ? (
        <details>
          <summary className="cursor-pointer py-2 text-sm font-medium">
            {t('more', { count: rest.length })}
          </summary>
          <ul>
            {rest.map((e) => (
              <Entry key={e.id} entry={e} linkTests={linkTests} />
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

/** Section of the child's page for the parent. */
export function SignalList({ entries }: { entries: SignalEntry[] }) {
  const t = useTranslations('integrity');
  return (
    <Card className="p-5" data-testid="signals">
      {entries.length ? (
        <>
          <p className="mb-3 font-medium">{t('summary', { count: entries.length })}</p>
          <SignalEntries entries={entries} linkTests />
        </>
      ) : (
        <p className="text-text-muted">{t('empty')}</p>
      )}
      <p className="mt-4 text-sm text-text-muted">{t('caution')}</p>
    </Card>
  );
}
