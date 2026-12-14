'use client';

import { concealer, concealIssue, type Issue, type KitLab, type KitSolution } from '@knj/lab-kit';
import type { PromptLab } from '@knj/task-engine';
import {
  LabIssues,
  LabModeSwitch,
  LabTaskCard,
  StudioFrameContext,
  type LabCheckView,
  type LabMode,
} from '@knj/ui/game';
import katex from 'katex';
import { useTranslations } from 'next-intl';
import { useMemo, useState, type ReactNode } from 'react';
import { LabThemeToggle } from '../lab-theme';
import { LabFullscreenToggle } from '../lab-fullscreen';
import { useLabSession } from '../use-lab-session';
import { checkLabAnswer } from './actions';
import { KIT_UNIT_KEY } from './registry';

/** The task a kit lab was opened from (prepared by the server, ADR-0017). */
export interface KitTask {
  instanceId: string;
  statementHtml: string;
  link: PromptLab;
  answered: boolean;
}

export interface KitViewProps<S> {
  code: string;
  header: ReactNode;
  initial: S;
  canSave: boolean;
  task: KitTask | null;
  children?: ReactNode;
}

export interface KitScene<S> {
  state: S;
  setState: (s: S) => void;
  solution: KitSolution;
  mode: LabMode;
  /** Quantity the lab must not show yet (the task's ask before the student has answered). */
  hidden: string | null;
  /**
   * Whether a readout must show «?» now: the asked quantity, its dimension (all times, all
   * lengths…) and any value equal to the answer (`concealer`, ADR-0017). Always false in free mode.
   */
  conceal: (name: string) => boolean;
  /** Issue text, translated. */
  issueText: (i: Issue) => string;
}

/** «Как считала модель»: TeX steps rendered with KaTeX (trusted: built by the model). */
export function ExplainSteps({ steps }: { steps: string[] }) {
  return (
    <ol className="flex flex-col gap-1" data-testid="lab-explain-steps">
      {steps.map((s, i) => (
        <li
          key={i}
          // KaTeX output of model-built formulas
          dangerouslySetInnerHTML={{ __html: katex.renderToString(s, { throwOnError: false }) }}
        />
      ))}
    </ol>
  );
}

/**
 * Frame of every kit lab: the task / free mode switch with «Вернуть числа задачи», the task card
 * with the server check, issue banners and saving. The lab draws its scene through `render`.
 */
export function KitFrame<S extends object>({
  lab,
  code,
  header,
  initial,
  canSave,
  task,
  children,
  render,
  framed = true,
}: KitViewProps<S> & {
  lab: KitLab<S>;
  render: (scene: KitScene<S>) => ReactNode;
  /** The lab block sits in a studio frame that follows the lab theme; off for own studios. */
  framed?: boolean;
}) {
  const t = useTranslations('labs.kit');
  const taskState = useMemo(
    () => (task ? lab.fromPreset({ values: task.link.values, options: task.link.options }) : null),
    [lab, task],
  );
  const [mode, setMode] = useState<LabMode>(task ? 'task' : 'free');
  const [state, setState] = useState<S>(taskState ?? initial);
  const [revealed, setRevealed] = useState(Boolean(task?.answered));
  const solution = useMemo(() => lab.solve(state), [lab, state]);
  const saveStatus = useLabSession(code, state, canSave && mode === 'free');

  const issueText = (i: Issue) => {
    const key = `issue.${i.key}` as 'issue.tooMany';
    return t.has(key) ? t(key, fmtVars(i.vars)) : i.key;
  };
  const hidden = task && mode === 'task' && !revealed ? task.link.ask : null;
  const ask = task ? lab.asks[task.link.ask] : undefined;
  const conceal = useMemo(
    () => concealer(lab, solution.values, hidden),
    [lab, solution.values, hidden],
  );
  const answer = hidden === null ? undefined : solution.values[hidden];
  const unitCode = (task?.link.unit ?? ask?.unit) as keyof typeof KIT_UNIT_KEY | undefined;

  async function onCheck(text: string): Promise<LabCheckView> {
    if (!task) return { status: 'invalid' };
    const r = await checkLabAnswer({ code, instanceId: task.instanceId, answer: text });
    if (r.status === 'denied') return { status: 'invalid' };
    if (r.status === 'limit') return { status: 'limit' };
    if (!('reveal' in r)) return { status: 'invalid' };
    if (r.reveal) setRevealed(true);
    const mistakeKey = `mistake.${r.mistake ?? ''}` as 'mistake.arithmeticMean';
    return {
      status: r.status,
      ...(r.mistake && t.has(mistakeKey) ? { detail: t(mistakeKey) } : {}),
    };
  }

  return (
    <div className="flex flex-col gap-6" data-testid="kit-lab" data-code={code}>
      {header}
      {task ? (
        <LabModeSwitch
          mode={mode}
          onMode={(m) => {
            setMode(m);
            if (m === 'task' && taskState) setState(taskState);
          }}
          onRestore={() => taskState && setState(taskState)}
          canRestore={state !== taskState}
          labels={{
            task: t('mode.task'),
            free: t('mode.free'),
            restore: t('mode.restore'),
            group: t('mode.group'),
          }}
        />
      ) : null}
      {task && mode === 'task' ? (
        <LabTaskCard
          statement={
            <div className="prose-topic" dangerouslySetInnerHTML={{ __html: task.statementHtml }} />
          }
          askLabel={ask?.symbol ?? task.link.ask}
          unit={unitCode ? t(`units.${KIT_UNIT_KEY[unitCode]}` as 'units.m') : ''}
          labels={{
            title: t('task.title'),
            answer: t('task.answer'),
            check: t('task.check'),
            checking: t('task.checking'),
            explain: t('task.explain'),
            status: {
              correct: t('task.status.correct'),
              wrong: t('task.status.wrong'),
              units: t('task.status.units'),
              mistake: t('task.status.mistake'),
              invalid: t('task.status.invalid'),
              blocked: t('task.status.blocked'),
              limit: t('task.status.limit'),
            },
          }}
          onCheck={onCheck}
          explain={
            revealed ? (
              <ExplainSteps steps={solution.explain} />
            ) : (
              <p className="text-text-muted">{t('task.explainLater')}</p>
            )
          }
        />
      ) : null}
      <LabIssues
        items={solution.issues
          // Notes describe the outcome («лёд растаял не весь») and could give the answer away:
          // in task mode they appear only after the answer is revealed.
          .filter((i) => !(hidden && i.kind === 'note'))
          // Accidents stay visible, but a number equal to the answer in them becomes «?».
          .map((i) => (hidden ? concealIssue(i, answer) : i))
          .map((i) => ({ kind: i.kind, text: issueText(i) }))}
        labels={{
          impossible: t('issueKind.impossible'),
          accident: t('issueKind.accident'),
          note: t('issueKind.note'),
        }}
      />
      {framed ? (
        <section
          // One lab theme for every lab (owner decision 13–14.12.2026): dark or light studio.
          className="lab-studio flex flex-col gap-4 rounded-xl bg-bg p-3 text-text shadow-raised sm:p-4"
          data-lab-frame=""
        >
          <div className="flex justify-end">
            <LabThemeToggle />
            <LabFullscreenToggle />
          </div>
          <StudioFrameContext.Provider value={true}>
            {render({ state, setState, solution, mode, hidden, conceal, issueText })}
          </StudioFrameContext.Provider>
        </section>
      ) : (
        render({ state, setState, solution, mode, hidden, conceal, issueText })
      )}
      {mode === 'free' && solution.explain.length ? (
        <details className="rounded-md border border-border p-3">
          <summary className="min-h-11 cursor-pointer text-sm font-medium">
            {t('task.explain')}
          </summary>
          <div className="mt-2 text-sm">
            <ExplainSteps steps={solution.explain} />
          </div>
        </details>
      ) : null}
      {canSave && mode === 'free' && saveStatus !== 'idle' ? (
        <p className="text-xs text-text-muted" aria-live="polite">
          {t(`save.${saveStatus}`)}
        </p>
      ) : null}
      {children}
    </div>
  );
}

const fmtVars = (vars?: Issue['vars']) =>
  Object.fromEntries(
    Object.entries(vars ?? {}).map(([k, v]) => [
      k,
      typeof v === 'number' ? String(Number(v.toPrecision(4))).replace('.', ',') : v,
    ]),
  );
