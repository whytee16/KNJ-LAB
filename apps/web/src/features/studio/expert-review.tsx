'use client';

import type { Locale } from '@knj/i18n';
import { Alert, CheckboxField } from '@knj/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { useActionState, useId } from 'react';
import { FormAlert } from '@/features/forms/form-alert';
import { idle } from '@/features/forms/form-state';
import { SubmitButton } from '@/features/forms/submit-button';
import { reviewContent } from './review-actions';

export type ReviewKind = 'topic' | 'lab' | 'template';

/** The latest teacher review of a material (content_review_status). */
export interface LatestReview {
  passed: boolean;
  correctness_ok: boolean;
  difficulty_ok: boolean;
  pedagogy_ok: boolean;
  note: string | null;
  created_at: string;
  is_current: boolean;
}

const CRITERIA = ['correct', 'difficulty', 'pedagogy'] as const;

/**
 * The three criteria of the teacher's check (ADR-0016). With `requireAll` every box is required
 * (bundles are confirmed only as a whole pass); otherwise an unchecked box needs a note.
 */
export function ReviewCriteria({ requireAll = false }: { requireAll?: boolean }) {
  const t = useTranslations('studio.review');
  const noteId = useId();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{t('criteriaTitle')}</legend>
      {CRITERIA.map((c) => (
        <CheckboxField key={c} name={c} label={t(`criteria.${c}`)} required={requireAll} />
      ))}
      {requireAll ? null : (
        <div className="flex flex-col gap-1">
          <label htmlFor={noteId} className="text-sm font-medium">
            {t('note')}
          </label>
          <textarea
            id={noteId}
            name="note"
            rows={3}
            maxLength={2000}
            className="rounded-md border border-border bg-surface p-2 text-sm"
          />
          <p className="text-xs text-text-muted">{t('noteHint')}</p>
        </div>
      )}
    </fieldset>
  );
}

/** Summary of the latest review: verdict, date, unmet criteria, note; flags a review of an older text. */
export function LatestReviewNote({ review }: { review: LatestReview | null }) {
  const t = useTranslations('studio.review');
  const format = useFormatter();
  if (!review) return <p className="text-sm text-text-muted">{t('none')}</p>;
  const date = format.dateTime(new Date(review.created_at), { dateStyle: 'medium' });
  const unmet = CRITERIA.filter(
    (c) =>
      !{
        correct: review.correctness_ok,
        difficulty: review.difficulty_ok,
        pedagogy: review.pedagogy_ok,
      }[c],
  );
  return (
    <div className="flex flex-col gap-1 text-sm" data-testid="latest-review">
      <p className={review.passed ? 'text-success' : 'text-danger'}>
        {review.passed ? t('lastPassed', { date }) : t('lastFailed', { date })}
      </p>
      {unmet.length ? (
        <p className="text-text-muted">
          {t('unmet')}: {unmet.map((c) => t(`criteria.${c}`)).join('; ')}
        </p>
      ) : null}
      {review.note ? <p className="text-text-muted">{review.note}</p> : null}
      {review.is_current ? null : <p className="text-warning">{t('outdated')}</p>}
    </div>
  );
}

/** Teacher's check of one material: three criteria and a note. Shown to reviewers only. */
export function ExpertReviewForm({
  locale,
  kind,
  id,
  lang = 'ru',
}: {
  locale: Locale;
  kind: ReviewKind;
  id: string;
  lang?: Locale;
}) {
  const t = useTranslations('studio.review');
  const [state, action] = useActionState(reviewContent, idle);
  return (
    <form action={action} className="flex flex-col gap-3" data-testid="expert-review">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="lang" value={lang} />
      <FormAlert state={state} />
      <ReviewCriteria />
      <SubmitButton size="sm" variant="secondary">
        {t('submit')}
      </SubmitButton>
    </form>
  );
}

/** Card section «Экспертная проверка»: latest verdict for everyone, the form for reviewers. */
export function ExpertReviewPanel({
  locale,
  kind,
  id,
  lang = 'ru',
  canReview,
  latest,
}: {
  locale: Locale;
  kind: ReviewKind;
  id: string;
  lang?: Locale;
  canReview: boolean;
  latest: LatestReview | null;
}) {
  const t = useTranslations('studio.review');
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-3" aria-label={t('title')}>
      <h3 className="font-semibold">{t('title')}</h3>
      <LatestReviewNote review={latest} />
      {canReview ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium">{t('open')}</summary>
          <div className="pt-3">
            <ExpertReviewForm locale={locale} kind={kind} id={id} lang={lang} />
          </div>
        </details>
      ) : (
        <Alert tone="info">{t('managerHint')}</Alert>
      )}
    </section>
  );
}
