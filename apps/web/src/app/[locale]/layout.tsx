import '@fontsource-variable/inter';
import 'katex/dist/katex.min.css';
import '../globals.css';

import { localeTags } from '@knj/i18n';
import type { Metadata, Viewport } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { routing } from '@/i18n/routing';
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

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Always light (owner decision 09.12.2026), see DESIGN_SYSTEM.md §1.
  themeColor: '#faf6ef',
  colorScheme: 'light',
};

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  // Strict CSP uses a per-request nonce (proxy.ts), so every page must render per request:
  // a statically prerendered page would carry scripts without the nonce.
  await connection();
  // The student's lab theme (light / dark studio), one setting for every lab.
  const labTheme = parseLabTheme((await cookies()).get(LAB_THEME_COOKIE)?.value);

  return (
    <html lang={localeTags[locale]} data-lab-theme={labTheme}>
      <body className="min-h-dvh antialiased">
        <NextIntlClientProvider>{children as ReactNode}</NextIntlClientProvider>
      </body>
    </html>
  );
}
