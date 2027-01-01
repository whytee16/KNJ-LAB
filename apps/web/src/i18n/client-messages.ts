import type messages from '@knj/i18n/messages/ru.json';
import { camelCode } from '@/features/labs/units';

type Messages = typeof messages;

/**
 * Texts sent to the browser. Server components read all messages; client components get only what
 * the provider above them carries, and every byte of it is part of the page. The lab texts alone
 * are two thirds of the file, so they go only to the lab that needs them, and the studio texts
 * only to the studio. A new client component must use a namespace its provider has
 * (client-messages.test.ts checks this).
 */

/** Read by server components only. */
export const SERVER_ONLY = ['mail', 'faq', 'features', 'hero', 'pricing', 'meta'] as const;

/** Every page: all but the lab and studio texts (of those, the theme switch and the menu). */
export function coreMessages(all: Messages) {
  const { labs, studio, ...rest } = all;
  const core: Partial<typeof rest> = { ...rest };
  for (const key of SERVER_ONLY) delete core[key];
  return { ...core, labs: { theme: labs.theme }, studio: { nav: studio.nav } };
}

/** The studio: its own texts in full. */
export function studioMessages(all: Messages) {
  return { ...coreMessages(all), studio: all.studio };
}

/** Parts of `labs.kit` shared by every kit lab; the other keys belong to one lab each. */
const KIT_SHARED = [
  'mode',
  'task',
  'issueKind',
  'issue',
  'mistake',
  'units',
  'chart',
  'time',
  'instrument',
  'table',
  'save',
] as const;

/** Kit labs whose message key is not their code. */
const KIT_KEY: Record<string, string> = { 'spring-oscillator': 'oscillator', 'gas-laws': 'gas' };

const kitMessageKey = (code: string) => KIT_KEY[code] ?? camelCode(code);

/** Labs whose view reuses parts of another lab: the kit texts those parts need. */
const KIT_EXTRA: Record<string, string[]> = { circuit: ['board'], planimetry: ['geometry'] };

const pick = (from: object, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(from).filter(([k]) => keys.includes(k)));

/** One lab page: the common lab texts and those of this lab. */
export function labMessages(all: Messages, code: string) {
  const { models, kit, ...common } = all.labs;
  const model = camelCode(code);
  return {
    ...coreMessages(all),
    labs: {
      ...common,
      ...(model in models
        ? { models: pick(models, [model]), kit: pick(kit, KIT_EXTRA[code] ?? []) }
        : { kit: pick(kit, [...KIT_SHARED, kitMessageKey(code), ...(KIT_EXTRA[code] ?? [])]) }),
    },
  };
}
