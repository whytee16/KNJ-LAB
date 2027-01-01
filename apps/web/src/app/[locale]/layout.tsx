import '@fontsource-variable/inter';
import 'katex/dist/katex.min.css';
import '../globals.css';

import { localeTags } from '@knj/i18n';
import type { Metadata, Viewport } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { routing } from '@/i18n/routing';
import { coreMessages } from '@/i18n/client-messages';
import { NavProgress } from '@/features/navigation/nav-progress';
import { LAB_THEME_COOKIE, parseLabTheme } from '@/features/labs/lab-theme-cookie';
import { env } from '@/lib/env';

export async function generateMetadata({ params }: LayoutProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    metadataBase: new URL(env().APP_URL),
    title: t('title'),
    description: t('description'),
    alternates: {
      languages: Object.fromEntries(routing.locales.map((l) => [localeTags[l], `/${l}`])),
    },
  };
}

// The browser chrome follows the student's theme (owner decision 14.12.2026), DESIGN_SYSTEM.md §1.
// Without a choice everything is light, also on a device in dark mode (owner decision 09.12.2026).
export async function generateViewport(): Promise<Viewport> {
  const dark = parseLabTheme((await cookies()).get(LAB_THEME_COOKIE)?.value) === 'dark';
  return {
    width: 'device-width',
    initialScale: 1,
    themeColor: dark ? '#14120f' : '#f5efe5',
    colorScheme: dark ? 'dark' : 'light',
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  // Strict CSP uses a per-request nonce (proxy.ts), so every page must render per request:
  // a statically prerendered page would carry scripts without the nonce.
  await connection();
  // The student's theme: one setting for the whole platform, labs included; light until chosen.
  const theme = parseLabTheme((await cookies()).get(LAB_THEME_COOKIE)?.value);

  return (
    <html lang={localeTags[locale]} data-lab-theme={theme}>
      <body className="min-h-dvh antialiased">
        <Suspense>
          <NavProgress />
        </Suspense>
        <NextIntlClientProvider messages={coreMessages(await getMessages())}>
          {children as ReactNode}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
