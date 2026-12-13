'use client';

import { parseAnswer } from '@knj/lab-kit';
import { useId, useState } from 'react';

const show = (v: number | undefined) =>
  v === undefined ? '' : String(Number(v.toPrecision(8))).replace('.', ',');

/**
 * Number input for lab scenes: comma or dot, an empty field means «unknown» (undefined), the
 * value is clamped to [min, max] when the field loses focus. Touch target ≥ 44 px.
 */
export function NumField({
  label,
  unit,
  value,
  onChange,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  allowEmpty = true,
  placeholder = '?',
  testId,
}: {
  label: string;
  unit?: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  min?: number;
  max?: number;
  allowEmpty?: boolean;
  /** Shown in an empty field: «?» for an unknown, «—» for an optional thing that is absent. */
  placeholder?: string;
  testId?: string;
}) {
  const id = useId();
  // While the field is being edited it shows the typed text; otherwise the current value.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? show(value);

  const commit = (raw: string) => {
    setDraft(null);
    if (!raw.trim()) {
      if (allowEmpty) onChange(undefined);
      return;
    }
    const n = parseAnswer(raw);
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
  };

  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-xs text-text-muted">
      <span>{label}</span>
      <span className="flex items-center gap-1">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          data-testid={testId}
          onFocus={() => setDraft(show(value))}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = parseAnswer(e.target.value);
            if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
          }}
          onBlur={(e) => commit(e.target.value)}
          className="font-num min-h-11 w-24 rounded-md border border-border bg-bg px-2 text-base text-text tabular-nums"
        />
        {unit ? <span className="text-text">{unit}</span> : null}
      </span>
    </label>
  );
}
