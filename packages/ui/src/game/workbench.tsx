'use client';

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { StudioFrameContext } from './studio-frame.ts';
import { cn } from '../cn.ts';
import { LabIcons, type LabIconName } from './icons.tsx';

/*
 * Lab workbench (docs/lab-design-system.md): one layout for every lab so that mechanics, optics
 * and circuits look like parts of one product.
 *   left   — tool rail (navigation mode, what is drawn: forces, dimensions, angles, axes);
 *   centre — the scene with the transport bar under it (run, pause, timeline, camera);
 *   right  — panels: parameters, forces with values, measurements.
 * On phones: scene, tools in a row, transport, then the panels.
 * The workbench keeps the main palette; .lab-theme adds grid, materials and the number font.
 */

const FullscreenContext = createContext<{
  available: boolean;
  active: boolean;
  toggle: () => void;
}>({ available: false, active: false, toggle: () => {} });

export function LabWorkbench({
  label,
  tools,
  stage,
  transport,
  side,
  beneath,
  children,
}: {
  label: string;
  tools: ReactNode;
  stage: ReactNode;
  transport: ReactNode;
  side: ReactNode;
  /** Under the transport bar, in the scene column (state of the experiment, key results). */
  beneath?: ReactNode;
  /** Content of the lab under the workbench area (results, steps, charts), in the lab palette. */
  children?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [available, setAvailable] = useState(false);
  const [active, setActive] = useState(false);
  useEffect(() => {
    setAvailable(Boolean(document.fullscreenEnabled));
    const onChange = () => setActive(document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void ref.current?.requestFullscreen();
  };
  return (
    <StudioFrameContext.Provider value={true}>
      <FullscreenContext.Provider value={{ available, active, toggle }}>
        <section
          ref={ref}
          aria-label={label}
          data-testid="lab-workbench"
          className={cn(
            // The lab theme (dark or light) applies here too, as in every lab studio.
            'lab-theme lab-studio flex flex-col gap-4 rounded-md border border-border bg-bg p-2 text-text sm:p-3',
            active && 'overflow-y-auto p-4',
          )}
        >
          {/* Phones: scene, tools, panels, then the results. Desktop: three columns. */}
          <div className="grid gap-3 lg:grid-cols-[auto_minmax(0,1fr)_20rem] lg:items-start">
            <div className="order-2 min-w-0 lg:col-start-1 lg:row-start-1">{tools}</div>
            <div className="order-1 flex min-w-0 flex-col gap-2 lg:col-start-2 lg:row-start-1">
              {stage}
              {transport}
            </div>
            <div className="order-3 flex min-w-0 flex-col gap-3 lg:col-start-3 lg:row-span-2 lg:row-start-1">
              {side}
            </div>
            {beneath ? (
              <div className="order-4 flex min-w-0 flex-col gap-4 px-1 lg:col-start-2 lg:row-start-2 lg:mt-2">
                {beneath}
              </div>
            ) : null}
          </div>
          {children ? <div className="flex flex-col gap-4 px-1 pb-1">{children}</div> : null}
        </section>
      </FullscreenContext.Provider>
    </StudioFrameContext.Provider>
  );
}

/** Vertical tool rail on desktop, a scrollable row on phones. */
export function LabToolRail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'flex gap-1 overflow-x-auto rounded-md border border-border bg-surface p-1',
        'lg:w-20 lg:flex-col lg:overflow-visible',
      )}
    >
      {children}
    </div>
  );
}

export function LabToolDivider() {
  return (
    <div
      aria-hidden="true"
      className="mx-1 w-px shrink-0 bg-border lg:mx-2 lg:my-1 lg:h-px lg:w-auto"
    />
  );
}

const toolClass = cn(
  'relative flex min-h-14 min-w-16 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-md px-1.5 py-1.5',
  'text-center text-[0.75rem] leading-tight text-text-muted transition-colors duration-150 ease-out hover:bg-surface-muted hover:text-text',
  'has-[:checked]:bg-accent has-[:checked]:text-accent-contrast',
  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
);

// The real input covers the whole tool (invisible): clicks, labels and tests reach it directly.
const toolInput = 'absolute inset-0 z-10 m-0 cursor-pointer appearance-none rounded-md opacity-0';

/** On/off tool (what is drawn). A real checkbox, so labels, keyboard and tests work as usual. */
export function LabToggleTool({
  icon,
  label,
  ariaLabel,
  checked,
  onChange,
}: {
  icon: LabIconName;
  label: string;
  /** Full name when the visible label is a short one. */
  ariaLabel?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const Icon = LabIcons[icon];
  return (
    <label className={toolClass}>
      <input
        type="checkbox"
        className={toolInput}
        aria-label={ariaLabel}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <Icon />
      <span>{label}</span>
    </label>
  );
}

/** One of several modes (rotate / move the view). A real radio button. */
export function LabModeTool({
  icon,
  label,
  name,
  checked,
  onSelect,
}: {
  icon: LabIconName;
  label: string;
  name: string;
  checked: boolean;
  onSelect: () => void;
}) {
  const Icon = LabIcons[icon];
  return (
    <label className={toolClass}>
      <input type="radio" name={name} className={toolInput} checked={checked} onChange={onSelect} />
      <Icon />
      <span>{label}</span>
    </label>
  );
}

/** Collapsible panel of the right column. */
export function LabPanel({
  title,
  icon,
  children,
  testId,
}: {
  title: string;
  icon?: LabIconName;
  children: ReactNode;
  testId?: string;
}) {
  const [open, setOpen] = useState(true);
  const id = useId();
  const Icon = icon ? LabIcons[icon] : null;
  const Chevron = LabIcons.chevron;
  return (
    <section
      aria-labelledby={`${id}-h`}
      data-testid={testId}
      className="rounded-md border border-border bg-surface"
    >
      <h2 id={`${id}-h`} className="text-sm font-semibold">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 w-full items-center gap-2 rounded-md px-3 text-left hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-accent"
        >
          {Icon ? (
            <span className="text-accent">
              <Icon />
            </span>
          ) : null}
          <span className="flex-1">{title}</span>
          <span
            className={cn(
              'text-text-muted transition-transform duration-200',
              !open && '-rotate-90',
            )}
          >
            <Chevron />
          </span>
        </button>
      </h2>
      <div id={id} hidden={!open} className="border-t border-border px-3 py-3">
        {children}
      </div>
    </section>
  );
}

export interface LegendItem {
  id: string;
  label: string;
  symbol: string;
  value: string;
  unit: string;
  /** Colour of the vector in the scene (a CSS colour from the tokens). */
  color: string;
}

/** Forces (or rays, currents) with the same colours as in the scene, and their values. */
export function LabLegend({ items }: { items: LegendItem[] }) {
  return (
    <dl className="flex flex-col gap-1.5 text-sm" aria-live="polite">
      {items.map((it) => (
        <div key={it.id} className="flex items-center gap-2" data-testid={`legend-${it.id}`}>
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-full"
            style={{ background: it.color }}
          />
          <dt className="min-w-0 flex-1 text-text-muted">
            {it.label} <span className="italic">{it.symbol}</span>
          </dt>
          <dd className="font-num font-semibold">
            {it.value} <span className="font-normal text-text-muted">{it.unit}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export interface ValueItem {
  id: string;
  label: string;
  symbol?: string;
  value: string;
  unit: string;
}

/** Plain list of measured values (lengths, time, speed). */
export function LabValues({ items }: { items: ValueItem[] }) {
  return (
    <dl className="flex flex-col gap-1.5 text-sm">
      {items.map((it) => (
        <div key={it.id} className="flex items-baseline gap-2" data-testid={`value-${it.id}`}>
          <dt className="min-w-0 flex-1 text-text-muted">
            {it.label} {it.symbol ? <span className="italic">{it.symbol}</span> : null}
          </dt>
          <dd className="font-num font-semibold">
            {it.value} <span className="font-normal text-text-muted">{it.unit}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function IconButton({
  icon,
  label,
  onClick,
  primary,
  disabled,
}: {
  icon: LabIconName;
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const Icon = LabIcons[icon];
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-md transition-[background-color,transform] duration-150 ease-out active:translate-y-px disabled:opacity-40',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        primary
          ? 'rounded-full bg-accent text-accent-contrast hover:bg-accent-hover'
          : 'text-text hover:bg-surface-muted',
      )}
    >
      <Icon />
    </button>
  );
}

/**
 * Transport bar under the scene: run / pause, back to the start, reset of the parameters,
 * a timeline over model time, and camera buttons. Static scenes pass `duration = 0`.
 */
export function LabTransport({
  running,
  onRun,
  onPause,
  onToStart,
  onReset,
  tau,
  duration,
  onSeek,
  formatTime,
  camera,
  labels,
}: {
  running: boolean;
  onRun: () => void;
  onPause: () => void;
  onToStart: () => void;
  onReset: () => void;
  tau: number;
  duration: number;
  onSeek: (tau: number) => void;
  /** "1,2 с / 5,0 с" */
  formatTime: (tau: number, duration: number) => string;
  /** Camera buttons; left out when the 2D view is shown. */
  camera?: { onDefault: () => void; onZoomIn: () => void; onZoomOut: () => void };
  labels: {
    run: string;
    pause: string;
    toStart: string;
    reset: string;
    timeline: string;
    defaultView: string;
    zoomIn: string;
    zoomOut: string;
    fullscreen: string;
    exitFullscreen: string;
    transport: string;
  };
}) {
  const fs = useContext(FullscreenContext);
  const timed = duration > 0;
  return (
    <div
      role="group"
      aria-label={labels.transport}
      data-testid="lab-transport"
      className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-surface p-1"
    >
      {timed ? (
        <>
          {running ? (
            <IconButton icon="pause" label={labels.pause} onClick={onPause} primary />
          ) : (
            <IconButton icon="play" label={labels.run} onClick={onRun} primary />
          )}
          <IconButton icon="toStart" label={labels.toStart} onClick={onToStart} />
        </>
      ) : null}
      <IconButton icon="reset" label={labels.reset} onClick={onReset} />
      {timed ? (
        <div className="order-last flex min-w-0 basis-full items-center gap-3 px-2 sm:order-none sm:basis-auto sm:flex-1">
          <input
            type="range"
            aria-label={labels.timeline}
            aria-valuetext={formatTime(tau, duration)}
            min={0}
            max={duration}
            step={duration / 200}
            value={tau}
            onChange={(e) => onSeek(Number(e.target.value))}
            className="h-11 min-w-0 flex-1 accent-[var(--accent)]"
          />
          <span className="font-num shrink-0 text-sm text-text-muted" data-testid="lab-time">
            {formatTime(tau, duration)}
          </span>
        </div>
      ) : (
        <div className="flex-1" />
      )}
      {camera ? (
        <div className="flex items-center gap-0.5 border-l border-border pl-1">
          <IconButton icon="view" label={labels.defaultView} onClick={camera.onDefault} />
          {/* Phones zoom with two fingers; the buttons are for mouse and keyboard. */}
          <span className="hidden items-center gap-0.5 sm:flex">
            <IconButton icon="zoomOut" label={labels.zoomOut} onClick={camera.onZoomOut} />
            <IconButton icon="zoomIn" label={labels.zoomIn} onClick={camera.onZoomIn} />
          </span>
        </div>
      ) : null}
      {fs.available ? (
        <IconButton
          icon={fs.active ? 'exitFullscreen' : 'fullscreen'}
          label={fs.active ? labels.exitFullscreen : labels.fullscreen}
          onClick={fs.toggle}
        />
      ) : null}
    </div>
  );
}
