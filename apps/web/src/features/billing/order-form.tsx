'use client';

import type { Locale } from '@knj/i18n';
import { CheckboxField, SelectField } from '@knj/ui';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { FormAlert } from '@/features/forms/form-alert';
import { idle } from '@/features/forms/form-state';
import { SubmitButton } from '@/features/forms/submit-button';
import { Link } from '@/i18n/navigation';
import { createOrder } from './actions';
import { money } from './format';
import type { PlanOffer } from './queries';

export function OrderForm({
  locale,
  students,
  plans,
  offerVersion,
  manual,
  online,
}: {
  locale: Locale;
  students: { id: string; name: string }[];
  plans: PlanOffer[];
  offerVersion: string;
  manual: boolean;
  online: boolean;
}) {
  const t = useTranslations('billing');
  const [state, action] = useActionState(createOrder, idle);
  const methods = [
    ...(online ? [{ value: 'online', label: t('methods.online') }] : []),
    ...(manual ? [{ value: 'manual', label: t('methods.manual') }] : []),
  ];
  return (
    <form action={action} className="flex flex-col gap-5" data-testid="order-form">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="offerVersion" value={offerVersion} />
      <SelectField
        name="studentId"
        label={t('student')}
        options={students.map((s) => ({ value: s.id, label: s.name }))}
      />
      <fieldset>
        <legend className="mb-2 text-sm font-medium">{t('plan')}</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {plans.map((p, i) => (
            <label
              key={p.id}
              className="flex min-h-20 cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface p-4 has-checked:border-accent has-checked:ring-1 has-checked:ring-accent"
            >
              <input
                type="radio"
                name="planId"
                value={p.id}
                defaultChecked={i === 0}
                className="mt-1 size-4 accent-[var(--accent)]"
              />
              <span className="flex flex-col">
                <span className="font-semibold">{p.name}</span>
                <span className="text-lg font-bold font-num">{money(p.amount, locale)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {methods.length > 1 ? (
        <SelectField name="method" label={t('method')} options={methods} />
      ) : (
        <input type="hidden" name="method" value={methods[0]?.value ?? ''} />
      )}
      <CheckboxField
        name="offer"
        label={
          <>
            {t('offerPrefix')}{' '}
            <Link href="/legal/offer" target="_blank" className="underline underline-offset-4">
              {t('offerLink')}
            </Link>
          </>
        }
      />
      <FormAlert state={state} />
      <SubmitButton className="self-start">{t('order')}</SubmitButton>
      <p className="text-sm text-text-muted">{t('noAutoCharge')}</p>
    </form>
  );
}
