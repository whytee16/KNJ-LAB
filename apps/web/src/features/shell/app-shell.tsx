import type { Locale } from '@knj/i18n';
import { ArrowUpRight, Menu } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { SignOutButton } from '@/features/auth/sign-out-button';
import { LabThemeSetting } from '@/features/labs/lab-theme';
import { LanguageSwitcher } from '@/features/marketing/language-switcher';
import { Link } from '@/i18n/navigation';
import type { AppRole } from '@/server/redirects';
import { BrandMark } from './brand-mark';
import { SidebarNav } from './sidebar-nav';

export interface ShellUser {
  displayName: string;
  role: AppRole;
}

/**
 * Layout of the signed-in area (and of public pages for a signed-in reader): a sidebar with the
 * role's sections on wide screens, a top bar with language, the user and sign-out, and a menu
 * in the top bar on narrow screens.
 */
export async function AppShell({
  user,
  locale,
  children,
}: {
  user: ShellUser;
  locale: Locale;
  children: ReactNode;
}) {
  const t = await getTranslations('shell');
  const nav = await getTranslations('nav');
  const learner = user.role === 'student' || user.role === 'parent';
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        {nav('skipToContent')}
      </a>
      <aside className="hidden lg:block">
        <div className="sticky top-0 flex h-dvh flex-col py-4 pl-4">
          <div className="flex h-full flex-col rounded-xl border border-border/70 bg-sidebar px-3 py-5">
            <div className="px-1">
              <BrandMark />
            </div>
            <SidebarNav role={user.role} className="mt-8 flex-1 overflow-y-auto" />
            {learner ? (
              <Link
                href="/labs"
                className="group mt-4 block rounded-lg bg-ink p-4 text-ink-text shadow-raised"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 200 64"
                  className="h-12 w-full"
                  fill="none"
                  strokeLinecap="round"
                >
                  <path d="M4 58h192" stroke="var(--ink-line)" strokeWidth="1.5" />
                  <path
                    d="M8 58C48 2 112 2 152 58"
                    stroke="var(--ink-muted)"
                    strokeWidth="1.5"
                    strokeDasharray="3 5"
                  />
                  <circle cx="122" cy="22" r="5" fill="var(--accent)" />
                </svg>
                <span className="mt-3 block font-semibold">{t('labsCard.title')}</span>
                <span className="mt-1 block text-sm text-ink-muted">{t('labsCard.text')}</span>
                <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold">
                  {t('labsCard.cta')}
                  <ArrowUpRight
                    aria-hidden="true"
                    size={16}
                    className="transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  />
                </span>
              </Link>
            ) : null}
            <LabThemeSetting className="mt-4" />
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-40 bg-bg/85 backdrop-blur">
          <div className="mx-auto flex h-18 w-full max-w-[1200px] items-center justify-between gap-3 px-4 md:px-6">
            <div className="flex items-center gap-2 lg:hidden">
              <details className="group relative">
                <summary
                  aria-label={t('menu')}
                  className="grid size-11 cursor-pointer list-none place-items-center rounded-full border border-border bg-surface [&::-webkit-details-marker]:hidden"
                >
                  <Menu aria-hidden="true" size={20} strokeWidth={1.75} />
                </summary>
                <div className="absolute left-0 mt-2 w-72 rounded-lg border border-border/70 bg-sidebar p-3 shadow-raised">
                  <SidebarNav role={user.role} />
                  <LabThemeSetting className="mt-4 border-t border-border/70 pt-3" />
                </div>
              </details>
              <BrandMark />
            </div>
            <div className="ml-auto flex items-center gap-2">
              <LanguageSwitcher persist />
              <div className="hidden items-center gap-3 rounded-full border border-border/70 bg-surface py-1 pr-4 pl-1 shadow-card sm:flex">
                <span
                  aria-hidden="true"
                  className="grid size-9 place-items-center rounded-full bg-surface-muted text-sm font-semibold"
                >
                  {user.displayName.trim().charAt(0).toUpperCase() || '·'}
                </span>
                <span className="flex max-w-44 flex-col leading-tight">
                  <span className="truncate text-sm font-semibold">{user.displayName}</span>
                  <span className="truncate text-xs text-text-muted">
                    {t(`roles.${user.role}`)}
                  </span>
                </span>
              </div>
              <SignOutButton locale={locale} />
            </div>
          </div>
        </header>
        <main id="main" className="flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}
