'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Model time for the numbers on screen: while the experiment runs it is refreshed a few times a
 * second (every `ms`), so the readings can be read; paused or stopped it is the exact time.
 * The scene and the chart marker keep the smooth time.
 */
export function useReadableTau(tau: number, running: boolean, ms = 250): number {
  const [shown, setShown] = useState(tau);
  const latest = useRef(tau);
  useEffect(() => {
    latest.current = tau;
  }, [tau]);
  useEffect(() => {
    if (!running) return;
    const tick = () => setShown(latest.current);
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, ms);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [running, ms]);
  return running ? shown : tau;
}
