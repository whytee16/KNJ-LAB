'use client';

import { ChevronUp, Lightbulb, Play, SlidersHorizontal } from 'lucide-react';
import { Children, createContext, useId, useState, type ReactNode } from 'react';
import { StudioFrameContext } from './studio-frame.ts';
import { cn } from '../cn.ts';

/*
 * Lab stage (owner decision 17.12.2026, references «Wave / Optics / Geometry / Probability»):
 * one look for every lab, physics and mathematics alike.
 *   top    — the lab's title block on the left (back link, subject, serif title, short goal,
 *            «Теория»), the experiment in the middle, a floating parameter panel on the right;
 *   bottom — a row of cards: observations (big numbers), a chart, what the model says.
 * The whole block is a lab studio: it follows the one platform theme (dark or light).
 * On narrower screens the title block goes on top, then the scene, the panel and the cards.
 */

/** True inside a lab stage: scenes take the taller stage height. */
export const LabStageContext = createContext(false);

export function LabStage({
  label,
  intro,
  toolbar,
  scene,
  panel,
  cards,
  notice,
  children,
  className,
  testId,
}: {
  label: string;
  /** Title block of the lab (LabIntro, built by the page). */
  intro: ReactNode;
  /** Small view tools under the title block: 3D/2D, theme, full screen. */
  toolbar?: ReactNode;
  /** The experiment itself. */
  scene: ReactNode;
  /** Floating parameter panel; without it the scene takes the whole width. */
  panel?: {
    title: string;
    content: ReactNode;
    showLabel: string;
    hideLabel: string;
  };
  /** Row of cards under the scene (LabCards). */
  cards?: ReactNode;
  /** Between the scene and the cards: the task, accidents and notes of the model. */
  notice?: ReactNode;
  /** The rest of the lab inside the frame: more results, steps, extra charts. */
  children?: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <section
      aria-label={label}
      data-lab-frame=""
      data-testid={testId}
      className={cn(
        'lab-studio lab-theme flex flex-col gap-4 rounded-[28px] bg-bg p-2 text-text shadow-raised sm:p-5',
        className,
      )}
    >
      <StudioFrameContext.Provider value={true}>
        <LabStageContext.Provider value={true}>
          <div
            className={cn(
              'grid grid-cols-[minmax(0,1fr)] gap-4 lg:items-start',
              panel
                ? 'lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[17rem_minmax(0,1fr)_20rem]'
                : 'xl:grid-cols-[17rem_minmax(0,1fr)]',
            )}
          >
            <div
              className={cn(
                'flex min-w-0 flex-col gap-5 px-1 pt-1 sm:px-2',
                panel ? 'lg:col-span-2 xl:col-span-1' : null,
                'xl:sticky xl:top-4',
              )}
            >
              {intro}
              {toolbar ? (
                <div className="flex flex-wrap items-center gap-2" data-testid="lab-toolbar">
                  {toolbar}
                </div>
              ) : null}
            </div>
            <div className="relative min-w-0">{scene}</div>
            {panel ? <StagePanel {...panel} /> : null}
          </div>
          {notice ? <div className="flex flex-col gap-4">{notice}</div> : null}
          {cards}
          {children ? (
            <div className="flex flex-col gap-6 px-1 pb-1 sm:px-2">{children}</div>
          ) : null}
        </LabStageContext.Provider>
      </StudioFrameContext.Provider>
    </section>
  );
}

function StagePanel({
  title,
  content,
  showLabel,
  hideLabel,
}: {
  title: string;
  content: ReactNode;
  showLabel: string;
  hideLabel: string;
}) {
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <aside
      aria-label={title}
      data-testid="lab-panel"
      className="rounded-[20px] border border-border/80 bg-surface/90 shadow-card backdrop-blur-md lg:sticky lg:top-4"
    >
      <div className="flex min-h-12 items-center justify-between gap-3 py-1 pr-2 pl-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <span className="grid size-6 place-items-center rounded-full bg-accent/15 text-accent">
            <SlidersHorizontal aria-hidden="true" size={14} strokeWidth={2} />
          </span>
          {title}
        </h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          aria-label={`${open ? hideLabel : showLabel} ${title.toLocaleLowerCase()}`}
          title={open ? hideLabel : showLabel}
          onClick={() => setOpen((o) => !o)}
          className="grid size-11 place-items-center rounded-full text-text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-text"
        >
          <ChevronUp
            aria-hidden="true"
            size={18}
            className={cn('transition-transform duration-150', open ? null : 'rotate-180')}
          />
        </button>
      </div>
      <div
        id={id}
        hidden={!open}
        className="px-4 pb-4 lg:max-h-[min(78svh,720px)] lg:overflow-y-auto"
      >
        {content}
      </div>
    </aside>
  );
}

/**
 * Title block of a lab: back link, subject, serif title, short goal and «Теория», which leads to
 * the instructions under the lab.
 */
export function LabIntro({
  back,
  subject,
  meta,
  title,
  description,
  theory,
}: {
  back?: ReactNode;
  subject: string;
  meta?: ReactNode;
  title: string;
  description?: string;
  theory?: { href: string; label: string };
}) {
  return (
    <header className="flex min-w-0 flex-col items-start gap-3" data-testid="lab-intro">
      {back}
      <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 font-medium text-accent">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
          {subject}
        </span>
        {meta}
      </div>
      <h1 className="font-display text-[clamp(1.75rem,1.1rem+1.3vw,2.25rem)] leading-[1.08] font-medium tracking-tight text-balance break-words hyphens-auto">
        {title}
      </h1>
      {description ? (
        <p className="line-clamp-5 text-sm leading-relaxed text-text-muted">{description}</p>
      ) : null}
      {theory ? (
        <a
          href={theory.href}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-accent/50 bg-accent/10 px-4 text-sm font-semibold text-accent transition-colors duration-150 hover:bg-accent/20"
        >
          <Play aria-hidden="true" size={14} fill="currentColor" />
          {theory.label}
        </a>
      ) : null}
    </header>
  );
}

/** Row of cards under the scene: observations, a chart, what the model says. */
export function LabCards({ children }: { children: ReactNode }) {
  const count = Children.toArray(children).filter(Boolean).length;
  return (
    <div
      className={cn(
        'grid grid-cols-[minmax(0,1fr)] gap-4 lg:items-stretch',
        count >= 3 && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)_minmax(0,1fr)]',
        count === 2 && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]',
      )}
    >
      {children}
    </div>
  );
}

export function LabCard({
  title,
  icon,
  children,
  className,
  testId,
}: {
  title?: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <section
      data-testid={testId}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-[20px] border border-border/80 bg-surface p-4 shadow-card',
        className,
      )}
    >
      {title ? (
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          {icon}
          {title}
        </h3>
      ) : null}
      {children}
    </section>
  );
}

export interface Observation {
  id: string;
  label: string;
  symbol?: string;
  value: string;
  unit?: string;
}

/** Key numbers of the experiment, large (references: «Observations», «Properties»). */
export function LabObservations({ title, items }: { title: string; items: Observation[] }) {
  return (
    <LabCard title={title} testId="lab-observations">
      <dl
        aria-live="polite"
        className={cn(
          'grid gap-x-4 gap-y-3 border-t border-border/70 pt-3',
          items.length > 3 ? 'grid-cols-2' : 'grid-cols-3',
        )}
      >
        {items.map((o) => (
          <div key={o.id} className="min-w-0" data-testid={`readout-${o.id}`}>
            <dt className="text-xs text-text-muted">
              {o.label} {o.symbol ? <span className="italic">{o.symbol}</span> : null}
            </dt>
            <dd className="font-num mt-1 text-xl font-semibold tabular-nums">
              {o.value}
              {o.unit ? (
                <span className="ml-1 text-sm font-normal text-text-muted">{o.unit}</span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </LabCard>
  );
}

/** Chart card with tabs when the lab has several charts (references: «Wave Pattern / Interference»). */
export function LabChartCard({
  tabs,
  label,
}: {
  tabs: { id: string; label: string; content: ReactNode }[];
  label: string;
}) {
  const [current, setCurrent] = useState(tabs[0]?.id);
  const shown = tabs.find((t) => t.id === current) ?? tabs[0];
  const id = useId();
  return (
    <LabCard testId="lab-chart-card">
      {tabs.length > 1 ? (
        <div role="tablist" aria-label={label} className="flex flex-wrap gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${id}-${t.id}`}
              aria-selected={t.id === shown?.id}
              aria-controls={`${id}-panel`}
              onClick={() => setCurrent(t.id)}
              className={cn(
                'min-h-9 rounded-full px-3 text-sm transition-colors duration-150',
                t.id === shown?.id
                  ? 'bg-accent/15 font-semibold text-accent'
                  : 'text-text-muted hover:bg-surface-muted hover:text-text',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : null}
      <div
        id={`${id}-panel`}
        role={tabs.length > 1 ? 'tabpanel' : undefined}
        aria-labelledby={tabs.length > 1 && shown ? `${id}-${shown.id}` : undefined}
        // With tabs the tab names the chart: its own caption stays for screen readers only.
        className={cn('min-w-0', tabs.length > 1 && '[&_[data-chart-title]]:sr-only')}
      >
        {shown?.content}
      </div>
    </LabCard>
  );
}

/** What the model says about the experiment now (references: «Tip», «Key Insights»). */
export function LabInsight({
  title,
  children,
  formula,
}: {
  title: string;
  children: ReactNode;
  /** A key formula of the lab, set in the number face. */
  formula?: { label: string; content: ReactNode };
}) {
  return (
    <LabCard
      title={title}
      testId="lab-insight"
      icon={
        <span className="grid size-6 place-items-center rounded-full bg-warning/15 text-warning">
          <Lightbulb aria-hidden="true" size={14} strokeWidth={2} />
        </span>
      }
    >
      <div className="flex flex-col gap-2 text-sm leading-relaxed text-text-muted">{children}</div>
      {formula ? (
        <div className="mt-auto rounded-[12px] border border-border/70 bg-bg px-4 py-3 text-center">
          <p className="text-xs text-text-muted">{formula.label}</p>
          <p className="font-num mt-1 text-lg text-success">{formula.content}</p>
        </div>
      ) : null}
    </LabCard>
  );
}
