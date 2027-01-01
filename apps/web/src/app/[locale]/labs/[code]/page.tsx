// Monospaced instrument face for numbers in the lab workbench (self-hosted, OFL).
import '@fontsource-variable/jetbrains-mono';
// Serif face of lab titles (owner's lab references, 17.12.2026; self-hosted, OFL).
import '@fontsource-variable/noto-serif-display';
import { parseState } from '@knj/lab-kit';
import { labModel, parseParams } from '@knj/physics';
import { Alert, Badge, buttonVariants, Container } from '@knj/ui';
import { GameHints, GameInstructions, GameNavigation, LabIntro } from '@knj/ui/game';
import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { labAccess } from '@/features/labs/access';
import { KitLabView } from '@/features/labs/kit/kit-view';
import { kitLab } from '@/features/labs/kit/registry';
import { loadLabTask, type LabTask } from '@/features/labs/kit/task';
import { LabQuestionsBlock } from '@/features/labs/lab-questions';
import { LabView } from '@/features/labs/lab-view';
import { getLab } from '@/features/labs/queries';
import { PublicShell } from '@/features/shell/public-shell';
import { pageLocale } from '@/features/shell/page-locale';
import { labMessages } from '@/i18n/client-messages';
import { Link } from '@/i18n/navigation';
import { isSupabaseConfigured } from '@/lib/env';
import { createUserClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/server/authz';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/labs/[code]'>): Promise<Metadata> {
  const { locale, code } = await params;
  const lab = await getLab(code, locale === 'kk' ? 'kk' : 'ru');
  return lab ? { title: lab.title, description: lab.goal || undefined } : {};
}

export default async function LabPage({
  params,
  searchParams,
}: PageProps<'/[locale]/labs/[code]'>) {
  const locale = await pageLocale(params);
  const { code } = await params;
  const model = labModel(code);
  // Labs of the specification (ADR-0017): a scene state instead of flat parameters.
  const kit = model ? null : kitLab(code);
  const [lab, user] = await Promise.all([
    model || kit ? getLab(code, locale) : null,
    isSupabaseConfigured() ? getCurrentUser() : null,
  ]);
  if ((!model && !kit) || !lab) notFound();
  const t = await getTranslations('labs');
  const s = await getTranslations('studio.subjects');
  const all = await getTranslations();
  const access = await labAccess(lab, user);

  let initial = lab.defaultParams;
  let kitInitial: object | null = kit ? parseState(kit, lab.defaultState) : null;
  let task: LabTask | null = null;
  if (access.student && user) {
    const supabase = await createUserClient();
    const { data: last } = await supabase
      .from('lab_sessions')
      .select('params')
      .eq('lab_id', lab.id)
      .eq('student_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last && model) initial = parseParams(model, last.params);
    if (last && kit) kitInitial = parseState(kit, last.params);
    // «Проверить в лаборатории»: the task's numbers are read from the student's own task instance.
    const taskId = (await searchParams).task;
    if (kit && typeof taskId === 'string') task = await loadLabTask(taskId, user.id, code);
  }

  const header = (
    <LabIntro
      back={
        <Link
          href="/labs"
          className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-sm text-text-muted transition-colors duration-150 hover:text-text"
          data-testid="lab-back"
        >
          <ArrowLeft aria-hidden="true" size={16} />
          {t('toCatalog')}
        </Link>
      }
      subject={s(lab.subject as 'physics')}
      meta={
        <>
          <span>{t('fromGrade', { grade: lab.grade })}</span>
          <Badge tone={lab.isFreeDemo ? 'geometry' : 'accent'}>
            {lab.isFreeDemo ? t('freeDemo') : t('withPass')}
          </Badge>
        </>
      }
      title={lab.title}
      description={lab.goal || undefined}
      theory={{ href: '#lab-instructions', label: t('theory') }}
    />
  );

  const below = (
    <>
      {lab.status !== 'published' ? <Alert tone="warning">{t('draftPreview')}</Alert> : null}
      {lab.locale !== locale ? <Alert tone="info">{t('fallback')}</Alert> : null}
      <GameInstructions
        title={t('instructions')}
        goalLabel={t('goal')}
        goal={lab.goal}
        stepsLabel={t('steps')}
        steps={lab.steps}
        assumptionsLabel={t('assumptionsTitle')}
        assumptions={(model ?? kit)!.assumptions.map((key) => all(key as 'labs.title'))}
      />
      <GameHints title={t('hint')} hints={lab.hints} />
    </>
  );
  const navigation = (
    <GameNavigation>
      {lab.topics.map((topic) => (
        <Link
          key={topic.slug}
          href={`/topics/${topic.slug}`}
          className={buttonVariants({ variant: 'secondary', size: 'sm' })}
        >
          {t('toTopic', { title: topic.title })}
        </Link>
      ))}
      <Link href="/labs" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
        {t('toCatalog')}
      </Link>
    </GameNavigation>
  );

  return (
    <PublicShell>
      <Container className="max-w-[1480px] py-6 md:py-8">
        <NextIntlClientProvider messages={labMessages(await getMessages(), code)}>
          {access.open && kit ? (
            <KitLabView
              code={code}
              header={header}
              initial={kitInitial!}
              canSave={access.student}
              task={task}
            >
              {below}
              <LabQuestionsBlock lab={lab} user={user} access={access} locale={locale} />
              {navigation}
            </KitLabView>
          ) : access.open ? (
            <LabView
              code={code}
              locale={locale}
              header={header}
              defaults={lab.defaultParams}
              initial={initial}
              canSave={access.student}
            >
              {below}
              <LabQuestionsBlock lab={lab} user={user} access={access} locale={locale} />
              {navigation}
            </LabView>
          ) : (
            <div className="flex flex-col gap-8">
              {header}
              <Alert tone="info" data-testid="lab-locked">
                <p className="font-semibold">{t('lockedTitle')}</p>
                <p className="mt-1">{t('lockedText')}</p>
              </Alert>
              {below}
              {navigation}
            </div>
          )}
        </NextIntlClientProvider>
      </Container>
    </PublicShell>
  );
}
