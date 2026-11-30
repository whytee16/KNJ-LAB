import type { Locale } from '@knj/i18n';
import { useTranslations } from 'next-intl';

/**
 * Topic body shared by the public page and the studio preview. All `…Html` props must come from
 * renderMarkdown() / renderTopicParts() (sanitized, KaTeX applied).
 */
export function TopicContent({
  lang,
  title,
  summaryHtml,
  objectivesHtml,
  theoryHtml,
  mistakesHtml,
  headingLevel = 2,
}: {
  lang: Locale;
  title: string;
  summaryHtml: string;
  objectivesHtml: string[];
  theoryHtml: string;
  mistakesHtml: string[];
  headingLevel?: 1 | 2;
}) {
  const t = useTranslations('topic');
  const Title = headingLevel === 1 ? 'h1' : 'h2';
  const Sub = headingLevel === 1 ? 'h2' : 'h3';
  return (
    <article lang={lang === 'kk' ? 'kk-KZ' : 'ru-KZ'} className="flex max-w-3xl flex-col gap-8">
      <header className="flex flex-col gap-3">
        <Title className="type-h1">{title}</Title>
        {summaryHtml ? (
          <p
            className="text-lg text-text-muted"
            dangerouslySetInnerHTML={{ __html: summaryHtml }}
          />
        ) : null}
      </header>
      {objectivesHtml.length ? (
        <section className="rounded-lg border border-border bg-surface p-5">
          <Sub className="mb-3 text-lg font-semibold">{t('objectives')}</Sub>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {objectivesHtml.map((o, i) => (
              <li key={i} dangerouslySetInnerHTML={{ __html: o }} />
            ))}
          </ul>
        </section>
      ) : null}
      <section>
        <Sub className="sr-only">{t('theory')}</Sub>
        <div className="prose-topic" dangerouslySetInnerHTML={{ __html: theoryHtml }} />
      </section>
      {mistakesHtml.length ? (
        <section className="rounded-lg border border-warning/40 bg-warning/5 p-5">
          <Sub className="mb-3 text-lg font-semibold">{t('mistakes')}</Sub>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {mistakesHtml.map((m, i) => (
              <li key={i} dangerouslySetInnerHTML={{ __html: m }} />
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
