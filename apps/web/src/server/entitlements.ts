import 'server-only';
import { FREE_DIFFICULTY, type Difficulty } from '@knj/task-engine';
import { createAdminClient } from '@/lib/supabase/admin';

/** Active pass of a student (latest end), or null. The DB re-checks this on every paid task. */
export async function activePass(studentId: string): Promise<{ endsAt: string } | null> {
  const now = new Date().toISOString();
  const { data, error } = await createAdminClient()
    .from('entitlements')
    .select('ends_at')
    .eq('student_id', studentId)
    .is('revoked_at', null)
    .lte('starts_at', now)
    .gt('ends_at', now)
    .order('ends_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(`entitlement query failed: ${error.message}`);
  return data?.[0] ? { endsAt: data[0].ends_at } : null;
}

/** Tests a student without a pass can still start today (Almaty day); null = no limit. */
export async function freeTestsLeft(studentId: string): Promise<number | null> {
  if (await activePass(studentId)) return null;
  const admin = createAdminClient();
  // Kazakhstan has one time zone, UTC+5, without daylight saving time.
  const day = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  const [{ data: settings }, { count, error }] = await Promise.all([
    admin.from('billing_settings').select('free_tests_per_day').single(),
    admin
      .from('attempts')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', studentId)
      .eq('kind', 'test')
      .gte('started_at', `${day}T00:00:00+05:00`),
  ]);
  if (error) throw new Error(`test count failed: ${error.message}`);
  return Math.max(0, (settings?.free_tests_per_day ?? 0) - (count ?? 0));
}

export async function canUseLevel(studentId: string, difficulty: Difficulty): Promise<boolean> {
  return difficulty === FREE_DIFFICULTY || (await activePass(studentId)) !== null;
}
