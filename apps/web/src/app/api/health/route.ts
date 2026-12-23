import { isSupabaseConfigured } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const answer = (ok: boolean) =>
  Response.json(
    { status: ok ? 'ok' : 'unavailable' },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );

/** `/api/health` — the process is alive; `/api/health?ready` — it also reaches the database. */
export async function GET(req: Request): Promise<Response> {
  if (!new URL(req.url).searchParams.has('ready')) return answer(true);
  if (!isSupabaseConfigured()) return answer(false);
  try {
    const { error } = await createAdminClient()
      .from('subjects')
      .select('code', { head: true, count: 'exact' });
    return answer(!error);
  } catch {
    return answer(false);
  }
}
