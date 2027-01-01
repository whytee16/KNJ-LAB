'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

/** Hides the line if a navigation never ends (network lost, redirect back to the same page). */
const GIVE_UP_MS = 15_000;

/**
 * A thin line at the top of the page from the click on a link until the new page is shown, so a
 * click is answered at once even when the server needs time. Decorative: screen readers get the
 * page change from Next's own announcer.
 */
export function NavProgress() {
  const current = `${usePathname()}?${useSearchParams()}`;
  /** The address a link was clicked on; null when nothing is loading. */
  const [from, setFrom] = useState<string | null>(null);
  if (from !== null && from !== current) setFrom(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      // next/link prevents the default when it handles the click itself; anything else is a new
      // tab, a download or a full page load with the browser's own indicator.
      if (!e.defaultPrevented || !(e.target instanceof Element)) return;
      const link = e.target.closest('a');
      if (!link || link.origin !== location.origin) return;
      if (link.pathname === location.pathname && link.search === location.search) return;
      setFrom(current);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [current]);

  useEffect(() => {
    if (from === null) return;
    const timer = setTimeout(() => setFrom(null), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [from]);

  if (from === null) return null;
  return (
    <div
      aria-hidden="true"
      data-testid="nav-progress"
      className="nav-progress pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px] origin-left bg-accent"
    />
  );
}
