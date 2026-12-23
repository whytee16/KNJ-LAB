import 'server-only';
import type { Locale } from '@knj/i18n';
import { pickLocale } from '@/features/content/queries';
import { createAdminClient } from '@/lib/supabase/admin';
import { createUserClient } from '@/lib/supabase/server';
import {
  periodSchema,
  progressSchema,
  topicProgressSchema,
  type Period,
  type StudentProgress,
  type TopicProgress,
} from './schema';

/** Progress of a student. The database allows it to the student, their parent and admins only. */
export async function studentProgress(studentId: string): Promise<StudentProgress> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc('student_progress', { p_student: studentId });
  if (error) throw new Error(`progress query failed: ${error.message}`);
  return progressSchema.parse(data);
}

/** The signed-in student's way to mastery of one topic. */
export async function topicProgress(topicId: string): Promise<TopicProgress> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc('topic_progress', { p_topic: topicId });
  if (error) throw new Error(`topic progress query failed: ${error.message}`);
  return topicProgressSchema.parse(data);
}

export type TopicTitles = Record<string, { slug: string; title: string }>;

/** Titles of published topics by id (public content, unpublished ones are left out by RLS). */
export async function topicTitles(ids: string[], locale: Locale): Promise<TopicTitles> {
  const unique = [...new Set(ids)];
  if (!unique.length) return {};
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from('topics')
    .select('id, slug, topic_contents(locale, title)')
    .in('id', unique);
  if (error) throw new Error(`topic titles query failed: ${error.message}`);
  return Object.fromEntries(
    (data ?? []).flatMap((t) => {
      const title = pickLocale(t.topic_contents, locale)?.title;
      return title ? [[t.id, { slug: t.slug, title }]] : [];
    }),
  );
}

export interface ReportSummary {
  id: string;
  studentId: string;
  start: string;
  end: string;
  data: Period;
}

/** Stored 14-day reports of a child, newest first (RLS: the child's parents and admins). */
export async function childReports(studentId: string, limit = 12): Promise<ReportSummary[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from('parent_reports')
    .select('id, student_id, period_start, period_end, data')
    .eq('student_id', studentId)
    .order('period_start', { ascending: false })
    .limit(limit);
  if (error) throw new Error(`reports query failed: ${error.message}`);
  return (data ?? []).map(toReport);
}

export async function reportById(id: string): Promise<ReportSummary | null> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from('parent_reports')
    .select('id, student_id, period_start, period_end, data')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`report query failed: ${error.message}`);
  return data ? toReport(data) : null;
}

function toReport(r: {
  id: string;
  student_id: string;
  period_start: string;
  period_end: string;
  data: unknown;
}): ReportSummary {
  return {
    id: r.id,
    studentId: r.student_id,
    start: r.period_start,
    end: r.period_end,
    data: periodSchema.parse(r.data),
  };
}

/**
 * Confirms mastery and awards achievements after recorded answers. Progress is a derived fact:
 * a failure here must not lose the answer the student has just given, so it is only logged and
 * the next answer repeats the check.
 */
export async function refreshProgress(studentId: string, topicIds: string[]): Promise<void> {
  const { error } = await createAdminClient().rpc('refresh_progress', {
    p_student: studentId,
    p_topics: [...new Set(topicIds)],
  });
  if (error) console.error(`progress refresh failed: ${error.message}`);
}
