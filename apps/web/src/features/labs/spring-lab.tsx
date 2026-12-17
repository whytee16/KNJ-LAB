'use client';

import { springAt, springPendulum, type SpringParams } from '@knj/physics';
import type { Locale } from '@knj/i18n';
import { cn } from '@knj/ui';
import {
  GameChart,
  GameReadouts,
  LabCard,
  LabCards,
  LabChartCard,
  LabInsight,
  LabStage,
  ParamControl,
} from '@knj/ui/game';
import { type SceneCamera, useViewMode, ViewToggle } from '@knj/ui/game3d';
import { Pause, Play, RotateCcw, Scan } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { LabThemeToggle } from './lab-theme';
import { LabFullscreenToggle } from './lab-fullscreen';
import { SpringSide2D } from './spring-views';
import { unitText } from './units';
import { useLabSession } from './use-lab-session';
import { useModelTime } from './use-model-time';
import { useReadableTau } from './use-readable';

const RANGE_KEYS = ['m', 'k', 'A'] as const;
const RESULT_KEYS = ['T', 'omega', 'nu', 'E', 'vMax', 'aMax'] as const;
const PERIODS = 10;
const SPEEDS = [
  { v: 1, key: 'x1' },
  { v: 0.25, key: 'x025' },
  { v: 0.1, key: 'x01' },
] as const;
const SCENE_HEIGHT = 'clamp(300px, min(62svh, 80vw), 600px)';

function StudioLoading() {
  const t = useTranslations('labs.view');
  return (
    <div
      className="flex items-center justify-center bg-bg text-sm text-text-muted"
      style={{ height: SCENE_HEIGHT }}
    >
      {t('loading')}
    </div>
  );
}

const SpringScene3D = dynamic(() => import('./spring-scene3d'), {
  ssr: false,
  loading: StudioLoading,
});

/**
 * Spring pendulum in the dark lab studio (owner's reference, 12.12.2026): the scene across the
 * whole block with the parameters over it, the controls of the experiment at the bottom of the
 * scene, then a live x(t) chart and the instant values with Hooke's law.
 */
export default function SpringLab({
  code,
  locale,
  header,
  defaults,
  initial,
  canSave,
  children,
}: {
  code: string;
  locale: Locale;
  header: ReactNode;
  defaults: SpringParams;
  initial: SpringParams;
  canSave: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('labs');
  const m = useTranslations('labs.models.springPendulum');
  const [params, setParams] = useState(initial);
  const [forces, setForces] = useState(true);
  const result = springPendulum.compute(params);
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(PERIODS * result.T, 'start', speed);
  const saveStatus = useLabSession(code, params, canSave);
  const view = useViewMode();
  const camera = useRef<SceneCamera | null>(null);

  const nf = useMemo(
    () => new Intl.NumberFormat(locale === 'kk' ? 'kk-KZ' : 'ru-RU', { maximumFractionDigits: 3 }),
    [locale],
  );
  const nf1 = useMemo(
    () =>
      new Intl.NumberFormat(locale === 'kk' ? 'kk-KZ' : 'ru-RU', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    [locale],
  );
  const format = useCallback((n: number) => nf.format(Math.abs(n) < 1e-9 ? 0 : n), [nf]);
  const fixed1 = useCallback((n: number) => nf1.format(Math.abs(n) < 5e-3 ? 0 : n), [nf1]);
  const unit = (u: Parameters<typeof unitText>[1]) => unitText(t, u);

  const now = springAt(params, time.tau);
  // Numbers on screen refresh four times a second while it runs, so they can be read.
  const readTau = useReadableTau(time.tau, time.running);
  const shown = springAt(params, readTau);
  const change = (key: keyof SpringParams, value: number) => {
    const next = { ...params, [key]: value };
    setParams(next);
    time.restart(PERIODS * springPendulum.compute(next).T);
  };
  const reset = () => {
    setParams(defaults);
    time.restart(PERIODS * springPendulum.compute(defaults).T);
  };

  const span = 3 * result.T;
  const times = Array.from({ length: 241 }, (_, i) => (span * i) / 240);
  const states = times.map((tt) => ({ t: tt, ...springAt(params, tt) }));
  const cm = unit('cm');

  const controls = RANGE_KEYS.map((key) => {
    const spec = springPendulum.params[key];
    return (
      <ParamControl
        key={key}
        label={m(`params.${key}`)}
        symbol={spec.symbol}
        unit={unit(spec.unit)}
        spec={spec}
        value={params[key]}
        onChange={(v) => change(key, v)}
        rangeError={t('range', {
          min: format(spec.min),
          max: format(spec.max),
          unit: unit(spec.unit),
        })}
      />
    );
  });

  const live = [
    {
      id: 'x',
      label: m('readouts.x'),
      symbol: 'x',
      value: `${fixed1(shown.x * 100)} ${cm}`,
      tone: 'text-info',
    },
    {
      id: 'v',
      label: m('readouts.v'),
      symbol: 'v',
      value: `${fixed1(shown.v * 100)} ${cm}/${unit('s')}`,
      tone: 'text-success',
    },
    {
      id: 'a',
      label: m('readouts.a'),
      symbol: 'a',
      value: `${fixed1(shown.a * 100)} ${cm}/${unit('s')}²`,
      tone: 'text-danger',
    },
  ];
  const energy = [
    {
      id: 'F',
      label: m('readouts.F'),
      symbol: 'F',
      value: `${format(shown.F)} ${unit('N')}`,
      tone: 'text-success',
    },
    {
      id: 'Ek',
      label: m('readouts.Ek'),
      symbol: 'Eк',
      value: `${format(shown.Ek)} ${unit('J')}`,
      tone: 'text-text',
    },
    {
      id: 'Ep',
      label: m('readouts.Ep'),
      symbol: 'Eп',
      value: `${format(shown.Ep)} ${unit('J')}`,
      tone: 'text-text',
    },
  ];
  const valueRow = (r: (typeof live)[number]) => (
    <div
      key={r.id}
      className="flex items-baseline justify-between gap-3 py-1.5"
      data-testid={`readout-${r.id}`}
    >
      <dt className="text-sm text-text-muted">
        {r.label} <span className="italic">{r.symbol}</span>
      </dt>
      <dd className={cn('font-num text-sm font-semibold whitespace-nowrap tabular-nums', r.tone)}>
        {r.value}
      </dd>
    </div>
  );

  const iconButton =
    'grid size-11 place-items-center rounded-full border border-border bg-surface/80 text-text backdrop-blur transition-colors duration-150 hover:bg-surface-muted';

  const sceneLabels = {
    v: m('vectorV'),
    F: `${m('vectorF')}${m('fSub')}`,
    eq: m('equilibrium'),
    mass: `${format(params.m)} ${unit('kg')}`,
    x: `${fixed1(shown.x * 100)} ${cm}`,
    axis: 'x',
    cm: (n: number) => String(n),
  };

  return (
    <div className="flex flex-col gap-10">
      <LabStage
        label={t('workspace')}
        testId="lab-studio"
        intro={header}
        toolbar={
          <>
            <ViewToggle
              view={view.view}
              canUse3d={view.webgl}
              onChange={view.choose}
              label={t('view.label')}
            />
            <LabThemeToggle />
            <LabFullscreenToggle />
          </>
        }
        scene={
          <div className="relative overflow-clip rounded-[20px]">
            {view.ready && view.view === '3d' && view.quality !== '2d' ? (
              <SpringScene3D
                quality={view.quality}
                onFps={view.reportFps}
                onContextLost={view.lost}
                params={params}
                x={now.x}
                v={now.v}
                F={now.F}
                forces={forces}
                label={m('scene3d')}
                labels={sceneLabels}
                cameraRef={camera}
                height={SCENE_HEIGHT}
              />
            ) : (
              <div className="px-4 pt-6 pb-24">
                <SpringSide2D
                  params={params}
                  x={now.x}
                  label={m('scene2d')}
                  eqLabel={m('equilibrium')}
                />
              </div>
            )}
            {/* Experiment controls. */}
            <div
              role="group"
              aria-label={t('workbench.transport')}
              className="absolute right-4 bottom-4 flex max-w-[calc(100%-2rem)] flex-wrap items-center justify-end gap-2"
            >
              <div
                role="group"
                aria-label={t('speed.title')}
                title={t('speed.title')}
                className="flex rounded-full border border-border bg-surface/80 p-0.5 backdrop-blur"
              >
                {SPEEDS.map((sp) => (
                  <button
                    key={sp.v}
                    type="button"
                    aria-pressed={speed === sp.v}
                    onClick={() => setSpeed(sp.v)}
                    className={cn(
                      'font-num grid h-10 min-w-9 place-items-center rounded-full px-1.5 text-sm transition-colors duration-150 sm:min-w-11 sm:px-2',
                      speed === sp.v
                        ? 'bg-accent font-semibold text-accent-contrast'
                        : 'text-text-muted hover:bg-surface-muted',
                    )}
                    data-testid={`spring-${sp.key}`}
                  >
                    {t(`speed.${sp.key}`)}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={time.running ? time.stop : time.run}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-4 font-semibold text-accent-contrast shadow-raised sm:px-5 transition-colors duration-150 hover:bg-accent-hover"
              >
                {time.running ? (
                  <Pause aria-hidden="true" size={18} />
                ) : (
                  <Play aria-hidden="true" size={18} />
                )}
                {time.running ? t('pause') : t('run')}
              </button>
              <button
                type="button"
                onClick={reset}
                aria-label={t('reset')}
                title={t('reset')}
                className={iconButton}
              >
                <RotateCcw aria-hidden="true" size={18} />
              </button>
              {view.view === '3d' ? (
                <button
                  type="button"
                  onClick={() => camera.current?.reset()}
                  aria-label={t('view.resetCamera')}
                  title={t('view.resetCamera')}
                  className={iconButton}
                >
                  <Scan aria-hidden="true" size={18} />
                </button>
              ) : null}
            </div>
            {view.degraded ? (
              <p className="absolute bottom-4 left-4 max-w-sm rounded-md bg-surface/90 px-3 py-2 text-xs text-text-muted">
                {t('view.degraded')}
              </p>
            ) : null}
          </div>
        }
        panel={{
          title: t('panelTitle'),
          content: (
            <div className="flex flex-col gap-4">
              {controls}
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={forces}
                  onChange={(e) => setForces(e.target.checked)}
                  className="size-5 accent-[var(--accent)]"
                />
                {m('showVectors')}
              </label>
              <p className="text-xs text-text-muted" aria-live="polite" data-testid="save-status">
                {!canSave
                  ? t('notSaved')
                  : saveStatus === 'pending'
                    ? t('saving')
                    : saveStatus === 'saved'
                      ? t('savedNow')
                      : saveStatus === 'error'
                        ? t('saveFailed')
                        : t('questions.saved')}
              </p>
            </div>
          ),
          showLabel: t('showPanel'),
          hideLabel: t('hidePanel'),
        }}
        cards={
          <LabCards>
            <LabCard title={t('readouts')} testId="lab-observations">
              <dl className="flex flex-col border-t border-border/70 pt-2">
                {valueRow({
                  id: 'tau',
                  label: m('readouts.tau'),
                  symbol: 't',
                  value: `${format(readTau)} ${unit('s')}`,
                  tone: 'text-text',
                })}
                {live.map(valueRow)}
                {energy.map(valueRow)}
              </dl>
            </LabCard>
            <LabChartCard
              label={t('stage.charts')}
              tabs={[
                {
                  id: 'x',
                  label: m('xTitle'),
                  content: (
                    <GameChart
                      title={m('xTitle')}
                      xLabel={`t, ${unit('s')}`}
                      yLabel={`x, ${cm}`}
                      series={states.map((s) => ({ x: s.t, y: s.x * 100 }))}
                      xMax={span}
                      yMax={params.A * 100}
                      yMin={-params.A * 100}
                      marker={time.tau <= span ? { x: time.tau, y: now.x * 100 } : undefined}
                      description={m('xDescription', { T: format(result.T), A: format(params.A) })}
                    />
                  ),
                },
                {
                  id: 'energy',
                  label: m('energyTitle'),
                  content: (
                    <GameChart
                      title={m('energyTitle')}
                      xLabel={`t, ${unit('s')}`}
                      yLabel={`E, ${unit('J')}`}
                      label={m('energyTotal')}
                      series={states.map((s) => ({ x: s.t, y: result.E }))}
                      more={[
                        {
                          points: states.map((s) => ({ x: s.t, y: s.Ek })),
                          tone: 'success',
                          label: m('energyKinetic'),
                        },
                        {
                          points: states.map((s) => ({ x: s.t, y: s.Ep })),
                          tone: 'info',
                          label: m('energyPotential'),
                        },
                      ]}
                      xMax={span}
                      yMax={Math.max(result.E, 1e-6) * 1.05}
                      description={m('energyDescription', { E: format(result.E) })}
                    />
                  ),
                },
              ]}
            />
            <LabInsight
              title={t('stage.insight')}
              formula={{
                label: m('hooke'),
                content: (
                  <>
                    {'F'}
                    <sub className="text-xs">{m('fSub')}</sub>
                    {' = −k·x'}
                  </>
                ),
              }}
            >
              <p>{m('lead')}</p>
            </LabInsight>
          </LabCards>
        }
      >
        <GameReadouts
          title={m('resultsTitle')}
          items={RESULT_KEYS.map((k) => ({
            id: k,
            label: m(`results.${k}`),
            symbol: springPendulum.results[k].symbol,
            value: format(result[k]),
            unit: unit(springPendulum.results[k].unit),
          }))}
        />
      </LabStage>
      {children}
    </div>
  );
}
