import { applyEvent } from '@/server/payments/apply';
import { processWebhook } from '@/server/payments/process';
import { configuredProvider } from '@/server/payments/registry';

export const dynamic = 'force-dynamic';

/** Payment events. The only way (besides an admin) a pass can be opened. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ provider: string }> },
): Promise<Response> {
  const provider = configuredProvider();
  if (!provider || provider.code !== (await params).provider)
    return new Response(null, { status: 404 });
  const { status } = await processWebhook(
    provider,
    { headers: req.headers, rawBody: await req.text() },
    applyEvent,
  );
  return new Response(null, { status });
}
