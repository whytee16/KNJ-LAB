'use client';

import type { Answer } from '@knj/task-engine';
import { Button, cn } from '@knj/ui';
import { useTranslations } from 'next-intl';
import { useCallback, useRef, useState, useTransition } from 'react';
import { AnswerInput } from '@/features/practice/answer-input';
import { TaskFigure } from '@/features/practice/figure';
import type { RenderedPrompt } from '@/features/practice/types';
import { checkPreviewAnswer, previewVariant, type PreviewResult } from './actions';

/** One template in the staff preview: solve it, see the check, the answer and the solution. */
export function PreviewTask({
  templateId,
  initialSeed,
  initialPrompt,
  locale,
}: {
  templateId: string;
  initialSeed: number;
  initialPrompt: RenderedPrompt;
  locale: string;
}) {
  const t = useTranslations('practice');
  const p = useTranslations('preview');
  const [seed, setSeed] = useState(initialSeed);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [answer, setAnswer] = useState<Answer>('');
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [pending, start] = useTransition();
  const onChange = useCallback((a: Answer) => setAnswer(a), []);
  const formRef = useRef<HTMLFormElement>(null);
  const feedback = result?.kind === 'feedback' ? result.feedback : null;

  const nextVariant = () =>
    start(async () => {
      const next = (seed % 2147483645) + 1;
      const np = await previewVariant(templateId, next, locale);
      if (np) {
        setSeed(next);
        setPrompt(np);
        setAnswer('');
        setResult(null);
      }
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="prose-topic" dangerouslySetInnerHTML={{ __html: prompt.statementHtml }} />
      {prompt.figure ? <TaskFigure figure={prompt.figure} label={t('figure')} /> : null}
      <form
        ref={formRef}
        key={`${templateId}-${seed}`}
        onSubmit={(e) => {
          e.preventDefault();
          // The formula editor is a custom element: read its value at submit time.
          const field = e.currentTarget.querySelector<HTMLElement & { value: string }>(
            'math-field',
          );
          const a = field ? field.value : answer;
          start(async () => setResult(await checkPreviewAnswer(templateId, seed, locale, a)));
        }}
        className="flex flex-col gap-3"
      >
        <AnswerInput prompt={prompt} disabled={Boolean(feedback)} onChange={onChange} />
        {result?.kind === 'invalid' ? (
          <p role="alert" className="text-sm text-danger">
            {t(`errors.${result.reason}` as never)}
          </p>
        ) : null}
        {result?.kind === 'error' ? (
          <p role="alert" className="text-sm text-danger">
            {p('error')}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {!feedback ? (
            <Button type="submit" size="sm" disabled={pending} aria-disabled={pending}>
              {t('check')}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={nextVariant}
            disabled={pending}
          >
            {p('anotherVariant')}
          </Button>
        </div>
      </form>
      {feedback ? (
        <section
          aria-live="polite"
          className={cn(
            'flex flex-col gap-3 rounded-lg border p-4',
            feedback.status === 'correct'
              ? 'border-success/30 bg-success/10'
              : 'border-danger/30 bg-danger/10',
          )}
        >
          <p
            className={cn(
              'font-semibold',
              feedback.status === 'correct' ? 'text-success' : 'text-danger',
            )}
          >
            {feedback.status === 'correct'
              ? `✓ ${t('correct')}`
              : feedback.score > 0
                ? `≈ ${t('partial', { percent: Math.round(feedback.score * 100) })}`
                : `✗ ${t('wrong')}`}
          </p>
          <div>
            <p className="text-sm font-medium">{t('rightAnswer')}</p>
            <div
              className="prose-topic"
              dangerouslySetInnerHTML={{ __html: feedback.expectedHtml }}
            />
          </div>
          {feedback.solutionHtml ? (
            <details open>
              <summary className="cursor-pointer text-sm font-medium">{t('solution')}</summary>
              <div
                className="prose-topic prose-solution mt-2"
                dangerouslySetInnerHTML={{ __html: feedback.solutionHtml }}
              />
            </details>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
