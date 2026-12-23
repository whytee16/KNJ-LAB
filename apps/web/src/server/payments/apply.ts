import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import type { ApplyEvent, ApplyResult } from './process';

export const applyEvent: ApplyEvent = async (provider, e) => {
  const { data, error } = await createAdminClient().rpc('apply_payment_event', {
    p_provider: provider,
    p_event_id: e.eventId,
    p_order: e.orderId,
    p_payment: e.providerPaymentId,
    p_status: e.status,
    p_amount: e.amountKzt,
  });
  if (error) throw new Error(`payment event failed: ${error.message}`);
  // Alerts watch for this line: money came, but not the expected amount.
  if (data === 'mismatch') console.error(`payment mismatch: order ${e.orderId}`);
  return data as ApplyResult;
};
