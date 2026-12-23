'use client';

import type { ReactNode } from 'react';
import { LabStage } from './stage.tsx';

/**
 * Lab frame on the lab stage (stage.tsx): the title block, the workspace and the floating
 * parameter panel, then the cards. What goes below the lab (instructions, questions,
 * navigation) stays outside the frame.
 */
export function GameLayout({
  header,
  workspace,
  panel,
  panelTitle,
  showPanelLabel,
  hidePanelLabel,
  toolbar,
  cards,
  more,
  label,
  children,
}: {
  header: ReactNode;
  workspace: ReactNode;
  panel: ReactNode;
  panelTitle: string;
  showPanelLabel: string;
  hidePanelLabel: string;
  /** View tools (3D/2D, theme, full screen) under the title block. */
  toolbar?: ReactNode;
  /** Card row under the scene (LabCards). */
  cards?: ReactNode;
  /** More of the lab inside the frame, under the cards. */
  more?: ReactNode;
  /** Accessible name of the lab block. */
  label?: string;
  /** Content below the lab (instructions, questions, navigation). */
  children?: ReactNode;
}) {
  return (
    <div>
      <LabStage
        label={label ?? panelTitle}
        intro={header}
        toolbar={toolbar}
        scene={workspace}
        panel={{
          title: panelTitle,
          content: panel,
          showLabel: showPanelLabel,
          hideLabel: hidePanelLabel,
        }}
        cards={cards}
      >
        {more}
      </LabStage>
      {children ? <div className="mt-10 flex flex-col gap-10">{children}</div> : null}
    </div>
  );
}

export function GameHeader({
  title,
  subject,
  meta,
  badge,
  exit,
}: {
  title: string;
  subject: ReactNode;
  meta?: ReactNode;
  badge?: ReactNode;
  exit?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
          {subject}
          {meta}
          {badge}
        </div>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight break-words">{title}</h1>
      </div>
      {exit ? <div className="shrink-0">{exit}</div> : null}
    </header>
  );
}

export function GameInstructions({
  title,
  goalLabel,
  goal,
  stepsLabel,
  steps,
  assumptionsLabel,
  assumptions,
}: {
  title: string;
  goalLabel: string;
  goal: string;
  stepsLabel: string;
  steps: string[];
  assumptionsLabel: string;
  assumptions: string[];
}) {
  return (
    <section aria-labelledby="lab-instructions" className="max-w-3xl">
      <h2 id="lab-instructions" className="text-2xl font-semibold tracking-tight">
        {title}
      </h2>
      <dl className="mt-4 flex flex-col gap-4">
        <div>
          <dt className="font-medium">{goalLabel}</dt>
          <dd className="mt-1 text-text-muted">{goal}</dd>
        </div>
        {steps.length ? (
          <div>
            <dt className="font-medium">{stepsLabel}</dt>
            <dd className="mt-1">
              <ol className="list-decimal pl-5 text-text-muted">
                {steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </dd>
          </div>
        ) : null}
        <div>
          <dt className="font-medium">{assumptionsLabel}</dt>
          <dd className="mt-1">
            <ul className="list-disc pl-5 text-text-muted">
              {assumptions.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function GameHints({ title, hints }: { title: string; hints: string[] }) {
  if (!hints.length) return null;
  return (
    <section aria-labelledby="lab-hints" className="max-w-3xl">
      <h2 id="lab-hints" className="text-xl font-semibold">
        {title}
      </h2>
      <div className="mt-3 flex flex-col gap-2">
        {hints.map((h, i) => (
          <details key={i} className="rounded-md border border-border bg-surface px-4 py-2">
            <summary className="min-h-9 cursor-pointer py-1 font-medium">
              {title} {i + 1}
            </summary>
            <p className="pb-2 text-text-muted">{h}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function GameNavigation({ children }: { children: ReactNode }) {
  return (
    <nav
      className="flex flex-wrap gap-3 border-t border-border pt-6 [&>a]:max-w-full [&>a]:py-2 [&>a]:whitespace-normal"
      aria-label="lab"
    >
      {children}
    </nav>
  );
}
