import type { Locale } from '@knj/i18n';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { SiteFooter } from '@/features/marketing/site-footer';
import { SiteHeader } from '@/features/marketing/site-header';
import { isSupabaseConfigured } from '@/lib/env';
import { getCurrentUser } from '@/server/authz';
import { AppShell } from './app-shell';

/** Public pages: the site header for guests, the cabinet layout for a signed-in reader. */
export async function PublicShell({ children }: { children: ReactNode }) {
  const user = isSupabaseConfigured() ? await getCurrentUser() : null;
  if (user) {
    return (
      <AppShell user={user} locale={(await getLocale()) as Locale}>
        {children}
      </AppShell>
    );
  }
  return (
    <>
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
    </>
  );
}
