import 'server-only';
import type { Locale } from '@knj/i18n';
import { getTranslations } from 'next-intl/server';
import { createTransport } from 'nodemailer';
import { env } from '@/lib/env';

export type MailKind = 'report' | 'passSoon' | 'passLastDay';

/** E-mail is optional: without SMTP settings reports are still in the cabinet. */
export const mailConfigured = (): boolean => Boolean(env().SMTP_HOST && env().MAIL_FROM);

/**
 * Plain-text notice with a link. No names, numbers or topics: a mail service is a third party,
 * and pupils' data stays on our server (SECURITY.md).
 */
export async function sendNotice(
  to: string,
  kind: MailKind,
  locale: Locale,
  path: string,
): Promise<void> {
  const e = env();
  const t = await getTranslations({ locale, namespace: 'mail' });
  const url = new URL(`/${locale}${path}`, e.APP_URL).toString();
  const transport = createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_PORT === 465,
    // Outside local development the connection must be encrypted.
    requireTLS: e.SMTP_PORT !== 465 && e.SMTP_USER !== undefined,
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined,
  });
  await transport.sendMail({
    from: e.MAIL_FROM,
    to,
    subject: t(`${kind}.subject`),
    text: `${t(`${kind}.text`)}\n\n${url}\n\n${t('footer')}\n`,
  });
}
