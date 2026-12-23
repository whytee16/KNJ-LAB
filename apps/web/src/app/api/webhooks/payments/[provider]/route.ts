import { applyEvent } from '@/server/payments/apply';
import { processWebhook } from '@/server/payments/process';
import { configuredProvider } from '@/server/payments/registry';

export const dynamic = 'force-dynamic';

const MAX_BODY = 64 * 1024;

/** Payment events. The only way (besides an admin) a pass can be opened. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ provider: string }> },
): Promise<Response> {
  const provider = configuredProvider();
  if (!provider || provider.code !== (await params).provider)
    return new Response(null, { status: 404 });
  // A notice is a few kilobytes. The declared size is refused before the body is read.
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY)
    return new Response(null, { status: 413 });
  const rawBody = await req.text();
  if (rawBody.length > MAX_BODY) return new Response(null, { status: 413 });
  const { status } = await processWebhook(provider, { headers: req.headers, rawBody }, applyEvent);
  return new Response(null, { status });
}
