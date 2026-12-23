'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { errorState, readFields, type FormState } from '@/features/forms/form-state';
import { actingAdmin } from '@/features/studio/guard';
import { createUserClient } from '@/lib/supabase/server';

type DbError = { code: string } | null;

/** All rules are in the SQL functions (admin + second factor); here only input and messages. */
function outcome(error: DbError, ok: string, bad: string): FormState {
  if (error) {
    if (error.code === '42501') return errorState('auth.errors.forbidden');
    return errorState(
      ['23514', 'P0002', '23505'].includes(error.code) ? bad : 'auth.errors.generic',
    );
  }
  revalidatePath('/[locale]/studio/billing', 'page');
  return { status: 'success', messageKey: ok };
}

const amount = (raw: string): number | null | undefined => {
  const clean = raw.replace(/\s/g, '');
  if (clean === '') return null;
  const n = Number(clean);
  return Number.isInteger(n) && n >= 1 && n <= 10_000_000 ? n : undefined;
};

export async function savePlan(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await actingAdmin())) return errorState('auth.errors.forbidden');
  const price = amount(String(form.get('amount') ?? ''));
  const active = form.get('active') === 'on';
  const id = z.uuid().safeParse(form.get('planId'));
  if (!id.success || price === undefined || (active && price === null))
    return errorState('studio.billing.errors.price');
  const { error } = await (
    await createUserClient()
  ).rpc('save_plan', { p_plan: id.data, p_amount: price as number, p_active: active });
  return outcome(error, 'studio.billing.saved', 'studio.billing.errors.price');
}

export async function saveSettings(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await actingAdmin())) return errorState('auth.errors.forbidden');
  const { instructions, freeTests } = readFields(form, ['instructions', 'freeTests'] as const);
  const n = Number(freeTests);
  if (freeTests.trim() === '' || !Number.isInteger(n) || n < 0 || n > 100)
    return errorState('studio.billing.errors.freeTests');
  const { error } = await (
    await createUserClient()
  ).rpc('save_billing_settings', {
    p_manual: form.get('manual') === 'on',
    p_instructions: instructions.slice(0, 2000),
    p_free_tests: n,
  });
  return outcome(error, 'studio.billing.saved', 'studio.billing.errors.instructions');
}

export async function confirmOrder(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await actingAdmin())) return errorState('auth.errors.forbidden');
  const { orderId, reference } = readFields(form, ['orderId', 'reference'] as const);
  if (reference.trim().length < 3) return errorState('studio.billing.errors.reference');
  const { error } = await (
    await createUserClient()
  ).rpc('confirm_manual_order', { p_order: orderId, p_reference: reference });
  return outcome(error, 'studio.billing.confirmed', 'studio.billing.errors.changed');
}

export async function rejectOrder(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await actingAdmin())) return errorState('auth.errors.forbidden');
  const { error } = await (
    await createUserClient()
  ).rpc('cancel_order', { p_order: String(form.get('orderId') ?? '') });
  return outcome(error, 'studio.billing.canceled', 'studio.billing.errors.changed');
}

export async function resolveRefund(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await actingAdmin())) return errorState('auth.errors.forbidden');
  const f = readFields(form, ['refundId', 'amount', 'note', 'decision'] as const);
  const approve = f.decision === 'approve';
  const sum = amount(f.amount);
  if (approve && !sum) return errorState('studio.billing.errors.refund');
  const { error } = await (
    await createUserClient()
  ).rpc('resolve_refund', {
    p_refund: f.refundId,
    p_approve: approve,
    p_amount: (approve ? sum : null) as number,
    p_note: f.note,
  });
  return outcome(
    error,
    approve ? 'studio.billing.refunded' : 'studio.billing.refundRejected',
    'studio.billing.errors.refund',
  );
}

const legalSchema = z.object({
  type: z.enum(['pd_processing', 'child_pd_processing', 'offer', 'terms']),
  version: z.string().regex(/^[0-9A-Za-z._-]{1,32}$/),
  ruTitle: z.string().trim().min(3).max(300),
  ruBody: z.string().trim().min(50).max(200_000),
  kkTitle: z.string().trim().max(300),
  kkBody: z.string().trim().max(200_000),
});

/** Publishes a lawyer's text. `values` keep a long text on the page after an error. */
export async function publishLegal(_prev: FormState, form: FormData): Promise<FormState> {
  const values = readFields(form, [
    'type',
    'version',
    'ruTitle',
    'ruBody',
    'kkTitle',
    'kkBody',
  ] as const);
  if (!(await actingAdmin())) return errorState('auth.errors.forbidden', values);
  const parsed = legalSchema.safeParse(values);
  if (!parsed.success) return errorState('studio.legal.errors.fields', values);
  // One Kazakh field without the other would silently publish Russian only.
  if (Boolean(parsed.data.kkTitle) !== Boolean(parsed.data.kkBody))
    return errorState('studio.legal.errors.kk', values);
  if (form.get('approved') !== 'on') return errorState('studio.legal.errors.approved', values);
  const d = parsed.data;
  const { error } = await (
    await createUserClient()
  ).rpc('publish_legal_document', {
    p_type: d.type,
    p_version: d.version,
    p_ru_title: d.ruTitle,
    p_ru_body: d.ruBody,
    p_kk_title: d.kkTitle,
    p_kk_body: d.kkBody,
  });
  if (error?.code === '23505') return errorState('studio.legal.errors.version', values);
  if (error) return errorState('auth.errors.generic', values);
  revalidatePath('/[locale]/studio/legal', 'page');
  return { status: 'success', messageKey: 'studio.legal.published' };
}
