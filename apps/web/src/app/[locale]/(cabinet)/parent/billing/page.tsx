import { Alert, Badge, Card, Container } from '@knj/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { cancelOrder } from '@/features/billing/actions';
import { dateOf, money } from '@/features/billing/format';
import { OrderForm } from '@/features/billing/order-form';
import { accessUntil, checkout, isOpen, parentOrders } from '@/features/billing/queries';
import { RefundForm } from '@/features/billing/refund-form';
import { ActionForm } from '@/features/forms/action-form';
import { listChildren } from '@/features/parent/queries';
import { pageLocale } from '@/features/shell/page-locale';
import { Link } from '@/i18n/navigation';
import { requireParent } from '@/server/authz';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/parent/billing'>): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as 'ru', namespace: 'billing' });
  return { title: t('title'), robots: { index: false } };
}

export default async function BillingPage({ params }: PageProps<'/[locale]/parent/billing'>) {
  const locale = await pageLocale(params);
  const user = await requireParent(locale, `/${locale}/parent/billing`);
  const t = await getTranslations('billing');
  const children = await listChildren(user.id);
  const [shop, orders, access] = await Promise.all([
    checkout(locale),
    parentOrders(user.id, locale),
    accessUntil(children.map((c) => c.id)),
  ]);
  const nameOf = (id: string | null) => children.find((c) => c.id === id)?.displayName;

  return (
    <Container className="py-10 md:py-14">
      <h1 className="type-h1">{t('title')}</h1>
      <p className="mt-2 max-w-2xl text-text-muted">{t('subtitle')}</p>

      <section aria-labelledby="access" className="mt-10">
        <h2 id="access" className="mb-4 type-h2">
          {t('access')}
        </h2>
        {children.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {children.map((c) => (
              <li key={c.id}>
                <Card className="p-5" data-testid={`access-${c.username}`}>
                  <p className="font-semibold">{c.displayName}</p>
                  <p className="mt-1 text-sm text-text-muted">
                    {access[c.id]
                      ? t('until', { date: dateOf(access[c.id]!, locale) })
                      : t('freeOnly')}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-text-muted">
            {t('noChildren')}{' '}
            <Link href="/parent" className="underline underline-offset-4">
              {t('addChild')}
            </Link>
          </p>
        )}
      </section>

      {children.length ? (
        <section aria-labelledby="buy" className="mt-12 max-w-3xl">
          <h2 id="buy" className="mb-4 type-h2">
            {t('buy')}
          </h2>
          {isOpen(shop) ? (
            <Card>
              <OrderForm
                locale={locale}
                students={children.map((c) => ({ id: c.id, name: c.displayName }))}
                plans={shop.plans}
                offerVersion={shop.offerVersion!}
                manual={shop.manual}
                online={shop.provider !== null}
              />
            </Card>
          ) : (
            <Alert tone="info">{t('closed')}</Alert>
          )}
        </section>
      ) : null}

      <section aria-labelledby="orders" className="mt-12">
        <h2 id="orders" className="mb-4 type-h2">
          {t('orders')}
        </h2>
        {orders.length ? (
          <ul className="flex flex-col gap-3">
            {orders.map((o) => (
              <li key={o.id}>
                <Card className="flex flex-col gap-3 p-5" data-testid={`order-${o.number}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">
                      {t('orderLine', { number: o.number, plan: o.plan })}
                    </h3>
                    <Badge tone={o.status === 'succeeded' ? 'geometry' : 'neutral'}>
                      {t(`status.${o.status}`)}
                    </Badge>
                  </div>
                  <p className="text-sm text-text-muted">
                    {[nameOf(o.studentId), money(o.amount, locale), dateOf(o.createdAt, locale)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {o.status === 'pending' && o.method === 'manual' ? (
                    <div className="rounded-md bg-surface-muted p-4 text-sm">
                      <p className="font-medium">
                        {t('payManual', { amount: money(o.amount, locale), number: o.number })}
                      </p>
                      <p className="mt-2 whitespace-pre-line">{shop.instructions}</p>
                      <p className="mt-2 text-text-muted">{t('manualNote')}</p>
                    </div>
                  ) : null}
                  {o.status === 'pending' && o.method !== 'manual' ? (
                    <p className="text-sm text-text-muted">{t('waiting')}</p>
                  ) : null}
                  {o.status === 'failed' ? (
                    <p className="text-sm text-text-muted">{t('failed')}</p>
                  ) : null}
                  {o.refunded > 0 ? (
                    <p className="text-sm">
                      {t('refundedSum', { amount: money(o.refunded, locale) })}
                    </p>
                  ) : null}
                  {o.refund === 'requested' ? (
                    <p className="text-sm">{t('refundOpen')}</p>
                  ) : o.refund === 'rejected' ? (
                    <p className="text-sm">
                      {t('refundRejected')} {o.refundNote}
                    </p>
                  ) : null}
                  {o.status === 'pending' ? (
                    <ActionForm
                      action={cancelOrder}
                      fields={{ orderId: o.id }}
                      label={t('cancel')}
                      variant="ghost"
                      className="flex flex-col items-start gap-2"
                    />
                  ) : null}
                  {o.status === 'succeeded' && o.refund !== 'requested' ? (
                    <RefundForm orderId={o.id} />
                  ) : null}
                </Card>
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
