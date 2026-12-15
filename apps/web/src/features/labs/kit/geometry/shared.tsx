'use client';

import { exactForm } from '@knj/geometry';
import { fmtNum } from '@knj/ui/game';
import { cn } from '@knj/ui';
import type { ReactNode } from 'react';

/** Next free point name: M, N, K, L, P… then M1, N1… (letters of school drawings). */
export function nextName(used: Iterable<string>): string {
  const taken = new Set(used);
  const letters = 'MNKLPQRTEFGXYZUVW'.split('');
  for (const suffix of ['', '1', '2', '3'])
    for (const l of letters) if (!taken.has(l + suffix)) return l + suffix;
  return 'Z9';
}

export function nextId(objects: { id: string }[], prefix = 'o'): string {
  let i = objects.length + 1;
  while (objects.some((o) => o.id === `${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

/** «A1» → A₁ for labels. */
export const subName = (n: string) => n.replace(/(\d)/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)]!);

/** A value with its exact form: «6,928 = 4√3». */
export function ExactValue({
  value,
  unit,
  digits = 3,
}: {
  value: number;
  unit?: string;
  digits?: number;
}) {
  const ex = exactForm(value);
  const shown = fmtNum(value, digits);
  return (
    <span className="font-num tabular-nums">
      {shown}
      {unit ? ` ${unit}` : ''}
      {ex && ex.text !== shown.replace(',', '.') && /[√π/]/.test(ex.text) ? (
        <span className="text-text-muted"> = {ex.text}</span>
      ) : null}
    </span>
  );
}

export function Readout({
  label,
  children,
  testId,
  tone,
}: {
  label: ReactNode;
  children: ReactNode;
  testId?: string;
  tone?: 'ok' | 'bad';
}) {
  return (
    <div
      className={cn(
        'rounded-md border bg-surface-muted px-3 py-2',
        tone === 'ok' ? 'border-success' : tone === 'bad' ? 'border-danger' : 'border-border',
      )}
      data-testid={testId}
    >
      <div className="text-xs text-text-muted">{label}</div>
      <div className="text-base font-semibold">{children}</div>
    </div>
  );
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  testId,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  testId?: string;
}) {
  return (
    <label className="flex max-w-full min-w-0 flex-col gap-1 text-xs text-text-muted">
      <span>{label}</span>
      <select
        // Long option texts must not push the select past a phone screen.
        className="min-h-11 max-w-full rounded-md border border-border bg-bg px-2 text-base text-text"
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        data-testid={testId}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Large tool buttons at the bottom of the work area (phone first). */
export function ToolButton({
  active,
  onClick,
  children,
  testId,
  disabled,
}: {
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
  testId?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        'min-h-11 rounded-md border px-3 text-sm font-medium transition-colors disabled:opacity-50',
        active
          ? 'border-accent bg-accent text-accent-contrast'
          : 'border-border bg-surface hover:bg-surface-muted',
      )}
    >
      {children}
    </button>
  );
}
