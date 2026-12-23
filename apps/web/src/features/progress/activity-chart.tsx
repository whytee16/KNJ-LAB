import type { Locale } from '@knj/i18n';
import { cn } from '@knj/ui';
import { useTranslations } from 'next-intl';

/** Tasks per day for the last 30 days. The numbers are also in the table for screen readers. */
export function ActivityChart({
  days,
  locale,
}: {
  days: { day: string; solved: number }[];
  locale: Locale;
}) {
  const t = useTranslations('progress');
  const max = Math.max(1, ...days.map((d) => d.solved));
  const fmt = new Intl.DateTimeFormat(locale === 'kk' ? 'kk-KZ' : 'ru-RU', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  const label = (day: string) => fmt.format(new Date(`${day}T00:00:00Z`));
  const first = days[0];
  return (
    <figure data-testid="activity-chart">
      <div
        aria-hidden="true"
        className="flex h-28 items-end gap-0.5 border-b border-border sm:gap-1"
      >
        {days.map((d) => (
          <span
            key={d.day}
            title={`${label(d.day)}: ${d.solved}`}
            className={cn('min-w-0 flex-1 rounded-t-sm', d.solved > 0 ? 'bg-accent' : 'bg-border')}
            style={{ height: d.solved > 0 ? `${Math.max(6, (100 * d.solved) / max)}%` : '2px' }}
          />
        ))}
      </div>
      <figcaption className="mt-2 flex justify-between text-xs text-text-muted">
        <span>{first ? label(first.day) : ''}</span>
        <span>{t('maxPerDay', { count: max })}</span>
        <span>{t('today')}</span>
      </figcaption>
      <table className="sr-only">
        <caption>{t('activity')}</caption>
        <tbody>
          {days
            .filter((d) => d.solved > 0)
            .map((d) => (
              <tr key={d.day}>
                <th scope="row">{label(d.day)}</th>
                <td>{d.solved}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </figure>
  );
}
