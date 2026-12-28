'use client';

import { useTranslations } from 'next-intl';

/** The student knows what is noticed and who sees it, and sees the count while solving. */
export function SignalsNotice({ leaves }: { leaves: number }) {
  const t = useTranslations('integrity');
  return (
    <div className="flex flex-col gap-1 text-sm text-text-muted" data-testid="signals-notice">
      <p>{t('notice')}</p>
      {leaves > 0 ? (
        <p role="status" className="font-medium text-text">
          {t('noticeLeaves', { count: leaves })}
        </p>
      ) : null}
    </div>
  );
}
