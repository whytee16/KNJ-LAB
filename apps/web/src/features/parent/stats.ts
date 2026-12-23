import 'server-only';
import type { Locale } from '@knj/i18n';
import { studentProgress } from '@/features/progress/queries';
import { percent } from '@/features/progress/schema';
import { recentResults } from '@/features/tests/queries';
import { createUserClient } from '@/lib/supabase/server';

export interface ChildStats {
  solved: number;
  correctPercent: number;
  lastWeek: number;
  results: { id: string; title: string; score: number; max: number }[];
  labSessions: number;
  labMinutes: number;
}

/** Practice summary of a child, read as the parent (the database limits it to their own children). */
export async function childStats(studentId: string, locale: Locale): Promise<ChildStats> {
  const supabase = await createUserClient();
  const [progress, results, { data: labs }] = await Promise.all([
    studentProgress(studentId),
    recentResults(studentId, locale, 3),
    supabase.from('lab_sessions').select('duration_s').eq('student_id', studentId).limit(1000),
  ]);
  return {
    solved: progress.solved,
    correctPercent: percent(progress.correct, progress.solved),
    lastWeek: progress.week.solved,
    results,
    labSessions: labs?.length ?? 0,
    labMinutes: Math.round((labs ?? []).reduce((sum, l) => sum + l.duration_s, 0) / 60),
  };
}
