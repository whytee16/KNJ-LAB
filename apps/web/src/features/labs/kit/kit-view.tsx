'use client';

import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { KitViewProps } from './kit-frame';

// Each kit lab is its own chunk (ADR-0008, ADR-0017).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const VIEWS: Record<string, ComponentType<KitViewProps<any>>> = {
  'average-speed': dynamic(() => import('./average-speed-lab')),
  geometry: dynamic(() => import('./geometry/geometry-lab')),
  planimetry: dynamic(() => import('./planimetry-lab')),
  triangle: dynamic(() => import('./triangle-lab')),
  pulleys: dynamic(() => import('./pulleys-lab')),
  springs: dynamic(() => import('./springs-lab')),
  lever: dynamic(() => import('./lever-lab')),
  archimedes: dynamic(() => import('./archimedes-lab')),
  'spring-oscillator': dynamic(() => import('./oscillator-lab')),
  'gas-laws': dynamic(() => import('./gas-lab')),
  thermo: dynamic(() => import('./thermo-lab')),
  collisions: dynamic(() => import('./collisions-lab')),
  energy: dynamic(() => import('./energy-lab')),
  lenses: dynamic(() => import('./lenses-lab')),
  pendulum: dynamic(() => import('./pendulum-lab')),
  calorimeter: dynamic(() => import('./calorimeter-lab')),
  board: dynamic(() => import('./board-lab')),
  accel: dynamic(() => import('./accel-lab')),
  stove: dynamic(() => import('./stove-lab')),
  throw: dynamic(() => import('./throw-lab')),
  newton: dynamic(() => import('./newton-lab')),
  slope: dynamic(() => import('./slope-lab')),
  trig: dynamic(() => import('./trig-lab')),
  graphs: dynamic(() => import('./graphs-lab')),
  quadratic: dynamic(() => import('./quadratic-lab')),
  linear: dynamic(() => import('./linear-lab')),
  derivative: dynamic(() => import('./derivative-lab')),
  probability: dynamic(() => import('./probability-lab')),
  word: dynamic(() => import('./word-lab')),
  'space-motions': dynamic(() => import('./space-motions-lab')),
};

export const hasKitView = (code: string) => Object.hasOwn(VIEWS, code);

/** Picks the view of a kit lab by code. */
export function KitLabView(props: KitViewProps<object>) {
  const View = VIEWS[props.code];
  return View ? <View {...props} /> : null;
}
