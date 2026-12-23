import { createHmac, timingSafeEqual } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { processWebhook, reconcile, type ApplyEvent } from './process';
import type { PaymentProvider, VerifiedEvent } from './provider';

/** Test-only provider: signs the raw body with HMAC, as real ones do. */
const secret = 'test-secret';
const sign = (body: string) => createHmac('sha256', secret).update(body).digest('hex');
const fake = (over: Partial<PaymentProvider> = {}): PaymentProvider => ({
  code: 'testpay',
  createPayment: async (o) => ({
    providerPaymentId: `p-${o.orderNumber}`,
    redirectUrl: 'https://pay.test',
  }),
  verifyWebhook: async ({ headers, rawBody }) => {
    const given = Buffer.from(headers.get('x-signature') ?? '');
    const want = Buffer.from(sign(rawBody));
    if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
    return JSON.parse(rawBody) as VerifiedEvent;
  },
  fetchStatus: async () => ({ status: 'succeeded', amountKzt: 1990 }),
  ...over,
});
const event: VerifiedEvent = {
  eventId: 'e1',
  orderId: 'o1',
  providerPaymentId: 'p1',
  status: 'succeeded',
  amountKzt: 1990,
};
const body = JSON.stringify(event);

describe('processWebhook', () => {
  it('applies a signed event', async () => {
    const apply = vi.fn<ApplyEvent>(async () => 'applied');
    const headers = new Headers({ 'x-signature': sign(body) });
    expect(await processWebhook(fake(), { headers, rawBody: body }, apply)).toEqual({
      status: 200,
      result: 'applied',
    });
    expect(apply).toHaveBeenCalledWith('testpay', event);
  });
  it('refuses a wrong or missing signature and never reaches the database', async () => {
    const apply = vi.fn<ApplyEvent>(async () => 'applied');
    const forged = body.replace('1990', '1');
    for (const headers of [new Headers(), new Headers({ 'x-signature': sign(body) })]) {
      expect(await processWebhook(fake(), { headers, rawBody: forged }, apply)).toEqual({
        status: 401,
      });
    }
    expect(apply).not.toHaveBeenCalled();
  });
  it('answers 200 to duplicates and lets database errors through (the provider will retry)', async () => {
    const req = { headers: new Headers({ 'x-signature': sign(body) }), rawBody: body };
    expect((await processWebhook(fake(), req, async () => 'duplicate')).status).toBe(200);
    await expect(
      processWebhook(fake(), req, async () => {
        throw new Error('db');
      }),
    ).rejects.toThrow('db');
  });
});

describe('reconcile', () => {
  it('applies finished payments, skips waiting ones and survives a failure', async () => {
    const provider = fake({
      fetchStatus: async (id) => {
        if (id === 'broken') throw new Error('timeout');
        return { status: id === 'waiting' ? 'pending' : 'succeeded', amountKzt: 990 };
      },
    });
    const apply = vi.fn<ApplyEvent>(async () => 'applied');
    const orders = ['broken', 'waiting', 'done'].map((p) => ({
      id: `o-${p}`,
      provider_payment_id: p,
    }));
    expect(await reconcile(provider, orders, apply)).toEqual({ applied: 1, failed: 1 });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]![1]).toMatchObject({
      orderId: 'o-done',
      eventId: 'reconcile:done:succeeded',
    });
  });
});
