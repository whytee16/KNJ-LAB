'use client';

import { concealer, concealIssue, type Issue, type KitLab, type KitSolution } from '@knj/lab-kit';
import type { PromptLab } from '@knj/task-engine';
import {
  LabIssues,
  LabModeSwitch,
  LabStage,
  LabTaskCard,
  type LabCheckView,
  type LabMode,
} from '@knj/ui/game';
import katex from 'katex';
import { useTranslations } from 'next-intl';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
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

/**
 * What a kit lab puts on the lab stage (stage.tsx): the experiment, its parameter panel and the
 * card row. A lab may still return one block: it then fills the stage next to the title.
 */
export interface KitStageSlots {
  scene: ReactNode;
  panel?: ReactNode;
  /** Panel title; «Параметры» by default. */
  panelTitle?: string;
  cards?: ReactNode;
  /** More of the lab inside the frame, under the cards. */
  more?: ReactNode;
  /** Extra view tools next to theme and full screen (e.g. 3D/2D). */
  toolbar?: ReactNode;
}

const isSlots = (x: unknown): x is KitStageSlots =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && 'scene' in x && !('$$typeof' in x);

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
  render: (scene: KitScene<S>) => ReactNode | KitStageSlots;
  /** The lab block sits on the lab stage that follows the lab theme; off for own studios. */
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

  const lt = useTranslations('labs');
  const notice = (
    <>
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
    </>
  );
  const after = (
    <>
      {mode === 'free' && solution.explain.length ? (
        <details className="rounded-[20px] border border-border/80 bg-surface p-4">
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
    </>
  );
  const scene: KitScene<S> = { state, setState, solution, mode, hidden, conceal, issueText };

  if (!framed) {
    // Own studio (the free board): it builds its stage itself and gets the notices to show.
    return (
      <div className="flex flex-col gap-10" data-testid="kit-lab" data-code={code}>
        <KitNoticeContext.Provider value={{ header, notice, after }}>
          {render(scene) as ReactNode}
        </KitNoticeContext.Provider>
        {children}
      </div>
    );
  }

  const out = render(scene);
  const slots: KitStageSlots = isSlots(out) ? out : { scene: out };
  return (
    <div className="flex flex-col gap-10" data-testid="kit-lab" data-code={code}>
      <LabStage
        label={lt('workspace')}
        intro={header}
        toolbar={
          <>
            {slots.toolbar}
            <LabThemeToggle />
            <LabFullscreenToggle />
          </>
        }
        scene={slots.scene}
        panel={
          slots.panel
            ? {
                title: slots.panelTitle ?? lt('panelTitle'),
                content: slots.panel,
                showLabel: lt('showPanel'),
                hideLabel: lt('hidePanel'),
              }
            : undefined
        }
        notice={notice}
        cards={slots.cards}
      >
        {slots.more}
        {after}
      </LabStage>
      {children}
    </div>
  );
}

/**
 * The lab stage of a kit lab that lays out its own parts (framed=false): the frame's title block,
 * notices and explanation go around the lab's scene, panel and cards.
 */
export function KitStage({
  scene,
  panel,
  panelTitle,
  cards,
  toolbar,
  children,
}: KitStageSlots & { children?: ReactNode }) {
  const frame = useContext(KitNoticeContext);
  const lt = useTranslations('labs');
  return (
    <LabStage
      label={lt('workspace')}
      intro={frame.header}
      toolbar={
        <>
          {toolbar}
          <LabThemeToggle />
          <LabFullscreenToggle />
        </>
      }
      scene={scene}
      panel={
        panel
          ? {
              title: panelTitle ?? lt('panelTitle'),
              content: panel,
              showLabel: lt('showPanel'),
              hideLabel: lt('hidePanel'),
            }
          : undefined
      }
      notice={frame.notice}
      cards={cards}
    >
      {children}
      {frame.after}
    </LabStage>
  );
}

/** For an own studio (framed=false): the title block and the frame's notices to place. */
export const KitNoticeContext = createContext<{
  header: ReactNode;
  notice: ReactNode;
  after: ReactNode;
}>({ header: null, notice: null, after: null });

const fmtVars = (vars?: Issue['vars']) =>
  Object.fromEntries(
    Object.entries(vars ?? {}).map(([k, v]) => [
      k,
      typeof v === 'number' ? String(Number(v.toPrecision(4))).replace('.', ',') : v,
    ]),
  );
