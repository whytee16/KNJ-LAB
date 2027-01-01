import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { pageLocale } from '@/features/shell/page-locale';
import { studioMessages } from '@/i18n/client-messages';
import { requireStaff } from '@/server/authz';

/** Content studio: staff roles with a verified second factor only. */
export default async function StudioLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const locale = await pageLocale(params);
  const next = (await headers()).get('x-pathname') ?? `/${locale}/studio`;
  await requireStaff(locale, next);
  // Studio sections live in the cabinet sidebar (features/shell/nav-items.ts).
  return (
    <NextIntlClientProvider messages={studioMessages(await getMessages())}>
      {children}
    </NextIntlClientProvider>
  );
}
