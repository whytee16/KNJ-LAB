import { buttonVariants, cn, Container } from '@knj/ui';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { isSupabaseConfigured } from '@/lib/env';
import { getCurrentUser } from '@/server/authz';
import { dashboardPath } from '@/server/redirects';
import { LanguageSwitcher } from './language-switcher';
import { navItems } from './nav-items';
import { BrandMark } from '@/features/shell/brand-mark';

/** `landing` adds in-page section links; other public pages show only route links. */
export async function SiteHeader({ landing = false }: { landing?: boolean }) {
  const t = await getTranslations('nav');
  const locale = (await getLocale()) as 'ru' | 'kk';
  const user = isSupabaseConfigured() ? await getCurrentUser() : null;
  // Paths from dashboardPath include the locale; next-intl's Link adds it, so strip it here.
  const cabinet = user ? dashboardPath(user.role, locale).replace(`/${locale}`, '') : null;
  return (
    <header className="sticky top-0 z-40 pt-3">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        {t('skipToContent')}
      </a>
      <Container>
        <div className="flex h-16 items-center justify-between gap-4 rounded-full border border-border/70 bg-surface/85 pr-2 pl-3 shadow-card backdrop-blur">
          <BrandMark />

          <nav aria-label={t('menu')} className="hidden lg:block">
            <ul className="flex gap-1 text-sm font-medium text-text-muted">
              <li>
                <Link
                  href="/learn"
                  className="inline-flex min-h-10 items-center rounded-full px-3 transition-colors duration-150 hover:bg-surface-muted hover:text-text"
                >
                  {t('learn')}
                </Link>
              </li>
              <li>
                <Link
                  href="/labs"
                  className="inline-flex min-h-10 items-center rounded-full px-3 transition-colors duration-150 hover:bg-surface-muted hover:text-text"
                >
                  {t('labs')}
                </Link>
              </li>
              <li>
                <Link
                  href="/reference"
                  className="inline-flex min-h-10 items-center rounded-full px-3 transition-colors duration-150 hover:bg-surface-muted hover:text-text"
                >
                  {t('reference')}
                </Link>
              </li>
              {(landing ? navItems : []).map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className="inline-flex min-h-10 items-center rounded-full px-3 transition-colors duration-150 hover:bg-surface-muted hover:text-text"
                  >
                    {t(item.key)}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            {isSupabaseConfigured() ? (
              <Link
                href={cabinet ?? '/login'}
                className={cn(
                  buttonVariants({ variant: 'dark', size: 'sm' }),
                  'hidden min-h-11 px-5 sm:inline-flex',
                )}
              >
                {cabinet ? t('cabinet') : t('login')}
              </Link>
            ) : null}
            <details className="group relative lg:hidden">
              <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-full border border-border px-4 text-sm font-medium [&::-webkit-details-marker]:hidden">
                {t('menu')}
              </summary>
              <ul className="absolute right-0 mt-2 w-60 rounded-lg border border-border/70 bg-surface p-2 shadow-raised">
                {isSupabaseConfigured() ? (
                  <li className="sm:hidden">
                    <Link
                      href={cabinet ?? '/login'}
                      className="flex min-h-11 items-center rounded-md px-3 font-medium text-accent hover:bg-surface-muted"
                    >
                      {cabinet ? t('cabinet') : t('login')}
                    </Link>
                  </li>
                ) : null}
                {[
                  { href: '/learn', label: t('learn') },
                  { href: '/labs', label: t('labs') },
                  { href: '/reference', label: t('reference') },
                ].map((l) => (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      className="flex min-h-11 items-center rounded-md px-3 hover:bg-surface-muted"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
                {(landing ? navItems : []).map((item) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      className="flex min-h-11 items-center rounded-md px-3 hover:bg-surface-muted"
                    >
                      {t(item.key)}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </div>
      </Container>
    </header>
  );
}
