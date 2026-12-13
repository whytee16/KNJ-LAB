'use client';

import { cn } from '@knj/ui';
import { Moon, Sun } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useSyncExternalStore } from 'react';
import { LAB_THEME_COOKIE, type LabTheme } from './lab-theme-cookie';

const read = (): LabTheme =>
  typeof document !== 'undefined' && document.documentElement.dataset.labTheme === 'light'
    ? 'light'
    : 'dark';

/**
 * The student's lab theme (owner decision 13.12.2026): one platform setting for every lab
 * studio. Kept in a cookie for a year, so the server renders the right palette at once; the
 * switch updates <html data-lab-theme> in place, and every open studio follows it.
 */
function subscribe(onChange: () => void) {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-lab-theme'] });
  return () => mo.disconnect();
}

export function useLabTheme(): [LabTheme, (t: LabTheme) => void] {
  const theme = useSyncExternalStore(subscribe, read, () => 'dark' as const);
  const choose = useCallback((t: LabTheme) => {
    document.documentElement.dataset.labTheme = t;
    document.cookie = `${LAB_THEME_COOKIE}=${t}; path=/; max-age=31536000; samesite=lax`;
  }, []);
  return [theme, choose];
}

/** Light / dark switch of the lab studio (the same setting in every lab and in the menu). */
export function LabThemeToggle({
  className,
  withText,
}: {
  className?: string;
  withText?: boolean;
}) {
  const t = useTranslations('labs.theme');
  const [theme, choose] = useLabTheme();
  const light = theme === 'light';
  const label = light ? t('toDark') : t('toLight');
  return (
    <button
      type="button"
      onClick={() => choose(light ? 'dark' : 'light')}
      aria-label={withText ? undefined : label}
      title={label}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface/80 text-text backdrop-blur transition-colors duration-150 hover:bg-surface-muted',
        withText ? 'px-4 text-sm' : 'size-11 justify-center',
        className,
      )}
      data-testid="lab-theme"
      data-theme={theme}
    >
      {light ? <Moon aria-hidden="true" size={18} /> : <Sun aria-hidden="true" size={18} />}
      {withText ? label : null}
    </button>
  );
}

/** The same setting as a labelled choice in the menu of the platform. */
export function LabThemeSetting({ className }: { className?: string }) {
  const t = useTranslations('labs.theme');
  const [theme, choose] = useLabTheme();
  return (
    <div role="group" aria-labelledby="lab-theme-title" className={cn('px-1', className)}>
      <p id="lab-theme-title" className="text-xs font-medium text-text-muted">
        {t('title')}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-1 rounded-full border border-border/70 bg-surface p-1">
        {(['dark', 'light'] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={theme === v}
            onClick={() => choose(v)}
            className={cn(
              'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full text-sm transition-colors duration-150',
              theme === v
                ? 'bg-ink font-semibold text-ink-text'
                : 'text-text hover:bg-surface-muted',
            )}
            data-testid={`lab-theme-${v}`}
          >
            {v === 'dark' ? (
              <Moon aria-hidden="true" size={14} />
            ) : (
              <Sun aria-hidden="true" size={14} />
            )}
            {t(v)}
          </button>
        ))}
      </div>
    </div>
  );
}
