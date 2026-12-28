import { runAutopublish } from '@knj/task-engine';
import { z } from 'zod';
import { env } from '@/lib/env';
import { autopublishDb } from '@/server/autopublish';
import { isCronRequest } from '@/server/cron-auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Checking the whole bank takes over a minute; what does not fit waits for the next hour. */
const BUDGET_MS = 120_000;

/**
 * Checks topics and publishes what passes (ADR-0022). Called by the scheduler once an hour, or
 * with `?topic=<id>` for one topic. Returns counters only.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronRequest(req.headers.get('authorization'), env().CRON_SECRET))
    return new Response(null, { status: 404 });
  const headers = { 'Cache-Control': 'no-store' };
  if (env().AUTOPUBLISH_DISABLED) return Response.json({ disabled: true }, { headers });
  const only = z.uuid().nullable().safeParse(new URL(req.url).searchParams.get('topic'));
  if (!only.success) return new Response(null, { status: 400 });
  const result = await runAutopublish(autopublishDb(), {
    budgetMs: BUDGET_MS,
    ...(only.data ? { only: only.data } : {}),
    onTopic: (id, o) => {
      if (o instanceof Error) console.error(`autopublish of topic ${id} failed: ${o.message}`);
    },
  });
  return Response.json(result, { headers });
}
