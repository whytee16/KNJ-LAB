import type { Locale } from '@knj/i18n';

/** "1 января 2027 – 14 января 2027"; `end` is exclusive, as stored. */
export function formatPeriod(start: string, end: string, locale: Locale): string {
  const fmt = new Intl.DateTimeFormat(locale === 'kk' ? 'kk-KZ' : 'ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const last = new Date(new Date(`${end}T00:00:00Z`).getTime() - 86_400_000);
  return `${fmt.format(new Date(`${start}T00:00:00Z`))} – ${fmt.format(last)}`;
}
