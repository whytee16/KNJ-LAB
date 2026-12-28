'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  MIN_AWAY_MS,
  MIN_COPY_CHARS,
  NO_SIGNALS,
  parseJson,
  RETURN_PASTE_MS,
  signalsSchema,
} from './signals';

/** Counters by task id; what belongs to the page as a whole is under `key`. */
type Counters = Record<string, typeof NO_SIGNALS>;

const read = (storageKey: string): Counters => {
  const raw = parseJson(sessionStorage.getItem(storageKey));
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw).map(([id, v]) => [id, signalsSchema.parse(v)]));
};

/**
 * Notices absences, pasted answers and copied statements inside `root` until the answer is given.
 * Pastes and copies go to the closest `data-instance` element, or to `key` when there is none.
 * Counters live in sessionStorage, so reloading the page does not clear them.
 */
export function useSignals(root: RefObject<HTMLElement | null>, key: string, active: boolean) {
  const storageKey = `knj-signals:${key}`;
  const counters = useRef<Counters>({});
  const expectedLeave = useRef(false);
  const [leaves, setLeaves] = useState(0);

  useEffect(() => {
    const el = root.current;
    if (!active || !el) return;
    counters.current = read(storageKey);
    setLeaves(counters.current[key]?.leaves ?? 0);
    let awaySince: number | null = null;
    let copied = '';
    let lastPaste = -Infinity;
    let backAt = -Infinity;

    const add = (id: string, change: Partial<typeof NO_SIGNALS>) => {
      const next = { ...(counters.current[id] ?? NO_SIGNALS) };
      for (const k of Object.keys(change) as (keyof typeof NO_SIGNALS)[]) next[k] += change[k]!;
      counters.current[id] = next;
      sessionStorage.setItem(storageKey, JSON.stringify(counters.current));
      setLeaves(counters.current[key]?.leaves ?? 0);
    };
    const taskOf = (e: Event) =>
      (e.target instanceof Element &&
        e.target.closest<HTMLElement>('[data-instance]')?.dataset.instance) ||
      key;

    // Another tab hides the page; another window next to it only takes the focus. Both are absences.
    const away = () => {
      awaySince ??= Date.now();
    };
    const back = () => {
      if (document.hidden || !document.hasFocus() || awaySince === null) return;
      const ms = Date.now() - awaySince;
      awaySince = null;
      const expected = expectedLeave.current;
      expectedLeave.current = false;
      if (expected || ms < MIN_AWAY_MS) return;
      backAt = Date.now();
      add(key, { leaves: 1, awayS: Math.round(ms / 1000) });
    };
    const onVisibility = () => (document.hidden ? away() : back());
    const onCopy = (e: Event) => {
      copied = document.getSelection()?.toString().trim() ?? '';
      if (copied.length >= MIN_COPY_CHARS) add(taskOf(e), { copies: 1 });
    };
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData('text').trim() ?? '';
      const intoAnswer = e.target instanceof Element && !e.target.closest('[data-no-signals]');
      // A number carried over from the statement itself is not somebody else's answer.
      if (!text || text === copied || !intoAnswer) return;
      // The formula editor sends its own copy of the event right after the browser's one.
      if (e.timeStamp - lastPaste > 100)
        add(taskOf(e), {
          pastes: 1,
          returnPastes: Date.now() - backAt < RETURN_PASTE_MS ? 1 : 0,
        });
      lastPaste = e.timeStamp;
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', away);
    window.addEventListener('focus', back);
    // Capture: the formula editor handles the clipboard itself and may stop the event.
    el.addEventListener('copy', onCopy, true);
    el.addEventListener('cut', onCopy, true);
    el.addEventListener('paste', onPaste, true);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', away);
      window.removeEventListener('focus', back);
      el.removeEventListener('copy', onCopy, true);
      el.removeEventListener('cut', onCopy, true);
      el.removeEventListener('paste', onPaste, true);
    };
  }, [root, key, storageKey, active]);

  /** Counters to send with the answer. */
  const collect = useCallback(() => counters.current, []);
  /** The next absence is our own link (e.g. the lab in a new tab), not a sign. */
  const allowLeave = useCallback(() => {
    expectedLeave.current = true;
  }, []);
  return { leaves, collect, allowLeave };
}
