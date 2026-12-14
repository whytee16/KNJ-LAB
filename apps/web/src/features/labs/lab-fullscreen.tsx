'use client';

import { cn } from '@knj/ui';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Marks a studio opened full-screen without the Fullscreen API (iPhone Safari). */
const PSEUDO = 'data-lab-full';

/**
 * «На весь экран» for a lab (owner's request 14.12.2026): opens the whole studio around the
 * button (the nearest `.lab-studio`: scene, inspector, controls and analytics) full-screen.
 * Where the browser has no Fullscreen API for elements, the studio covers the window instead;
 * Esc or the same button returns it.
 */
export function LabFullscreenToggle({ className }: { className?: string }) {
  const t = useTranslations('labs.screen');
  const ref = useRef<HTMLButtonElement>(null);
  const [full, setFull] = useState(false);
  const studio = () => ref.current?.closest<HTMLElement>('.lab-studio') ?? null;

  useEffect(() => {
    const onChange = () => {
      const el = studio();
      setFull(Boolean(el) && document.fullscreenElement === el);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const leavePseudo = useCallback(() => {
    const el = studio();
    el?.removeAttribute(PSEUDO);
    document.documentElement.style.overflow = '';
    setFull(false);
  }, []);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && studio()?.hasAttribute(PSEUDO)) leavePseudo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full, leavePseudo]);

  // Leaving the page in the pseudo mode must give the page its scroll back.
  useEffect(() => () => void (document.documentElement.style.overflow = ''), []);

  const enterPseudo = (el: HTMLElement) => {
    el.setAttribute(PSEUDO, '');
    document.documentElement.style.overflow = 'hidden';
    setFull(true);
  };

  const toggle = () => {
    const el = studio();
    if (!el) return;
    if (el.hasAttribute(PSEUDO)) return leavePseudo();
    if (document.fullscreenElement) {
      // If the browser refuses to leave, the change event never comes: show the real state.
      void document.exitFullscreen().catch(() => setFull(document.fullscreenElement === el));
      return;
    }
    if (document.fullscreenEnabled && el.requestFullscreen) {
      // A browser may refuse (settings, an embedded frame): then cover the window instead.
      void el.requestFullscreen().catch(() => enterPseudo(el));
      return;
    }
    enterPseudo(el);
  };

  const label = full ? t('exit') : t('enter');
  return (
    <button
      ref={ref}
      type="button"
      onClick={toggle}
      aria-label={label}
      aria-pressed={full}
      title={label}
      className={cn(
        'inline-flex size-11 items-center justify-center rounded-full border border-border bg-surface/80 text-text backdrop-blur transition-colors duration-150 hover:bg-surface-muted',
        className,
      )}
      data-testid="lab-fullscreen"
    >
      {full ? (
        <Minimize2 aria-hidden="true" size={18} />
      ) : (
        <Maximize2 aria-hidden="true" size={18} />
      )}
    </button>
  );
}
