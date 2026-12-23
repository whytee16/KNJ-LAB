import { Alert, Badge, Card, CheckboxField, Container, TextField } from '@knj/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { dateOf, money } from '@/features/billing/format';
import { planNames } from '@/features/billing/queries';
import {
  confirmOrder,
  rejectOrder,
  resolveRefund,
  savePlan,
  saveSettings,
} from '@/features/billing/studio-actions';
import { TextAreaField } from '@/features/billing/text-area-field';
import { ActionForm } from '@/features/forms/action-form';
import { pageLocale } from '@/features/shell/page-locale';
import { Link } from '@/i18n/navigation';
import { createUserClient } from '@/lib/supabase/server';
import { requireStaff } from '@/server/authz';
import { configuredProvider } from '@/server/payments/registry';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/studio/billing'>): Promise<Metadata> {
  const t = await getTranslations({
    locale: (await params).locale as 'ru',
    namespace: 'studio.billing',
  });
  return { title: t('title'), robots: { index: false } };
}

/** Sales for the admin: what blocks the sale, transfers to confirm, refunds, prices, settings. */
export default async function StudioBillingPage({ params }: PageProps<'/[locale]/studio/billing'>) {
  const locale = await pageLocale(params);
  const user = await requireStaff(locale, `/${locale}/studio/billing`);
  if (user.role !== 'admin') redirect(`/${locale}/studio`);
  const t = await getTranslations('studio.billing');
  const b = await getTranslations('billing');
  const supabase = await createUserClient();
  const cols =
    'id, number, amount_kzt, refunded_kzt, method, status, created_at, plan_id, reference, problem';
  const [
    { data: pending },
    { data: refunds },
    { data: recent },
    { data: plans },
    { data: settings },
    { data: offer },
    names,
  ] = await Promise.all([
    supabase
      .from('orders')
      .select(cols)
      .eq('status', 'pending')
      .eq('method', 'manual')
      .order('created_at')
      .limit(100),
    supabase
      .from('refunds')
      .select('id, reason, created_at, orders(number, amount_kzt, method, paid_at, duration_days)')
      .eq('status', 'requested')
      .order('created_at')
      .limit(100),
    supabase.from('orders').select(cols).order('created_at', { ascending: false }).limit(30),
    supabase.from('plans').select('id, duration_days, amount_kzt, is_active').order('sort'),
    supabase.from('billing_settings').select('*').single(),
    supabase.rpc('current_offer_version'),
    planNames(locale),
  ]);
  const provider = configuredProvider()?.code ?? null;
  const blockers = [
    !plans?.some((p) => p.is_active) && t('blockers.plans'),
    !offer && t('blockers.offer'),
    !settings?.manual_enabled && !provider && t('blockers.method'),
  ].filter((x): x is string => Boolean(x));

  return (
    <Container className="flex flex-col gap-10 py-10">
      <div>
        <h1 className="type-h1">{t('title')}</h1>
        <p className="mt-2 max-w-2xl text-text-muted">{t('subtitle')}</p>
      </div>
      {blockers.length ? (
        <Alert tone="warning">
          <p className="font-medium">{t('blocked')}</p>
          <ul className="mt-2 list-disc pl-5" data-testid="billing-blockers">
            {blockers.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          {!offer ? (
            <Link href="/studio/legal" className="mt-2 inline-block underline underline-offset-4">
              {t('openLegal')}
            </Link>
          ) : null}
        </Alert>
      ) : (
        <Alert tone="success">{t('open')}</Alert>
      )}

      <section aria-labelledby="pending">
        <h2 id="pending" className="mb-1 type-h2">
          {t('pending')}
        </h2>
        <p className="mb-4 text-sm text-text-muted">{t('pendingNote')}</p>
        {pending?.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">
            {pending.map((o) => (
              <li key={o.id}>
                <Card className="flex flex-col gap-3 p-5" data-testid={`pending-${o.number}`}>
                  <p className="font-semibold">
                    {b('orderLine', { number: o.number, plan: names[o.plan_id] ?? '' })} ·{' '}
                    {money(o.amount_kzt, locale)}
                  </p>
                  <p className="text-sm text-text-muted">{dateOf(o.created_at, locale)}</p>
                  <ActionForm
                    action={confirmOrder}
                    fields={{ orderId: o.id }}
                    label={t('confirm')}
                    variant="primary"
                    className="flex flex-col items-start gap-3"
                  >
                    <TextField
                      name="reference"
                      label={t('reference')}
                      hint={t('referenceHint')}
                      maxLength={200}
                    />
                  </ActionForm>
                  <ActionForm
                    action={rejectOrder}
                    fields={{ orderId: o.id }}
                    label={t('cancel')}
                    variant="ghost"
                    className="flex flex-col items-start gap-2"
                  />
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-muted">{t('noPending')}</p>
        )}
      </section>

      <section aria-labelledby="refunds">
        <h2 id="refunds" className="mb-1 type-h2">
          {t('refunds')}
        </h2>
        <p className="mb-4 text-sm text-text-muted">{t('refundsNote')}</p>
        {refunds?.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">
            {refunds.map((r) => (
              <li key={r.id}>
                <Card
                  className="flex flex-col gap-3 p-5"
                  data-testid={`refund-${r.orders?.number}`}
                >
                  <p className="font-semibold">
                    {t('refundLine', {
                      number: r.orders?.number ?? 0,
                      amount: money(r.orders?.amount_kzt ?? 0, locale),
                      days: r.orders?.duration_days ?? 0,
                      date: r.orders?.paid_at ? dateOf(r.orders.paid_at, locale) : '—',
                    })}
                  </p>
                  <p className="text-sm whitespace-pre-line">{r.reason}</p>
                  <ActionForm
                    action={resolveRefund}
                    fields={{ refundId: r.id, decision: 'approve' }}
                    label={t('approve')}
                    className="flex flex-col items-start gap-3"
                  >
                    <TextField
                      name="amount"
                      label={t('refundAmount')}
                      inputMode="numeric"
                      defaultValue={String(r.orders?.amount_kzt ?? '')}
                    />
                  </ActionForm>
                  <ActionForm
                    action={resolveRefund}
                    fields={{ refundId: r.id, decision: 'reject' }}
                    label={t('reject')}
                    variant="ghost"
                    className="flex flex-col items-start gap-3"
                  >
                    <TextField name="note" label={t('rejectNote')} maxLength={500} />
                  </ActionForm>
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-muted">{t('noRefunds')}</p>
        )}
      </section>

      <section aria-labelledby="plans">
        <h2 id="plans" className="mb-1 type-h2">
          {t('plans')}
        </h2>
        <p className="mb-4 text-sm text-text-muted">{t('plansNote')}</p>
        <ul className="grid gap-3 md:grid-cols-3">
          {(plans ?? []).map((p) => (
            <li key={p.id}>
              <Card className="p-5" data-testid={`plan-${p.duration_days}`}>
                <h3 className="mb-3 font-semibold">{names[p.id]}</h3>
                <ActionForm
                  action={savePlan}
                  fields={{ planId: p.id }}
                  label={t('save')}
                  className="flex flex-col items-start gap-3"
                >
                  <TextField
                    name="amount"
                    label={t('price')}
                    inputMode="numeric"
                    defaultValue={p.amount_kzt === null ? '' : String(p.amount_kzt)}
                  />
                  <CheckboxField name="active" label={t('active')} defaultChecked={p.is_active} />
                </ActionForm>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="settings" className="max-w-2xl">
        <h2 id="settings" className="mb-4 type-h2">
          {t('settings')}
        </h2>
        <p className="mb-4 text-sm text-text-muted">
          {provider ? t('providerOn', { code: provider }) : t('providerOff')}
        </p>
        <Card>
          <ActionForm
            action={saveSettings}
            fields={{}}
            label={t('save')}
            className="flex flex-col items-start gap-4"
          >
            <CheckboxField
              name="manual"
              label={t('manual')}
              defaultChecked={settings?.manual_enabled}
            />
            <TextAreaField
              name="instructions"
              label={t('instructions')}
              hint={t('instructionsHint')}
              defaultValue={settings?.manual_instructions}
              rows={5}
              maxLength={2000}
            />
            <TextField
              name="freeTests"
              label={t('freeTests')}
              inputMode="numeric"
              defaultValue={String(settings?.free_tests_per_day ?? 3)}
            />
          </ActionForm>
        </Card>
      </section>

      <section aria-labelledby="recent">
        <h2 id="recent" className="mb-4 type-h2">
          {t('recent')}
        </h2>
        {recent?.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border/70 bg-surface">
            {recent.map((o) => (
              <li
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm"
              >
                <span>
                  {b('orderLine', { number: o.number, plan: names[o.plan_id] ?? '' })} ·{' '}
                  {money(o.amount_kzt, locale)} · {dateOf(o.created_at, locale)}
                  {o.reference ? ` · ${o.reference}` : ''}
                  {o.problem === 'amount_mismatch' ? (
                    <span className="ml-2 font-medium text-danger">{t('mismatch')}</span>
                  ) : o.problem === 'student_deleted' ? (
                    <span className="ml-2 font-medium text-danger">{t('studentDeleted')}</span>
                  ) : null}
                </span>
                <Badge tone={o.status === 'succeeded' ? 'geometry' : 'neutral'}>
                  {b(`status.${o.status}`)}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-muted">{t('noOrders')}</p>
        )}
      </section>
    </Container>
  );
}
