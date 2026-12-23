import { env } from '@/lib/env';
import { isCronRequest } from '@/server/cron-auth';
import { runDaily } from '@/server/daily';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Called by the scheduler once an hour (docs/deploy.md). Returns counters only. */
export async function GET(req: Request): Promise<Response> {
  if (!isCronRequest(req.headers.get('authorization'), env().CRON_SECRET))
    return new Response(null, { status: 404 });
  return Response.json(await runDaily(), { headers: { 'Cache-Control': 'no-store' } });
}
