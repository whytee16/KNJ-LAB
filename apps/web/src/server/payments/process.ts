import type { PaymentProvider, VerifiedEvent } from './provider';

export type ApplyResult = 'applied' | 'duplicate' | 'ignored' | 'mismatch';
/** Applies a verified event in the database (`apply_payment_event`), exactly once per event id. */
export type ApplyEvent = (provider: string, event: VerifiedEvent) => Promise<ApplyResult>;

/**
 * Webhook → HTTP status. 401 for a wrong signature; 200 for everything the database has seen,
 * including duplicates, so the provider stops repeating; an exception becomes 500 and the
 * provider tries again.
 */
export async function processWebhook(
  provider: PaymentProvider,
  req: { headers: Headers; rawBody: string },
  apply: ApplyEvent,
): Promise<{ status: 200 | 401; result?: ApplyResult }> {
  const event = await provider.verifyWebhook(req);
  if (!event) return { status: 401 };
  return { status: 200, result: await apply(provider.code, event) };
}

export interface OpenOrder {
  id: string;
  provider_payment_id: string;
}

/** Asks the provider about orders that are still waiting; one failure does not stop the rest. */
export async function reconcile(
  provider: PaymentProvider,
  orders: OpenOrder[],
  apply: ApplyEvent,
): Promise<{ applied: number; failed: number }> {
  let applied = 0;
  let failed = 0;
  for (const o of orders) {
    try {
      const { status, amountKzt } = await provider.fetchStatus(o.provider_payment_id);
      if (status === 'pending') continue;
      const result = await apply(provider.code, {
        eventId: `reconcile:${o.provider_payment_id}:${status}`,
        orderId: o.id,
        providerPaymentId: o.provider_payment_id,
        status,
        amountKzt,
      });
      if (result === 'applied') applied += 1;
    } catch {
      failed += 1;
    }
  }
  return { applied, failed };
}
