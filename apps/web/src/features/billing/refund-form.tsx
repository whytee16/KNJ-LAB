'use client';

import { TextField } from '@knj/ui';
import { useTranslations } from 'next-intl';
import { ActionForm } from '@/features/forms/action-form';
import { requestRefund } from './actions';

export function RefundForm({ orderId }: { orderId: string }) {
  const t = useTranslations('billing');
  return (
    <details>
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm underline underline-offset-4">
        {t('refund')}
      </summary>
      <ActionForm
        action={requestRefund}
        fields={{ orderId }}
        label={t('refundSend')}
        className="mt-2 flex max-w-md flex-col gap-3"
      >
        <TextField name="reason" label={t('refundReason')} hint={t('refundHint')} />
      </ActionForm>
    </details>
  );
}
