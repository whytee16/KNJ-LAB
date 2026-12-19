'use client';

import { accelerationByAngle, inclinedPlane, type InclinedPlaneParams } from '@knj/physics';
import type { Locale } from '@knj/i18n';
import { Alert } from '@knj/ui';
import {
  ChoiceControl,
  GameChart,
  LabCards,
  LabChartCard,
  LabInsight,
  LabLegend,
  LabModeTool,
  LabPanel,
  LabToggleTool,
  LabToolDivider,
  LabToolRail,
  LabTransport,
  LabObservations,
  LabStage,
  LabValues,
  ParamControl,
} from '@knj/ui/game';
import { useViewMode, ViewToggle, type SceneCamera } from '@knj/ui/game3d';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { InclineShow } from './incline-scene3d';
import { inclineFrame } from './incline-geometry';
import { InclineSide2D } from './incline-side2d';
import { LabThemeToggle } from './lab-theme';
import { LabFullscreenToggle } from './lab-fullscreen';
import { unitText } from './units';
import { useLabSession } from './use-lab-session';
import { useModelTime } from './use-model-time';

type Key = keyof InclinedPlaneParams;
const RANGE_KEYS = ['angle', 'mu', 'm', 'L'] as const;
const RESULT_KEYS = ['Fg', 'Fpar', 'Fperp', 'N', 'Ffr', 'a', 't', 'v', 'critical'] as const;

export default function InclineLab({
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
  defaults: InclinedPlaneParams;
  initial: InclinedPlaneParams;
  canSave: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('labs');
  const m = useTranslations('labs.models.inclinedPlane');
  const view = useViewMode();
  const [params, setParams] = useState(initial);
  const w = useTranslations('labs.workbench');
  const [decompose, setDecompose] = useState(false);
  const [show, setShow] = useState<InclineShow>({
    forces: true,
    dimensions: true,
    angles: true,
    axes: true,
  });
  const [navigation, setNavigation] = useState<'rotate' | 'pan'>('rotate');
  const cameraRef = useRef<SceneCamera | null>(null);
  const navName = useId();
  const result = inclinedPlane.compute(params);
  // At rest the block waits at the top; «Run» slides it down (the forces are seen in full).
  const time = useModelTime(result.t, 'start');
  const saveStatus = useLabSession(code, params, canSave);

  const nf = useMemo(
    () => new Intl.NumberFormat(locale === 'kk' ? 'kk-KZ' : 'ru-RU', { maximumFractionDigits: 2 }),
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
  const unit = (u: Parameters<typeof unitText>[1]) => unitText(t, u);

  const frame = inclineFrame(params, time.tau);
  const change = (key: Key, value: number) => {
    const next = { ...params, [key]: value };
    setParams(next);
    time.restart(inclinedPlane.compute(next).t);
  };
  const reset = () => {
    setParams(defaults);
    time.restart(inclinedPlane.compute(defaults).t);
  };

  const forceLabels = {
    mg: m('forces.mg'),
    N: m('forces.N'),
    Ffr: m('forces.Ffr'),
    ma: m('forces.ma'),
    mgSin: m('forces.mgSin'),
    mgCos: m('forces.mgCos'),
  };
  const angleLabel = `α = ${format(params.angle)}°`;
  const g = inclinedPlane.params.g;
  const toggle = (key: keyof InclineShow) => (on: boolean) => setShow((s) => ({ ...s, [key]: on }));
  const parameters = (
    <div className="flex flex-col gap-4">
      {RANGE_KEYS.map((key) => {
        const spec = inclinedPlane.params[key];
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
      })}
      <ChoiceControl
        label={`${m('params.g')}, ${unit(g.unit)}`}
        symbol={g.symbol}
        value={params.g}
        onChange={(v) => change('g', v)}
        options={(g.choices ?? []).map((c) => ({
          value: c.value,
          label: m(`g.${c.key}` as 'g.earth'),
        }))}
      />
      <p className="text-sm text-text-muted" aria-live="polite" data-testid="save-status">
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
  );

  const showing3d = view.ready && view.view === '3d' && view.quality !== '2d';
  const tools = (
    <LabToolRail label={w('tools')}>
      {showing3d ? (
        <>
          <LabModeTool
            icon="rotate"
            label={w('rotate')}
            name={navName}
            checked={navigation === 'rotate'}
            onSelect={() => setNavigation('rotate')}
          />
          <LabModeTool
            icon="move"
            label={w('move')}
            name={navName}
            checked={navigation === 'pan'}
            onSelect={() => setNavigation('pan')}
          />
          <LabToolDivider />
          <LabToggleTool
            icon="forces"
            label={w('forces')}
            checked={show.forces}
            onChange={toggle('forces')}
          />
        </>
      ) : null}
      <LabToggleTool
        icon="decompose"
        label={w('decompose')}
        ariaLabel={m('decompose')}
        checked={decompose}
        onChange={setDecompose}
      />
      {showing3d ? (
        <>
          <LabToggleTool
            icon="ruler"
            label={w('dimensions')}
            checked={show.dimensions}
            onChange={toggle('dimensions')}
          />
          <LabToggleTool
            icon="angle"
            label={w('angles')}
            checked={show.angles}
            onChange={toggle('angles')}
          />
          <LabToggleTool
            icon="axes"
            label={w('axes')}
            checked={show.axes}
            onChange={toggle('axes')}
          />
        </>
      ) : null}
    </LabToolRail>
  );

  const metres = unit('m');
  const dimText = {
    h: `h = ${format(frame.h)} ${metres}`,
    b: `b = ${format(frame.b)} ${metres}`,
  };
  const oneDecimal = (n: number) => nf1.format(n);
  // Live readings in the corner of the scene (symbols and units are not translated).
  const hud = [
    `t = ${format(time.tau)} ${unit('s')}`,
    `s = ${format(frame.s)} ${metres}`,
    `v = ${format(frame.v)} ${unit('m/s')}`,
    `a = ${format(result.a)} ${unit('m/s2')}`,
  ];
  const scene =
    view.ready && view.view === '3d' && view.quality !== '2d' ? (
      <InclineScene3D
        params={params}
        tau={time.tau}
        quality={view.quality}
        label={m('scene3d')}
        resetLabel={t('view.resetCamera')}
        angleLabel={angleLabel}
        forceLabels={forceLabels}
        decompose={decompose}
        show={show}
        dimText={dimText}
        navigation={navigation}
        cameraRef={cameraRef}
        hud={hud.map((line) => (
          <span key={line}>{line}</span>
        ))}
        onFps={view.reportFps}
        onContextLost={view.lost}
      />
    ) : (
      <InclineSide2D
        params={params}
        tau={time.tau}
        label={m('scene2d')}
        angleLabel={angleLabel}
        forceLabels={forceLabels}
        decompose={decompose}
      />
    );

  const vMax = Math.max(result.v, 0.5);
  const duration = result.moves ? result.t : 0;
  return (
    <div>
      <LabStage
        label={w('label')}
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
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
            <div className="order-2 min-w-0 lg:order-1">{tools}</div>
            <div className="order-1 flex min-w-0 flex-1 flex-col gap-2 lg:order-2">
              {scene}
              {view.degraded ? <Alert tone="info">{t('view.degraded')}</Alert> : null}
              <LabTransport
                running={time.running}
                onRun={time.run}
                onPause={time.stop}
                onToStart={() => time.seek(0)}
                onReset={reset}
                tau={time.tau}
                duration={duration}
                onSeek={time.seek}
                formatTime={(tau, d) =>
                  w('time', { tau: oneDecimal(tau), duration: oneDecimal(d) })
                }
                camera={
                  showing3d
                    ? {
                        onDefault: () => cameraRef.current?.reset(),
                        onZoomIn: () => cameraRef.current?.zoom(0.8),
                        onZoomOut: () => cameraRef.current?.zoom(1.25),
                      }
                    : undefined
                }
                labels={{
                  run: t('run'),
                  pause: t('pause'),
                  toStart: w('toStart'),
                  reset: w('resetParams'),
                  timeline: w('timeline'),
                  defaultView: w('defaultView'),
                  zoomIn: w('zoomIn'),
                  zoomOut: w('zoomOut'),
                  fullscreen: t('fullscreen'),
                  exitFullscreen: t('exitFullscreen'),
                  transport: w('transport'),
                }}
              />
            </div>
          </div>
        }
        panel={{
          title: w('parameters'),
          content: parameters,
          showLabel: t('showPanel'),
          hideLabel: t('hidePanel'),
        }}
        cards={
          <LabCards>
            <LabObservations
              title={m('resultsTitle')}
              items={RESULT_KEYS.map((k) => ({
                id: k,
                label: m(`results.${k}`),
                symbol: inclinedPlane.results[k].symbol,
                value: format(result[k]),
                unit: unit(inclinedPlane.results[k].unit),
              }))}
            />
            <LabChartCard
              label={t('stage.charts')}
              tabs={[
                {
                  id: 'acceleration',
                  label: m('accelerationTitle'),
                  content: (
                    <GameChart
                      title={m('accelerationTitle')}
                      xLabel={`α, ${unit('deg')}`}
                      yLabel={`a, ${unit('m/s2')}`}
                      series={accelerationByAngle(params)}
                      xMax={inclinedPlane.params.angle.max}
                      yMax={Math.max(params.g * 0.9, 0.5)}
                      marker={{ x: params.angle, y: result.a }}
                      description={m('accelerationDescription', {
                        critical: format(result.critical),
                      })}
                    />
                  ),
                },
                {
                  id: 'speed',
                  label: m('speedTitle'),
                  content: (
                    <GameChart
                      title={m('speedTitle')}
                      xLabel={`t, ${unit('s')}`}
                      yLabel={`v, ${unit('m/s')}`}
                      series={[
                        { x: 0, y: 0 },
                        { x: Math.max(result.t, 0.5), y: result.v },
                      ]}
                      xMax={Math.max(result.t, 0.5)}
                      yMax={vMax}
                      marker={{ x: time.tau, y: frame.v }}
                      description={m('speedDescription', {
                        v: format(result.v),
                        t: format(result.t),
                      })}
                    />
                  ),
                },
              ]}
            />
            <LabInsight title={t('stage.insight')}>
              <p
                role="status"
                data-testid="motion-state"
                className={
                  result.moves
                    ? 'text-sm font-medium text-success'
                    : 'text-sm font-medium text-text'
                }
              >
                {result.moves
                  ? m('slides', { a: format(result.a) })
                  : m('rests', { critical: format(result.critical) })}
              </p>
            </LabInsight>
          </LabCards>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          <LabPanel title={w('forcesPanel')} icon="forces" testId="panel-forces">
            <LabLegend
              items={[
                {
                  id: 'N',
                  label: m('results.N'),
                  symbol: 'N',
                  value: format(result.N),
                  unit: unit('N'),
                  color: 'var(--info)',
                },
                {
                  id: 'Ffr',
                  label: m('results.Ffr'),
                  symbol: m('forces.Ffr'),
                  value: format(result.Ffr),
                  unit: unit('N'),
                  color: 'var(--danger)',
                },
                {
                  id: 'Fg',
                  label: m('results.Fg'),
                  symbol: 'mg',
                  value: format(result.Fg),
                  unit: unit('N'),
                  color: 'var(--text)',
                },
                {
                  id: 'ma',
                  label: m('dims.ma'),
                  symbol: 'ma',
                  value: format(params.m * result.a),
                  unit: unit('N'),
                  color: 'var(--success)',
                },
              ]}
            />
          </LabPanel>
          <LabPanel title={w('measurements')} icon="ruler" testId="panel-measurements">
            <LabValues
              items={[
                {
                  id: 'L',
                  label: m('params.L'),
                  symbol: 'L',
                  value: format(params.L),
                  unit: metres,
                },
                {
                  id: 'h',
                  label: m('dims.h'),
                  symbol: 'h',
                  value: format(frame.h),
                  unit: metres,
                },
                {
                  id: 'b',
                  label: m('dims.b'),
                  symbol: 'b',
                  value: format(frame.b),
                  unit: metres,
                },
                {
                  id: 'tau',
                  label: m('readouts.tau'),
                  symbol: 't',
                  value: format(time.tau),
                  unit: unit('s'),
                },
                {
                  id: 's',
                  label: m('readouts.s'),
                  symbol: 's',
                  value: format(frame.s),
                  unit: metres,
                },
                {
                  id: 'speed',
                  label: m('readouts.v'),
                  symbol: 'v',
                  value: format(frame.v),
                  unit: unit('m/s'),
                },
              ]}
            />
          </LabPanel>
        </div>
        <section
          aria-labelledby="incline-steps"
          className="flex flex-col gap-2"
          data-testid="incline-steps"
        >
          <h3 id="incline-steps" className="text-sm font-semibold">
            {m('stepsTitle')}
          </h3>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
            <li>
              {m('step.gravity', {
                m: format(params.m),
                g: format(params.g),
                Fg: format(result.Fg),
              })}
            </li>
            <li>
              {m('step.along', {
                Fg: format(result.Fg),
                angle: format(params.angle),
                Fpar: format(result.Fpar),
              })}
            </li>
            <li>
              {m('step.across', {
                Fg: format(result.Fg),
                angle: format(params.angle),
                N: format(result.N),
              })}
            </li>
            <li>
              {result.moves
                ? m('step.frictionSlides', {
                    mu: format(params.mu),
                    N: format(result.N),
                    Ffr: format(result.Ffr),
                  })
                : m('step.frictionRests', {
                    Ffr: format(result.Ffr),
                    fmax: format(params.mu * result.N),
                  })}
            </li>
            <li>
              {result.moves
                ? m('step.accelerationSlides', {
                    Fpar: format(result.Fpar),
                    Ffr: format(result.Ffr),
                    m: format(params.m),
                    a: format(result.a),
                  })
                : m('step.accelerationRests')}
            </li>
          </ol>
        </section>
      </LabStage>
      {children ? <div className="mt-10 flex flex-col gap-10">{children}</div> : null}
    </div>
  );
}

function SceneLoading() {
  const t = useTranslations('labs.view');
  return (
    <div className="flex h-[clamp(260px,50svh,460px)] items-center justify-center rounded-md bg-surface-muted text-sm text-text-muted">
      {t('loading')}
    </div>
  );
}

const InclineScene3D = dynamic(() => import('./incline-scene3d'), {
  ssr: false,
  loading: SceneLoading,
});
