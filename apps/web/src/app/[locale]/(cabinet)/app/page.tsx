import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { isSubject, pickLocale } from '@/features/content/queries';
import { studentProgress, topicTitles } from '@/features/progress/queries';
import { StudentDashboard } from '@/features/student/student-dashboard';
import { recentResults } from '@/features/tests/queries';
import { pageLocale } from '@/features/shell/page-locale';
import { createUserClient } from '@/lib/supabase/server';
import { requireUser } from '@/server/authz';

export async function generateMetadata({ params }: PageProps<'/[locale]/app'>): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as 'ru', namespace: 'student' });
  return { title: t('title'), robots: { index: false } };
}

export default async function StudentPage({ params }: PageProps<'/[locale]/app'>) {
  const locale = await pageLocale(params);
  const user = await requireUser(locale, { roles: ['student'], next: `/${locale}/app` });
  const supabase = await createUserClient();
  const [
    { data: runRows, count: activeRuns },
    results,
    { data: labRows },
    { data: student },
    progress,
  ] = await Promise.all([
    supabase
      .from('trainer_runs')
      .select(
        'id, difficulty, solved, target, topics(slug, subject_code, topic_contents(locale, title))',
        { count: 'exact' },
      )
      .eq('student_id', user.id)
      .eq('status', 'active')
      .order('last_activity_at', { ascending: false })
      .limit(4),
    recentResults(user.id, locale),
    supabase
      .from('lab_sessions')
      .select('id, lab_id, updated_at, labs(code, status, lab_translations(locale, title))')
      .eq('student_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(20),
    supabase.from('student_profiles').select('username, grade').eq('profile_id', user.id).single(),
    studentProgress(user.id),
  ]);
  const titles = await topicTitles(
    progress.month.weak.map((w) => w.topic),
    locale,
  );
  // Latest session per lab ("continue" opens the lab with the saved parameters).
  const seen = new Set<string>();
  const labs = (labRows ?? [])
    .filter((r) => r.labs?.status === 'published' && !seen.has(r.lab_id) && seen.add(r.lab_id))
    .slice(0, 3)
    .map((r) => ({
      id: r.id,
      code: r.labs!.code,
      title: pickLocale(r.labs!.lab_translations, locale)?.title ?? r.labs!.code,
    }));
  const runs = (runRows ?? []).flatMap((r) =>
    r.topics
      ? [
          {
            id: r.id,
            slug: r.topics.slug,
            level: r.difficulty,
            solved: r.solved,
            target: r.target,
            title: pickLocale(r.topics.topic_contents, locale)?.title ?? r.topics.slug,
            subject: isSubject(r.topics.subject_code) ? r.topics.subject_code : null,
          },
        ]
      : [],
  );

  return (
    <StudentDashboard
      locale={locale}
      name={user.displayName}
      studentId={user.id}
      student={student}
      activeRuns={activeRuns ?? runs.length}
      runs={runs}
      labs={labs}
      results={results.slice(0, 4)}
      today={new Date()}
      progress={progress}
      titles={titles}
    />
  );
}
