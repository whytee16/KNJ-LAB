import { Card, Container, SectionHeading, cn } from '@knj/ui';
import type { Locale } from '@knj/i18n';
import { getLocale, getTranslations } from 'next-intl/server';
import { money } from '@/features/billing/format';
import { activePlans } from '@/features/billing/queries';

const items = ['f1', 'f2', 'f3', 'f4'] as const;

function Check({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={cn('mt-0.5 size-5 shrink-0', className)} aria-hidden="true">
      <path d="M5 10.5 8.5 14 15 6.5" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** Prices come from the `plans` table: only plans the admin has put on sale are shown. */
export async function PricingSection() {
  const t = await getTranslations('pricing');
  const locale = (await getLocale()) as Locale;
  const plans = await activePlans(locale);
  return (
    <section aria-labelledby="pricing" className="bg-surface-muted/60 py-16 md:py-24">
      <Container>
        <SectionHeading id="pricing" title={t('title')} subtitle={t('subtitle')} />
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <h3 className="text-xl font-semibold">{t('free.name')}</h3>
            <ul className="mt-6 space-y-3">
              {items.map((k) => (
                <li key={k} className="flex gap-3">
                  <Check className="text-text-muted" />
                  <span>{t(`free.${k}`)}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="border-accent">
            <h3 className="text-xl font-semibold">{t('paid.name')}</h3>
            {plans.length ? (
              <dl className="mt-4 grid grid-cols-3 gap-3" data-testid="plans">
                {plans.map((p) => (
                  <div key={p.id} className="flex flex-col">
                    <dt className="text-sm text-text-muted">{p.name}</dt>
                    <dd className="text-lg font-bold font-num">{money(p.amount, locale)}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="mt-1 text-sm font-medium text-accent">{t('paid.periods')}</p>
            )}
            <ul className="mt-6 space-y-3">
              {items.map((k) => (
                <li key={k} className="flex gap-3">
                  <Check className="text-accent" />
                  <span>{t(`paid.${k}`)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <p className="mt-6 text-sm text-text-muted">
          {plans.length ? t('priceOpen') : t('priceNote')}
        </p>
      </Container>
    </section>
  );
}
