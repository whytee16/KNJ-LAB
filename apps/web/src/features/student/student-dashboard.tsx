import type { Locale } from '@knj/i18n';
import { cn, Progress, type Subject } from '@knj/ui';
import { ArrowRight, ArrowUpRight, FlaskConical, Plus } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { SUBJECTS } from '@/features/content/queries';
import { SubjectArt } from '@/features/content/subject-art';
import { PersonalCard } from '@/features/personal/personal-card';
import { ProgressSection } from '@/features/progress/progress-section';
import type { TopicTitles } from '@/features/progress/queries';
import type { StudentProgress } from '@/features/progress/schema';
import { Link } from '@/i18n/navigation';

export interface DashboardRun {
  id: string;
  slug: string;
  level: string;
  solved: number;
  target: number;
  title: string;
  subject: Subject | null;
}
export interface DashboardLab {
  id: string;
  code: string;
  title: string;
}
export interface DashboardResult {
  id: string;
  title: string;
  score: number;
  max: number;
}
export interface StudentDashboardProps {
  locale: Locale;
  name: string;
  studentId: string;
  student: { grade: number; username: string } | null;
  /** Exact number of active trainer runs (the list below is capped). */
  activeRuns: number;
  runs: DashboardRun[];
  labs: DashboardLab[];
  results: DashboardResult[];
  /** "Today" in the school's time zone; passed in so tests and previews are stable. */
  today: Date;
  progress: StudentProgress;
  /** Titles of the topics to repeat. */
  titles: TopicTitles;
}

const subjectTone: Record<Subject, { tint: string; text: string; bar: Subject }> = {
  algebra: { tint: 'bg-algebra/[0.09]', text: 'text-algebra', bar: 'algebra' },
  geometry: { tint: 'bg-geometry/[0.09]', text: 'text-geometry', bar: 'geometry' },
  physics: { tint: 'bg-physics/[0.09]', text: 'text-physics', bar: 'physics' },
};

/** Ring for the last test score (percent), drawn on the dark overview block. */
function ScoreRing({ pct }: { pct: number | null }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <svg aria-hidden="true" width="64" height="64" viewBox="0 0 64 64" className="shrink-0">
      <circle cx="32" cy="32" r={r} fill="none" stroke="var(--ink-line)" strokeWidth="7" />
      {pct !== null ? (
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${(c * pct) / 100} ${c}`}
          transform="rotate(-90 32 32)"
        />
      ) : null}
    </svg>
  );
}

export async function StudentDashboard({
  locale,
  name,
  studentId,
  student,
  activeRuns,
  runs,
  labs,
  results,
  today,
  progress,
  titles,
}: StudentDashboardProps) {
  const t = await getTranslations('student');
  const h = await getTranslations('studentHome');
  const s = await getTranslations('studio.subjects');
  const tag = locale === 'kk' ? 'kk-KZ' : 'ru-RU';
  const tz = 'Asia/Almaty';
  const day = new Intl.DateTimeFormat(tag, { day: 'numeric', timeZone: tz }).format(today);
  const weekday = new Intl.DateTimeFormat(tag, { weekday: 'long', timeZone: tz }).format(today);
  const month = new Intl.DateTimeFormat(tag, { month: 'long', timeZone: tz }).format(today);
  const last = results[0];
  const lastPct = last ? Math.round(last.max ? (100 * last.score) / last.max : 0) : null;

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pt-6 pb-14 md:px-6 md:pt-8">
      {/* Greeting */}
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="type-display">{t('greeting', { name })}</h1>
          <p className="mt-2 text-text-muted">{h('subtitle')}</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-3 rounded-full border border-border/70 bg-surface py-1.5 pr-5 pl-1.5 shadow-card">
            <span className="grid size-11 place-items-center rounded-full border border-border font-semibold font-num">
              {day}
            </span>
            <span className="flex flex-col leading-tight">
              <span className="text-sm font-semibold first-letter:uppercase">{weekday}</span>
              <span className="text-xs text-text-muted">{month}</span>
            </span>
          </div>
          <Link
            href="/learn"
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 font-semibold text-ink-text shadow-raised transition-colors duration-150 hover:bg-ink-raised"
          >
            <Plus aria-hidden="true" size={18} strokeWidth={2} />
            {h('chooseTopic')}
          </Link>
        </div>
      </div>

      {/* Overview: one dark block with real numbers only */}
      <section
        aria-labelledby="overview"
        className="mt-8 overflow-hidden rounded-xl bg-ink text-ink-text shadow-raised"
      >
        <h2 id="overview" className="sr-only">
          {h('overview')}
        </h2>
        <dl className="grid divide-ink-line sm:grid-cols-3 sm:divide-x">
          <div className="p-6 md:p-7">
            <dt className="text-sm text-ink-muted">{h('gradeLabel')}</dt>
            <dd className="mt-2 flex items-center justify-between gap-4">
              <span className="text-4xl font-bold tracking-tight font-num">
                {student ? student.grade : '—'}
              </span>
              {student ? (
                <span className="rounded-full border border-ink-line px-3 py-1 text-xs text-ink-muted">
                  {student.username}
                </span>
              ) : null}
            </dd>
          </div>
          <div className="p-6 md:p-7">
            <dt className="text-sm text-ink-muted">{h('activeRuns')}</dt>
            <dd className="mt-2 text-4xl font-bold tracking-tight font-num">{activeRuns}</dd>
          </div>
          <div className="p-6 md:p-7">
            <dt className="text-sm text-ink-muted">{h('lastTest')}</dt>
            <dd className="mt-2 flex items-center justify-between gap-4">
              <span className="min-w-0">
                {lastPct !== null ? (
                  <span className="text-4xl font-bold tracking-tight font-num">{lastPct}%</span>
                ) : (
                  <span className="text-lg font-semibold text-ink-muted">{h('noTestYet')}</span>
                )}
                {last ? (
                  <span className="mt-1 block truncate text-xs text-ink-muted">{last.title}</span>
                ) : null}
              </span>
              <ScoreRing pct={lastPct} />
            </dd>
          </div>
        </dl>
      </section>

      <PersonalCard studentId={studentId} locale={locale} />

      {/* Subjects */}
      {student ? (
        <section aria-labelledby="my-subjects" className="mt-12">
          <h2 id="my-subjects" className="type-h2">
            {t('subjects')}
          </h2>
          <p className="mt-1 text-sm text-text-muted">{t('next')}</p>
          <ul className="mt-5 grid gap-4 sm:grid-cols-3">
            {SUBJECTS.map((subject) => (
              <li key={subject}>
                <Link
                  href={`/learn/${subject}/${student.grade}`}
                  className="group block h-full rounded-lg border border-border/70 bg-surface p-2 shadow-card transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-raised"
                >
                  <span
                    className={cn(
                      'block rounded-md px-3 py-3',
                      subjectTone[subject].tint,
                      subjectTone[subject].text,
                    )}
                  >
                    <SubjectArt subject={subject} className="h-16 w-full sm:h-24" />
                  </span>
                  <span className="flex items-center justify-between gap-3 px-3 pt-4 pb-2">
                    <span className="flex flex-col">
                      <span className="text-lg font-bold tracking-tight">{s(subject)}</span>
                      <span className="text-sm text-text-muted">
                        {h('openSubject', { grade: student.grade })}
                      </span>
                    </span>
                    <span className="grid size-10 shrink-0 place-items-center rounded-full border border-border transition-colors duration-150 group-hover:border-text group-hover:bg-ink group-hover:text-ink-text">
                      <ArrowRight aria-hidden="true" size={18} strokeWidth={1.75} />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mt-12 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Trainers in progress */}
        <section aria-labelledby="my-runs" className="min-w-0">
          <h2 id="my-runs" className="type-h2">
            {t('runs')}
          </h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {runs.map((r) => {
              const tone = r.subject ? subjectTone[r.subject] : null;
              return (
                <li key={r.id}>
                  <Link
                    href={`/app/trainer/${r.slug}?level=${r.level}`}
                    className="flex h-full flex-col rounded-lg border border-border/70 bg-surface p-5 shadow-card transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-raised"
                  >
                    {r.subject ? (
                      <span
                        className={cn(
                          'self-start rounded-full px-3 py-1 text-xs font-medium',
                          tone?.tint,
                          tone?.text,
                        )}
                      >
                        {s(r.subject)}
                      </span>
                    ) : null}
                    <span className="mt-3 font-semibold text-balance">{r.title}</span>
                    <span className="mt-auto pt-5">
                      <span className="flex items-baseline justify-between text-sm">
                        <span className="text-text-muted">
                          {t('runProgress', { solved: r.solved, target: r.target })}
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold">
                          {h('continue')}
                          <ArrowRight aria-hidden="true" size={16} />
                        </span>
                      </span>
                      <Progress
                        className="mt-2"
                        label={r.title}
                        value={r.solved}
                        max={r.target}
                        tone={tone?.bar ?? 'accent'}
                      />
                    </span>
                  </Link>
                </li>
              );
            })}
            {runs.length < 2 ? (
              <li>
                <Link
                  href="/learn"
                  className="flex h-full min-h-44 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border p-5 text-center text-text-muted transition-colors duration-150 hover:border-text-muted hover:text-text"
                >
                  <Plus aria-hidden="true" size={28} strokeWidth={1.5} />
                  <span className="font-medium">{h('chooseTopic')}</span>
                  {runs.length === 0 ? <span className="text-sm">{t('noRuns')}</span> : null}
                </Link>
              </li>
            ) : null}
          </ul>
        </section>

        <div className="flex min-w-0 flex-col gap-6">
          {/* Labs */}
          <section
            aria-labelledby="my-labs"
            className="rounded-lg border border-border/70 bg-surface p-5 shadow-card"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="my-labs" className="text-lg font-semibold">
                {t('labs')}
              </h2>
              <Link href="/labs" className="text-sm text-text-muted hover:text-text">
                {t('allLabs')}
              </Link>
            </div>
            {labs.length ? (
              <ul className="mt-3 flex flex-col">
                {labs.map((l) => (
                  <li key={l.id}>
                    <Link
                      href={`/labs/${l.code}`}
                      className="-mx-2 flex min-h-14 items-center gap-3 rounded-md px-2 hover:bg-surface-muted"
                    >
                      <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-muted text-text">
                        <FlaskConical aria-hidden="true" size={18} strokeWidth={1.75} />
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-sm font-semibold">{l.title}</span>
                        <span className="text-xs text-text-muted">{t('continueLab')}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-text-muted">{t('noLabs')}</p>
            )}
          </section>

          {/* Recent tests */}
          <section
            aria-labelledby="my-results"
            className="rounded-lg border border-border/70 bg-surface p-5 shadow-card"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="my-results" className="text-lg font-semibold">
                {t('results')}
              </h2>
              <Link href="/app/tests" className="text-sm text-text-muted hover:text-text">
                {t('allTests')}
              </Link>
            </div>
            {results.length ? (
              <ul className="mt-3 flex flex-col">
                {results.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/app/results/${r.id}`}
                      className="-mx-2 flex min-h-12 items-center justify-between gap-3 rounded-md px-2 hover:bg-surface-muted"
                    >
                      <span className="truncate text-sm font-medium">{r.title}</span>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-muted px-2.5 py-0.5 text-sm font-semibold font-num">
                        {Math.round(r.max ? (100 * r.score) / r.max : 0)}%
                        <ArrowUpRight aria-hidden="true" size={14} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-text-muted">{t('noResults')}</p>
            )}
          </section>
        </div>
      </div>

      <ProgressSection progress={progress} titles={titles} locale={locale} />
    </div>
  );
}
