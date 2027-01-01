import { DIFFICULTIES, type Difficulty } from '@knj/task-engine';
import { Alert, Container } from '@knj/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getTopicPage } from '@/features/content/queries';
import { TopicContent } from '@/features/content/topic-content';
import { TopicExamples } from '@/features/content/topic-examples';
import { TopicProvenance } from '@/features/content/topic-provenance';
import { TopicLabs } from '@/features/labs/topic-labs';
import { TopicMastery } from '@/features/progress/topic-mastery';
import { getCurrentUser } from '@/server/authz';
import { isSupabaseConfigured } from '@/lib/env';
import { PracticeBlock } from '@/features/practice/practice-block';
import { TopicTests } from '@/features/tests/topic-tests';
import { isStaffPreview } from '@/features/preview/server';
import { TopicTasksPreview } from '@/features/preview/topic-tasks-preview';
import { PublicShell } from '@/features/shell/public-shell';
import { pageLocale } from '@/features/shell/page-locale';
import { Link } from '@/i18n/navigation';
import { renderMarkdown, renderTopicParts } from '@/lib/content/markdown';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/topics/[slug]'>): Promise<Metadata> {
  const { locale, slug } = await params;
  const topic = await getTopicPage(slug, locale === 'kk' ? 'kk' : 'ru');
  return topic ? { title: topic.title, description: topic.summary || undefined } : {};
}

export default async function TopicPage({
  params,
  searchParams,
}: PageProps<'/[locale]/topics/[slug]'>) {
  const locale = await pageLocale(params);
  const { slug } = await params;
  const levelParam = String((await searchParams).level ?? '');
  const level = (DIFFICULTIES as readonly string[]).includes(levelParam)
    ? (levelParam as Difficulty)
    : undefined;
  const [staff, published] = await Promise.all([isStaffPreview(), getTopicPage(slug, locale)]);
  const topic = published ?? (staff ? await getTopicPage(slug, locale, { staff }) : null);
  if (!topic) notFound();
  const student = isSupabaseConfigured() && (await getCurrentUser())?.role === 'student';
  const t = await getTranslations('topic');
  const pv = await getTranslations('preview');
  const learn = await getTranslations('learn');
  const s = await getTranslations('studio.subjects');
  const { html } = await renderMarkdown(topic.theory);
  const parts = await renderTopicParts(topic);

  return (
    <PublicShell>
      <Container className="py-10 md:py-14">
        <nav
          aria-label={learn('breadcrumbs')}
          className="mb-6 flex flex-wrap gap-x-2 text-sm text-text-muted"
        >
          <Link href="/learn" className="underline underline-offset-4">
            {learn('title')}
          </Link>
          <span aria-hidden="true">/</span>
          {topic.placement ? (
            <>
              <Link
                href={`/learn/${topic.subject}/${topic.placement.grade}`}
                className="underline underline-offset-4"
              >
                {s(topic.subject)} · {learn('grade', { grade: topic.placement.grade })}
              </Link>
              <span aria-hidden="true">/</span>
              <span>
                {learn('quarter', { quarter: topic.placement.quarter })} · {topic.placement.section}
              </span>
            </>
          ) : (
            <span>{s(topic.subject)}</span>
          )}
        </nav>
        {topic.draft ? (
          <Alert tone="warning" className="mb-6 max-w-3xl">
            {pv('draftTopic')}
          </Alert>
        ) : null}
        {topic.locale !== locale ? (
          <Alert tone="info" className="mb-6 max-w-3xl">
            {t('fallback')}
          </Alert>
        ) : null}
        <TopicContent
          lang={topic.locale}
          title={topic.title}
          {...parts}
          theoryHtml={html}
          headingLevel={1}
        />
        {topic.draft ? null : (
          <TopicProvenance
            source={topic.source}
            checkedAt={topic.checkedAt}
            checkedMethod={topic.checkedMethod}
          />
        )}
        <TopicExamples topicId={topic.id} locale={locale} includeDrafts={staff} />
        <TopicLabs topicId={topic.id} locale={locale} />
        {staff ? (
          <TopicTasksPreview topicId={topic.id} slug={topic.slug} locale={locale} level={level} />
        ) : (
          <PracticeBlock topicId={topic.id} slug={topic.slug} locale={locale} level={level} />
        )}
        <TopicTests topicId={topic.id} locale={locale} />
        {student ? <TopicMastery topicId={topic.id} /> : null}
      </Container>
    </PublicShell>
  );
}
