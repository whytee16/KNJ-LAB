'use client';

import {
  planimetry,
  planiScene,
  planiSceneOf,
  PLANI_SCENES,
  type GeometryState,
} from '@knj/geometry';
import { useTranslations } from 'next-intl';
import { Workbench } from './geometry/geometry-lab';
import { ToolButton } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';

/**
 * М-08 «Планиметрия и построения»: ready-made scenes of the constructor М-16 (ADR-0017). The
 * figure is live: dragging a vertex rebuilds the compass arcs, midpoints, centres and circles.
 */
export default function PlanimetryLab(props: KitViewProps<GeometryState>) {
  const t = useTranslations('labs.kit.planimetry');
  return (
    <KitFrame
      lab={planimetry}
      {...props}
      render={({ state, setState, solution, hidden, mode }) => {
        const scene = planiSceneOf(state);
        return (
          <div className="flex flex-col gap-4">
            {mode === 'free' ? (
              <section className="flex flex-col gap-2" aria-label={t('scenesTitle')}>
                <h3 className="text-sm font-semibold">{t('scenesTitle')}</h3>
                <div className="flex flex-wrap gap-2">
                  {PLANI_SCENES.map((k) => (
                    <ToolButton
                      key={k}
                      active={scene === k}
                      testId={`plani-scene-${k}`}
                      onClick={() => setState({ ...state, space: '2d', plane: planiScene(k) })}
                    >
                      {t(`scene.${k}.title`)}
                    </ToolButton>
                  ))}
                </div>
                {scene ? (
                  <p className="text-sm text-text-muted" data-testid="plani-look">
                    {t(`scene.${scene}.look`)}
                  </p>
                ) : null}
              </section>
            ) : null}
            <Workbench
              state={state}
              setState={setState}
              hidden={hidden}
              hiddenValue={hidden ? solution.values[hidden] : undefined}
              issueAt={
                new Set(solution.issues.map((i) => i.at).filter((x): x is string => Boolean(x)))
              }
              planeOnly
            />
          </div>
        );
      }}
    />
  );
}
