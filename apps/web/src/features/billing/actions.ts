'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { errorState, type FormState } from '@/features/forms/form-state';
import { localeOf } from '@/features/studio/guard';
import { env, supabaseEnv } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';
import { createUserClient } from '@/lib/supabase/server';
import { getCurrentUser, hasCurrentConsent } from '@/server/authz';
import { configuredProvider } from '@/server/payments/registry';
import { hit } from '@/server/rate-limit';
import { clientIp, hashIp } from '@/server/request';

const orderSchema = z.object({
  studentId: z.uuid(),
  planId: z.uuid(),
  method: z.enum(['manual', 'online']),
  offerVersion: z.string().min(1).max(32),
});

/** Creates an order. It opens nothing: a pass appears only after a confirmed payment. */
export async function createOrder(_prev: FormState, form: FormData): Promise<FormState> {
  const locale = localeOf(form);
  const user = await getCurrentUser();
  if (user?.role !== 'parent' || !(await hasCurrentConsent(user.id, 'pd_processing', locale)))
    return errorState('auth.errors.forbidden');
  if (form.get('offer') !== 'on') return errorState('billing.errors.offer');
  const parsed = orderSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return errorState('billing.errors.choose');
  if (!(await hit('order', `parent:${user.id}`))) return errorState('auth.errors.rateLimited');
  const { studentId, planId, method, offerVersion } = parsed.data;
  const provider = method === 'online' ? configuredProvider() : null;
  if (method === 'online' && !provider) return errorState('billing.errors.unavailable');

  const admin = createAdminClient();
  const { data: order, error } = await admin.rpc('create_order', {
    p_parent: user.id,
    p_student: studentId,
    p_plan: planId,
    p_method: provider?.code ?? 'manual',
    p_offer_version: offerVersion,
    p_ip_hash: hashIp(await clientIp(), supabaseEnv().ipHashSalt),
  });
  if (error || !order) {
    if (error?.code === '42501') return errorState('auth.errors.forbidden');
    // The offer, the price or the way to pay has changed since the page was opened.
    if (error?.code === '23514' || error?.code === 'P0002')
      return errorState('billing.errors.unavailable');
    return errorState('auth.errors.generic');
  }
  if (provider) {
    let redirectUrl: string;
    try {
      const payment = await provider.createPayment({
        orderId: order.id,
        orderNumber: order.number,
        amountKzt: order.amount_kzt,
        description: `KNJ LAB, №${order.number}`,
        returnUrl: `${env().APP_URL}/${locale}/parent/billing`,
        webhookUrl: `${env().APP_URL}/api/webhooks/payments/${provider.code}`,
        locale,
      });
      const { error: attachError } = await admin.rpc('attach_provider_payment', {
        p_order: order.id,
        p_payment: payment.providerPaymentId,
      });
      // Without the number the payment could not be reconciled: do not send the parent to pay.
      if (attachError) throw new Error('attach failed');
      redirectUrl = payment.redirectUrl;
    } catch (e) {
      console.error(`payment create failed: ${e instanceof Error ? e.name : 'unknown error'}`);
      return errorState('billing.errors.provider');
    }
    redirect(redirectUrl);
  }
  revalidatePath(`/${locale}/parent/billing`);
  return { status: 'success', messageKey: 'billing.ordered' };
}

export async function cancelOrder(_prev: FormState, form: FormData): Promise<FormState> {
  const id = z.uuid().safeParse(form.get('orderId'));
  const user = await getCurrentUser();
  if (user?.role !== 'parent' || !id.success) return errorState('auth.errors.forbidden');
  const { error } = await (await createUserClient()).rpc('cancel_order', { p_order: id.data });
  if (error) return errorState('billing.errors.changed');
  revalidatePath('/[locale]/parent/billing', 'page');
  return { status: 'success', messageKey: 'billing.canceled' };
}

export async function requestRefund(_prev: FormState, form: FormData): Promise<FormState> {
  const id = z.uuid().safeParse(form.get('orderId'));
  const reason = String(form.get('reason') ?? '').trim();
  const user = await getCurrentUser();
  if (user?.role !== 'parent' || !id.success) return errorState('auth.errors.forbidden');
  if (reason.length < 3 || reason.length > 1000) return errorState('billing.errors.reason');
  const { error } = await (
    await createUserClient()
  ).rpc('request_refund', { p_order: id.data, p_reason: reason });
  // 23505: the request is already open — for the parent that is the same outcome.
  if (error && error.code !== '23505') return errorState('billing.errors.changed');
  revalidatePath('/[locale]/parent/billing', 'page');
  return { status: 'success', messageKey: 'billing.refundRequested' };
}
