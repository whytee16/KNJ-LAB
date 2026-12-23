import type { Locale } from '@knj/i18n';

const tag = (locale: Locale) => (locale === 'kk' ? 'kk-KZ' : 'ru-RU');

export const money = (kzt: number, locale: Locale): string =>
  `${new Intl.NumberFormat(tag(locale)).format(kzt)} ₸`;

export const dateOf = (iso: string, locale: Locale): string =>
  new Intl.DateTimeFormat(tag(locale), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Almaty',
  }).format(new Date(iso));
