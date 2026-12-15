'use client';

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { cn } from '../cn.ts';
import { Button } from '../components/button.tsx';

/**
 * Lab kit (ADR-0017, GAME_TEMPLATE.md §8): the parts every lab of the specification shares —
 * the task / free mode switch, the task card with «Мой ответ», issue banners, pointer
 * instruments with honest divisions, time speed and the measurement table. Texts come from the
 * app (i18n); components only lay them out.
 */

export const fmtNum = (n: number, digits = 3) =>
  Number.isFinite(n)
    ? String(Number(n.toFixed(digits)))
        .replace('.', ',')
        .replace('-', '−')
    : '—';

export type LabMode = 'task' | 'free';

export function LabModeSwitch({
  mode,
  onMode,
  labels,
  onRestore,
  canRestore,
}: {
  mode: LabMode;
  onMode: (m: LabMode) => void;
  labels: { task: string; free: string; restore: string; group: string };
  /** «Вернуть числа задачи». */
  onRestore?: () => void;
  canRestore?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="radiogroup"
        aria-label={labels.group}
        className="inline-flex rounded-md border border-border p-0.5"
      >
        {(['task', 'free'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            data-testid={`lab-mode-${m}`}
            onClick={() => onMode(m)}
            className={cn(
              'min-h-11 rounded px-4 text-sm font-medium transition-colors',
              mode === m ? 'bg-accent text-accent-contrast' : 'text-text-muted hover:text-text',
            )}
          >
            {labels[m]}
          </button>
        ))}
      </div>
      {onRestore ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          disabled={!canRestore}
          onClick={onRestore}
          data-testid="lab-restore"
        >
          {labels.restore}
        </Button>
      ) : null}
    </div>
  );
}

export type LabCheckStatus =
  'correct' | 'wrong' | 'units' | 'mistake' | 'invalid' | 'blocked' | 'limit';

export interface LabCheckView {
  status: LabCheckStatus;
  /** Text of a recognised typical mistake. */
  detail?: string;
}

/** Task card: the statement, «Мой ответ» with the unit, the check result and «Как считала модель». */
export function LabTaskCard({
  statement,
  askLabel,
  unit,
  labels,
  onCheck,
  explain,
}: {
  statement: ReactNode;
  askLabel: string;
  unit: string;
  labels: {
    title: string;
    answer: string;
    check: string;
    checking: string;
    explain: string;
    status: Record<LabCheckStatus, string>;
  };
  onCheck: (text: string) => Promise<LabCheckView>;
  /** Model steps; shown only after the first check. */
  explain?: ReactNode;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LabCheckView | null>(null);
  const [checked, setChecked] = useState(false);
  const [open, setOpen] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      setResult(await onCheck(text));
      setChecked(true);
    } finally {
      setBusy(false);
    }
  }
  const ok = result?.status === 'correct';
  const soft =
    result && ['units', 'mistake', 'blocked', 'limit', 'invalid'].includes(result.status);

  return (
    <section
      data-testid="lab-task"
      className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4"
    >
      <h2 className="text-sm font-semibold">{labels.title}</h2>
      <div className="text-sm leading-relaxed">{statement}</div>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <label htmlFor={id} className="flex flex-col gap-1 text-xs text-text-muted">
          {labels.answer} <span className="italic">{askLabel}</span>
          <span className="flex items-center gap-2">
            <input
              id={id}
              inputMode="decimal"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
              data-testid="lab-answer"
              className="font-num min-h-11 w-36 rounded-md border border-border bg-bg px-3 text-base text-text tabular-nums"
            />
            <span className="text-sm text-text">{unit}</span>
          </span>
        </label>
        <Button
          type="submit"
          className="min-h-11"
          disabled={busy || !text.trim()}
          data-testid="lab-check"
        >
          {busy ? labels.checking : labels.check}
        </Button>
      </form>
      {result ? (
        <div
          role="status"
          data-testid="lab-check-result"
          data-status={result.status}
          className={cn(
            'flex gap-2 rounded-md border px-3 py-2 text-sm',
            ok
              ? 'border-success/40 bg-success/10'
              : soft
                ? 'border-warning/40 bg-warning/10'
                : 'border-danger/40 bg-danger/10',
          )}
        >
          <span aria-hidden className={ok ? 'text-success' : soft ? 'text-warning' : 'text-danger'}>
            {ok ? '✓' : soft ? '!' : '✗'}
          </span>
          <span>
            {labels.status[result.status]}
            {result.detail ? <> {result.detail}</> : null}
          </span>
        </div>
      ) : null}
      {explain && checked ? (
        <div>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="min-h-11 text-sm font-medium text-accent underline-offset-4 hover:underline"
            data-testid="lab-explain-toggle"
          >
            {labels.explain}
          </button>
          {open ? (
            <div className="mt-2 text-sm" data-testid="lab-explain">
              {explain}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export interface LabIssueView {
  kind: 'impossible' | 'accident' | 'note';
  text: string;
}

/** «Так быть не может» (blocks the run), accidents and yellow notes about inexact formulas. */
export function LabIssues({
  items,
  labels,
}: {
  items: LabIssueView[];
  labels: { impossible: string; accident: string; note: string };
}) {
  if (!items.length) return null;
  const order = { impossible: 0, accident: 1, note: 2 } as const;
  return (
    <ul className="flex flex-col gap-2" data-testid="lab-issues">
      {[...items]
        .sort((a, b) => order[a.kind] - order[b.kind])
        .map((it, i) => (
          <li
            key={`${it.kind}-${i}`}
            data-kind={it.kind}
            className={cn(
              'rounded-md border px-3 py-2 text-sm',
              it.kind === 'impossible' && 'border-danger/50 bg-danger/10',
              it.kind === 'accident' && 'border-warning/50 bg-warning/15',
              it.kind === 'note' && 'border-warning/40 bg-warning/10',
            )}
          >
            {/* The live role sits inside the item: a list may hold only list items. */}
            <div role={it.kind === 'impossible' ? 'alert' : 'status'}>
              <span className="font-semibold">{labels[it.kind]}</span> {it.text}
            </div>
          </li>
        ))}
    </ul>
  );
}

export interface InstrumentReadingView {
  shown: number;
  division: number;
  overflow: boolean;
  reversed: boolean;
  burnt: boolean;
}

/**
 * Pointer instrument: an arc scale with the range's divisions, the needle at the reading (at the
 * end on overflow, left of zero on reversed polarity) and a digital line under it.
 */
export function InstrumentDial({
  name,
  symbol,
  unit,
  reading,
  min = 0,
  max,
  ranges,
  range,
  onRange,
  labels,
  digits = 2,
}: {
  name: string;
  symbol: string;
  unit: string;
  reading: InstrumentReadingView;
  min?: number;
  max: number;
  ranges?: number[];
  range?: number;
  onRange?: (i: number) => void;
  labels: { overflow: string; burnt: string; reversed: string; range: string };
  digits?: number;
}) {
  const W = 168;
  const H = 104;
  const cx = W / 2;
  const cy = 92;
  const R = 70;
  const a0 = (-150 * Math.PI) / 180;
  const a1 = (-30 * Math.PI) / 180;
  const at = (v: number) => a0 + ((v - min) / (max - min || 1)) * (a1 - a0);
  const pt = (a: number, r: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  const majors = 5;
  const value = reading.burnt ? min : reading.reversed ? min - (max - min) * 0.06 : reading.shown;
  const needle = reading.overflow && !reading.reversed ? max + (max - min) * 0.03 : value;
  const [nx, ny] = pt(at(needle), R - 8);
  const state = reading.burnt
    ? labels.burnt
    : reading.overflow
      ? labels.overflow
      : reading.reversed
        ? labels.reversed
        : null;

  return (
    <figure
      className={cn(
        'flex flex-col items-center gap-1 rounded-md border border-border bg-surface-muted p-2',
        reading.burnt && 'opacity-70',
      )}
      data-testid={`instrument-${symbol}`}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-40"
        role="img"
        aria-label={`${name}: ${fmtNum(reading.shown, digits)} ${unit}${state ? `, ${state}` : ''}`}
      >
        <path
          d={`M${pt(a0, R).join(',')} A${R},${R} 0 0 1 ${pt(a1, R).join(',')}`}
          fill="none"
          className="stroke-text-muted"
          strokeWidth="1.5"
        />
        {Array.from({ length: majors + 1 }, (_, i) => {
          const v = min + ((max - min) * i) / majors;
          const [x1, y1] = pt(at(v), R);
          const [x2, y2] = pt(at(v), R - 9);
          const [tx, ty] = pt(at(v), R - 20);
          return (
            <g key={i}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="stroke-text" strokeWidth="1.5" />
              <text
                x={tx}
                y={ty + 3}
                textAnchor="middle"
                className="font-num fill-text-muted"
                fontSize="9"
              >
                {fmtNum(v, 2)}
              </text>
            </g>
          );
        })}
        <text
          x={cx}
          y={cy - 26}
          textAnchor="middle"
          className="fill-text"
          fontSize="13"
          fontStyle="italic"
        >
          {symbol}
        </text>
        <line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          className={reading.burnt ? 'stroke-text-muted' : 'stroke-danger'}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="4" className="fill-text" />
      </svg>
      <figcaption className="flex flex-col items-center text-xs">
        <span className="text-text-muted">{name}</span>
        <span className="font-num text-base font-semibold tabular-nums" aria-live="polite">
          {reading.burnt
            ? '—'
            : reading.overflow
              ? 'OL'
              : fmtNum(reading.reversed ? -reading.shown : reading.shown, digits)}{' '}
          <span className="font-normal text-text-muted">{unit}</span>
        </span>
        {state ? (
          <span className={reading.burnt ? 'text-danger' : 'text-warning'}>{state}</span>
        ) : null}
      </figcaption>
      {ranges && ranges.length > 1 && onRange ? (
        <div role="radiogroup" aria-label={labels.range} className="flex gap-1">
          {ranges.map((r, i) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={range === i}
              onClick={() => onRange(i)}
              className={cn(
                'font-num min-h-11 min-w-11 rounded border px-2 text-xs',
                range === i
                  ? 'border-accent bg-accent text-accent-contrast'
                  : 'border-border text-text-muted',
              )}
            >
              {fmtNum(r, 2)}
            </button>
          ))}
        </div>
      ) : null}
    </figure>
  );
}

export const LAB_SPEEDS = [0.1, 0.5, 1, 2] as const;

/** Time speed (×0,1 … ×2) and pause; the model result does not depend on it. */
export function LabSpeed({
  speed,
  onSpeed,
  running,
  onToggle,
  labels,
}: {
  speed: number;
  onSpeed: (s: number) => void;
  running: boolean;
  onToggle: () => void;
  labels: { play: string; pause: string; speed: string };
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" className="min-h-11" onClick={onToggle} data-testid="lab-play">
        {running ? labels.pause : labels.play}
      </Button>
      <div
        role="radiogroup"
        aria-label={labels.speed}
        className="inline-flex rounded-md border border-border p-0.5"
      >
        {LAB_SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={speed === s}
            onClick={() => onSpeed(s)}
            className={cn(
              'font-num min-h-11 min-w-11 rounded px-2 text-sm',
              speed === s ? 'bg-accent text-accent-contrast' : 'text-text-muted hover:text-text',
            )}
          >
            ×{fmtNum(s, 1)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Measurement table with CSV export. */
export function LabTable({
  caption,
  header,
  rows,
  digits = 3,
  csv,
  fileName,
  labels,
}: {
  caption: string;
  header: string[];
  rows: number[][];
  digits?: number;
  csv: () => string;
  fileName: string;
  labels: { download: string; empty: string };
}) {
  function download() {
    const blob = new Blob(['﻿', csv()], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto">
        <table className="font-num w-full text-sm tabular-nums" data-testid="lab-table">
          <caption className="mb-1 text-left text-sm font-medium text-text-muted">
            {caption}
          </caption>
          <thead>
            <tr>
              {header.map((h) => (
                <th
                  key={h}
                  scope="col"
                  className="border-b border-border px-2 py-1 text-left font-medium"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j} className="border-b border-border/60 px-2 py-1">
                      {fmtNum(v, digits)}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={header.length} className="px-2 py-2 text-text-muted">
                  {labels.empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          disabled={!rows.length}
          onClick={download}
        >
          {labels.download}
        </Button>
      </div>
    </div>
  );
}
