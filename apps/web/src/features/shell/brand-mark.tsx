import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

/** Logo: a dark tile with a plotted curve and its point, then the wordmark. */
export function BrandMark() {
  const t = useTranslations('nav');
  return (
    <Link
      href="/"
      aria-label={t('home')}
      className="flex items-center gap-3 rounded-md px-1 text-lg font-bold tracking-tight"
    >
      <span className="grid size-10 place-items-center rounded-md bg-ink shadow-card">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none">
          <path d="M3 3v16h16" stroke="var(--ink-muted)" strokeWidth="1.6" strokeLinecap="round" />
          <path
            d="M5 16.5C8 16 10 7 17 5.5"
            stroke="var(--ink-text)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="17" cy="5.5" r="2.2" fill="var(--accent)" />
        </svg>
      </span>
      <span className="whitespace-nowrap max-sm:sr-only">
        KNJ <span className="text-accent">LAB</span>
      </span>
    </Link>
  );
}
