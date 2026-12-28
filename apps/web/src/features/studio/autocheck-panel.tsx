'use client';

import type { Locale } from '@knj/i18n';
import { Alert, CheckboxField } from '@knj/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { FormAlert } from '@/features/forms/form-alert';
import { idle } from '@/features/forms/form-state';
import { SubmitButton } from '@/features/forms/submit-button';
import { Link } from '@/i18n/navigation';
import { approveAndPublishTopic, runTopicAutocheck } from './autocheck-actions';
import type { BundleState } from './review-actions';
import type { LatestAutocheck } from './review-queries';

/** Codes with their own explanation; any other code is shown as is. */
const KNOWN = [
  'spec_invalid',
  'ru_missing',
  'texts_invalid',
  'unknown_placeholder',
  'too_few_options',
  'correct_out_of_range',
  'matching_length',
  'cloze_gap_missing',
  'cloze_no_answers',
  'duplicate_options',
  'generation_failed',
  'no_solution',
  'placeholder_left',
  'math_unbalanced',
  'decimal_point',
  'tolerance_too_wide',
  'solution_answer_mismatch',
  'options_equal_numbers',
  'theory_math_unbalanced',
  'theory_decimal_point',
  'theory_arithmetic',
  'table_mismatch',
  'same_statement_other_answer',
  'gap_in_formula',
  'option_sign',
  'long_number',
  'rounding_missing',
  'rounding_mismatch',
  'impossible_answer',
] as const;
type KnownCode = (typeof KNOWN)[number];
const isKnown = (code: string): code is KnownCode => (KNOWN as readonly string[]).includes(code);

/**
 * Automatic check of a topic and the one-button approval (ADR-0018): the methodist reads only
 * what is flagged here, then approves and publishes the topic with all its tasks.
 */
export function AutocheckPanel({
  locale,
  topicId,
  latest,
  canApprove,
  templateNumbers,
  pendingPublish,
}: {
  locale: Locale;
  topicId: string;
  latest: LatestAutocheck | null;
  canApprove: boolean;
  /** Template id → its number in the topic, for readable flags. */
  templateNumbers: Record<string, number>;
  pendingPublish: number;
}) {
  const t = useTranslations('studio.autocheck');
  const format = useFormatter();
  const [runState, run] = useActionState(runTopicAutocheck, idle);
  const [approveState, approve] = useActionState<BundleState, FormData>(
    approveAndPublishTopic,
    idle,
  );
  const usable = latest?.is_current && latest.errors === 0;

  return (
    <div
      className="flex flex-col gap-3 rounded-md border border-border p-3"
      data-testid="autocheck"
    >
      <p className="text-sm font-medium">{t('title')}</p>
      <p className="text-sm text-text-muted">{t('hint')}</p>

      {latest ? (
        <div className="flex flex-col gap-1 text-sm" data-testid="autocheck-summary">
          <p>
            {t('lastRun', {
              date: format.dateTime(new Date(latest.created_at), {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'Asia/Almaty',
              }),
              runs: latest.runs,
            })}
          </p>
          <p className={latest.errors ? 'text-danger' : 'text-success'}>
            {t('counts', { errors: latest.errors, warnings: latest.warnings })}
          </p>
          {!latest.is_current ? <Alert tone="warning">{t('outdated')}</Alert> : null}
        </div>
      ) : (
        <p className="text-sm text-text-muted">{t('never')}</p>
      )}

      {latest?.flags.length ? (
        <ul className="flex flex-col gap-2 text-sm" data-testid="autocheck-flags">
          {latest.flags.map((f, i) => (
            <li
              key={i}
              className={
                f.level === 'error'
                  ? 'border-l-2 border-danger pl-2'
                  : 'border-l-2 border-warning pl-2'
              }
            >
              <span className="font-medium">
                {f.level === 'error' ? t('error') : t('warning')}
                {': '}
                {isKnown(f.code) ? t(`codes.${f.code}`) : f.code}
              </span>
              {f.template ? (
                <>
                  {' · '}
                  <Link
                    href={`/studio/tasks/${f.template}`}
                    className="underline underline-offset-4"
                  >
                    {templateNumbers[f.template]
                      ? t('task', { n: templateNumbers[f.template]! })
                      : t('taskUnknown')}
                  </Link>
                </>
              ) : (
                <> · {t('topicText')}</>
              )}
              {f.detail ? <p className="text-text-muted">{f.detail}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}

      <form action={run}>
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="topicId" value={topicId} />
        <FormAlert state={runState} />
        <SubmitButton size="sm" variant="secondary">
          {latest ? t('rerun') : t('run')}
        </SubmitButton>
      </form>

      {canApprove && usable ? (
        <form action={approve} className="flex flex-col gap-2" data-testid="autocheck-approve">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="topicId" value={topicId} />
          <input type="hidden" name="autocheckId" value={latest!.id} />
          {latest!.warnings ? (
            <CheckboxField name="flagsRead" label={t('flagsRead')} required />
          ) : null}
          <p className="text-xs text-text-muted">{t('approveHint')}</p>
          <FormAlert state={approveState} />
          <SubmitButton size="sm" className="py-2 whitespace-normal">
            {t('approve', { count: pendingPublish })}
          </SubmitButton>
        </form>
      ) : null}
      {canApprove && latest?.is_current && latest.errors > 0 ? (
        <p className="text-sm text-text-muted">{t('fixErrors')}</p>
      ) : null}
    </div>
  );
}
