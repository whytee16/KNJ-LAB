'use client';

import {
  geometryLab,
  solvePlane,
  solveSpace,
  type BaseSpec,
  type Figure2D,
  type GeometryState,
} from '@knj/geometry';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { KitFrame, type KitViewProps } from '../kit-frame';
import { PlanePanel } from './plane-panel';
import { ToolButton } from './shared';
import { SpacePanel } from './space-panel';

/** М-16 «Геометрический конструктор»: plane and space geometry on one exact engine (ADR-0017). */
export default function GeometryLab(props: KitViewProps<GeometryState>) {
  return (
    <KitFrame
      lab={geometryLab}
      {...props}
      render={({ state, setState, solution, hidden }) => (
        <Workbench
          state={state}
          setState={setState}
          hidden={hidden}
          hiddenValue={hidden ? solution.values[hidden] : undefined}
          issueAt={new Set(solution.issues.map((i) => i.at).filter((x): x is string => Boolean(x)))}
        />
      )}
    />
  );
}

/** Undo / redo over the lab state (the last 50 steps). */
function useHistory(state: GeometryState, setState: (s: GeometryState) => void) {
  const [past, setPast] = useState<GeometryState[]>([]);
  const [future, setFuture] = useState<GeometryState[]>([]);
  return {
    set(next: GeometryState) {
      setPast((p) => [...p.slice(-49), state]);
      setFuture([]);
      setState(next);
    },
    undo: past.length
      ? () => {
          setFuture((f) => [state, ...f]);
          setPast((p) => p.slice(0, -1));
          setState(past[past.length - 1]!);
        }
      : null,
    redo: future.length
      ? () => {
          setPast((p) => [...p, state]);
          setFuture((f) => f.slice(1));
          setState(future[0]!);
        }
      : null,
  };
}

/** A plane figure as the base of a prism or a pyramid. */
function liftBase(f: Figure2D | null): BaseSpec | null {
  if (!f) return null;
  switch (f.kind) {
    case 'triangle':
      return { type: 'triangle', given: f.given, ...(f.right ? { right: f.right } : {}) };
    case 'rectangle':
      return { type: 'rect', a: f.a, b: f.b };
    case 'square':
      return { type: 'regular', n: 4, a: f.a };
    case 'regular':
      return { type: 'regular', n: f.n, a: f.a };
    case 'parallelogram':
      return { type: 'parallelogram', a: f.a, b: f.b, angle: f.angle };
    case 'rhombus':
      return f.a && f.angle ? { type: 'rhombus', a: f.a, angle: f.angle } : null;
    default:
      return null;
  }
}

/** The constructor's workbench; `planeOnly` hides the 2D/3D switch (М-08 «Планиметрия»). */
export function Workbench({
  state,
  setState,
  hidden,
  hiddenValue,
  issueAt,
  planeOnly = false,
}: {
  state: GeometryState;
  setState: (s: GeometryState) => void;
  hidden: string | null;
  hiddenValue?: number;
  issueAt: Set<string>;
  planeOnly?: boolean;
}) {
  const t = useTranslations('labs.kit.geometry');
  const h = useHistory(state, setState);
  const plane = useMemo(() => solvePlane(state.plane), [state.plane]);
  const space = useMemo(() => solveSpace(state.solid), [state.solid]);

  return (
    <div className="flex flex-col gap-4" data-testid="geometry-lab">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {planeOnly ? (
          <span />
        ) : (
          <div className="flex gap-2" role="radiogroup" aria-label={t('space')}>
            {(['2d', '3d'] as const).map((s) => (
              <ToolButton
                key={s}
                active={state.space === s}
                onClick={() => h.set({ ...state, space: s })}
                testId={`space-${s}`}
              >
                {t(`spaceKind.${s}`)}
              </ToolButton>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <ToolButton onClick={() => h.undo?.()} disabled={!h.undo} testId="undo">
            {t('undo')}
          </ToolButton>
          <ToolButton onClick={() => h.redo?.()} disabled={!h.redo} testId="redo">
            {t('redo')}
          </ToolButton>
        </div>
      </div>
      {state.space === '2d' || planeOnly ? (
        <PlanePanel
          plane={state.plane}
          solution={plane}
          grid={state.grid}
          hidden={hidden}
          hiddenValue={hiddenValue}
          issueAt={issueAt}
          onChange={(p) => h.set({ ...state, plane: p })}
          onGrid={(g) => h.set({ ...state, grid: g })}
          onLift={
            planeOnly
              ? undefined
              : (kind) => {
                  const base = liftBase(state.plane.figure);
                  if (!base) return;
                  h.set({
                    ...state,
                    space: '3d',
                    solid: {
                      solid:
                        kind === 'prism'
                          ? { kind, base, h: 5 }
                          : { kind, base, h: 4, apex: 'center' },
                      objects: [],
                    },
                  });
                }
          }
          t={t}
        />
      ) : (
        <SpacePanel
          space={state.solid}
          solution={space}
          axes={state.axes}
          hidden={hidden}
          hiddenValue={hiddenValue}
          issueAt={issueAt}
          onChange={(s) => h.set({ ...state, solid: s })}
          onAxes={(a) => h.set({ ...state, axes: a })}
          t={t}
        />
      )}
    </div>
  );
}
