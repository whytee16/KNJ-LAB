import 'server-only';
import type { Locale } from '@knj/i18n';
import { pickLocale } from '@/features/content/queries';
import { isSupabaseConfigured } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Database } from '@/lib/supabase/database.types';
import { createUserClient } from '@/lib/supabase/server';
import { configuredProvider } from '@/server/payments/registry';

export type OrderStatus = Database['public']['Enums']['payment_status'];

export interface PlanOffer {
  id: string;
  name: string;
  days: number;
  amount: number;
}

/** Plans on sale (public). Prices live only in the database. */
export async function activePlans(locale: Locale): Promise<PlanOffer[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from('plans')
    .select('id, code, duration_days, amount_kzt, plan_translations(locale, name)')
    .eq('is_active', true)
    .order('sort');
  if (error) throw new Error(`plans query failed: ${error.message}`);
  return (data ?? []).flatMap((p) =>
    p.amount_kzt === null
      ? []
      : [
          {
            id: p.id,
            name: pickLocale(p.plan_translations, locale)?.name ?? p.code,
            days: p.duration_days,
            amount: p.amount_kzt,
          },
        ],
  );
}

export interface Checkout {
  plans: PlanOffer[];
  offerVersion: string | null;
  manual: boolean;
  instructions: string;
  /** Code of the online provider, if one is connected. */
  provider: string | null;
}

/** What a parent can buy right now. The caller has already checked that this is a parent. */
export async function checkout(locale: Locale): Promise<Checkout> {
  const admin = createAdminClient();
  const [plans, { data: offerVersion }, { data: settings }] = await Promise.all([
    activePlans(locale),
    admin.rpc('current_offer_version'),
    admin.from('billing_settings').select('manual_enabled, manual_instructions').single(),
  ]);
  return {
    plans,
    offerVersion: offerVersion ?? null,
    manual: settings?.manual_enabled ?? false,
    instructions: settings?.manual_instructions ?? '',
    provider: configuredProvider()?.code ?? null,
  };
}

/** True when at least one plan can really be ordered and paid for. */
export const isOpen = (c: Checkout): boolean =>
  c.plans.length > 0 && c.offerVersion !== null && (c.manual || c.provider !== null);

export interface OrderRow {
  id: string;
  number: number;
  studentId: string | null;
  plan: string;
  amount: number;
  refunded: number;
  method: string;
  status: OrderStatus;
  createdAt: string;
  refund: 'requested' | 'approved' | 'rejected' | null;
  refundNote: string | null;
}

/** Orders of the signed-in parent (RLS). */
export async function parentOrders(parentId: string, locale: Locale): Promise<OrderRow[]> {
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from('orders')
    .select(
      'id, number, student_id, amount_kzt, refunded_kzt, method, status, created_at, duration_days, plan_id, refunds(status, note, created_at)',
    )
    .eq('parent_id', parentId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(`orders query failed: ${error.message}`);
  const names = await planNames(locale);
  return (data ?? []).map((o) => {
    const last = [...o.refunds].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return {
      id: o.id,
      number: o.number,
      studentId: o.student_id,
      plan: names[o.plan_id] ?? '',
      amount: o.amount_kzt,
      refunded: o.refunded_kzt,
      method: o.method,
      status: o.status,
      createdAt: o.created_at,
      refund: last?.status ?? null,
      refundNote: last?.note ?? null,
    };
  });
}

/** Names of all plans, also of those that are off sale (names are public). */
export async function planNames(locale: Locale): Promise<Record<string, string>> {
  const supabase = await createUserClient();
  const { data } = await supabase.from('plan_translations').select('plan_id, locale, name');
  const out: Record<string, string> = {};
  for (const id of new Set((data ?? []).map((r) => r.plan_id)))
    out[id] =
      pickLocale(
        (data ?? []).filter((r) => r.plan_id === id),
        locale,
      )?.name ?? '';
  return out;
}

/** End of the student's access, counting passes that follow the current one; null = none. */
export async function accessUntil(studentIds: string[]): Promise<Record<string, string>> {
  if (!studentIds.length) return {};
  const supabase = await createUserClient();
  const { data, error } = await supabase
    .from('entitlements')
    .select('student_id, ends_at')
    .in('student_id', studentIds)
    .is('revoked_at', null)
    .gt('ends_at', new Date().toISOString());
  if (error) throw new Error(`passes query failed: ${error.message}`);
  const out: Record<string, string> = {};
  for (const e of data ?? [])
    if (!out[e.student_id] || out[e.student_id]! < e.ends_at) out[e.student_id] = e.ends_at;
  return out;
}
