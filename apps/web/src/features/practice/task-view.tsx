'use client';

import type { Answer } from '@knj/task-engine';
import type { Locale } from '@knj/i18n';
import { Button, buttonVariants, cn } from '@knj/ui';
import { Link } from '@/i18n/navigation';
import { useTranslations } from 'next-intl';
import { TaskFigure } from './figure';
import { useRouter } from 'next/navigation';
import {
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { FormAlert } from '@/features/forms/form-alert';
import { idle } from '@/features/forms/form-state';
import { SubmitButton } from '@/features/forms/submit-button';
import { useMessage } from '@/features/forms/use-message';
import { SignalsNotice } from '@/features/integrity/notice';
import { NO_SIGNALS } from '@/features/integrity/signals';
import { useSignals } from '@/features/integrity/use-signals';
import { reportTaskError, submitAnswer, type AnswerState } from './actions';
import { AnswerInput } from './answer-input';
import type { RenderedPrompt } from './types';

function ReportForm({ instanceId, locale }: { instanceId: string; locale: Locale }) {
  const t = useTranslations('practice.report');
  const m = useMessage();
  const id = useId();
  const [state, action] = useActionState(reportTaskError, idle);
  if (state.status === 'success') return <FormAlert state={state} />;
  return (
    <details data-no-signals>
      <summary className="cursor-pointer text-sm text-text-muted">{t('open')}</summary>
      <form action={action} className="mt-2 flex flex-col gap-2">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="instanceId" value={instanceId} />
        <label htmlFor={id} className="text-sm font-medium">
          {t('label')}
        </label>
        <textarea
          id={id}
          name="message"
          rows={3}
          className="rounded-md border border-border bg-surface p-2 text-sm"
        />
        {state.fieldErrors?.message ? (
          <p className="text-sm text-danger">{m(state.fieldErrors.message)}</p>
        ) : null}
        <FormAlert state={state} />
        <SubmitButton size="sm" variant="secondary">
          {t('send')}
        </SubmitButton>
      </form>
    </details>
  );
}

/** One task: statement, answer controls, server feedback, next. */
export function TaskView({
  prompt,
  locale,
  nextLabel,
  afterMistake,
}: {
  prompt: RenderedPrompt;
  locale: Locale;
  nextLabel: string;
  /** Personal practice: what happens with a mistake and where to read the theory. */
  afterMistake?: { note: string; href: string; linkLabel: string };
}) {
  const t = useTranslations('practice');
  const common = useTranslations('common');
  const router = useRouter();
  const [answer, setAnswer] = useState<Answer>('');
  const [state, action, pending] = useActionState<AnswerState, FormData>(submitAnswer, idle);
  const started = useRef(0);
  // Stable per task: a retried submission (double click, flaky network) is recognised by the server.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const onChange = useCallback((a: Answer) => setAnswer(a), []);
  const feedback = state.instanceId === prompt.instanceId ? state.feedback : undefined;
  const nextRef = useRef<HTMLButtonElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const answerRef = useRef<HTMLInputElement>(null);
  const signalsRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const { leaves, collect, allowLeave } = useSignals(rootRef, prompt.instanceId, !feedback);

  useEffect(() => {
    started.current = Date.now(); // time spent counts from when the task is shown
  }, []);

  useEffect(() => {
    if (feedback) nextRef.current?.focus();
  }, [feedback]);

  return (
    <div ref={rootRef} className="flex flex-col gap-6" data-testid="task">
      <div className="prose-topic" dangerouslySetInnerHTML={{ __html: prompt.statementHtml }} />
      {prompt.figure ? <TaskFigure figure={prompt.figure} label={t('figure')} /> : null}
      {prompt.labHref ? (
        <div>
          {/* A new tab keeps the trainer as it is: the student comes back to the same task. */}
          <Link
            href={prompt.labHref}
            target="_blank"
            onClick={allowLeave}
            rel="noopener"
            className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'min-h-11')}
            data-testid="check-in-lab"
          >
            {t('checkInLab')}
          </Link>
        </div>
      ) : null}

      <form
        // Submitted manually (not via `action`): React would reset the form after the action and
        // erase the student's answer right when the feedback appears.
        onSubmit={(e) => {
          e.preventDefault();
          if (timeRef.current) timeRef.current.value = String(Date.now() - started.current);
          // The formula editor is a custom element: read its value at submit time.
          const field = e.currentTarget.querySelector<HTMLElement & { value: string }>(
            'math-field',
          );
          if (field && answerRef.current) answerRef.current.value = JSON.stringify(field.value);
          if (signalsRef.current)
            signalsRef.current.value = JSON.stringify(collect()[prompt.instanceId] ?? NO_SIGNALS);
          const data = new FormData(e.currentTarget);
          startTransition(() => action(data));
        }}
        className="flex flex-col gap-4"
      >
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="instanceId" value={prompt.instanceId} />
        <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
        <input type="hidden" name="answer" ref={answerRef} value={JSON.stringify(answer)} />
        <input type="hidden" name="timeMs" ref={timeRef} defaultValue="0" />
        <input type="hidden" name="signals" ref={signalsRef} defaultValue="{}" />
        <AnswerInput prompt={prompt} disabled={Boolean(feedback)} onChange={onChange} />
        {!feedback ? <FormAlert state={state} /> : null}
        {!feedback ? (
          <div>
            <Button type="submit" disabled={pending} aria-disabled={pending}>
              {pending ? common('pending') : t('check')}
            </Button>
          </div>
        ) : null}
      </form>

      {!feedback ? <SignalsNotice leaves={leaves} /> : null}

      {prompt.hintsHtml.length && !feedback ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium">{t('hint')}</summary>
          <div
            className="prose-topic mt-2 text-sm"
            dangerouslySetInnerHTML={{ __html: prompt.hintsHtml.join('') }}
          />
        </details>
      ) : null}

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
              'text-lg font-semibold',
              feedback.status === 'correct' ? 'text-success' : 'text-danger',
            )}
          >
            {feedback.status === 'correct'
              ? `✓ ${t('correct')}`
              : feedback.score > 0
                ? `≈ ${t('partial', { percent: Math.round(feedback.score * 100) })}`
                : `✗ ${t('wrong')}`}
          </p>
          {feedback.status !== 'correct' ? (
            <div>
              <p className="text-sm font-medium">{t('rightAnswer')}</p>
              <div
                className="prose-topic"
                dangerouslySetInnerHTML={{ __html: feedback.expectedHtml }}
              />
            </div>
          ) : null}
          {feedback.slip ? (
            <p className="text-sm" data-testid="slip">
              {t(`slip.${feedback.slip}`)}
            </p>
          ) : null}
          {feedback.solutionHtml ? (
            <details open={feedback.status !== 'correct'}>
              <summary className="cursor-pointer text-sm font-medium">{t('solution')}</summary>
              <div
                className="prose-topic mt-2"
                dangerouslySetInnerHTML={{ __html: feedback.solutionHtml }}
              />
            </details>
          ) : null}
          {afterMistake && feedback.status !== 'correct' ? (
            <p className="text-sm" data-testid="after-mistake">
              {afterMistake.note}{' '}
              <Link
                href={afterMistake.href}
                target="_blank"
                rel="noopener"
                className="underline underline-offset-4"
              >
                {afterMistake.linkLabel}
              </Link>
            </p>
          ) : null}
          <div>
            <Button ref={nextRef} onClick={() => router.refresh()}>
              {nextLabel}
            </Button>
          </div>
        </section>
      ) : null}

      <ReportForm instanceId={prompt.instanceId} locale={locale} />
    </div>
  );
}
