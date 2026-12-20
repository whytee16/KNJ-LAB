'use client';

import type { Locale } from '@knj/i18n';
import {
  CORD_LENGTH,
  waveAt,
  waveProfile,
  wavePointSeries,
  waves,
  waveVelocityAt,
  type WaveParams,
} from '@knj/physics';
import { cn } from '@knj/ui';
import { GameChart, LabCards, LabChartCard, LabInsight, LabObservations } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useState, type ReactNode } from 'react';
import { LabFrame3D, SceneLoading } from '../lab-frame-3d';
import {
  CalcSteps,
  ModelControls,
  serifNu,
  useLabFormat,
  useModelMessages,
} from '../optics/common';
import { useLabSession } from '../use-lab-session';
import { useModelTime } from '../use-model-time';
import { useReadableTau } from '../use-readable';
import { WavesSide2D } from './waves-side2d';

const WavesScene3D = dynamic(() => import('./waves-scene3d'), {
  ssr: false,
  loading: SceneLoading,
});

/** How long one run lasts, s of model time. */
const DURATION = 60;
const SPEEDS = [
  { v: 1, key: 'x1' },
  { v: 0.25, key: 'x025' },
  { v: 0.1, key: 'x01' },
] as const;

/** «Механические волны»: a travelling and a standing wave on a cord or a spring. */
export default function WavesLab({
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
  defaults: WaveParams;
  initial: WaveParams;
  canSave: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('labs');
  const m = useModelMessages(code);
  const { format, unit } = useLabFormat(locale);
  const [params, setParams] = useState(initial);
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(DURATION, 'start', speed);
  const shown = useReadableTau(time.tau, time.running);
  const saveStatus = useLabSession(code, params, canSave);
  const r = waves.compute(params);
  const standing = params.mode === 1;
  const longitudinal = params.kind === 1;
  const cm = unit('cm');
  const sec = unit('s');
  const sPoint = waveAt(params, params.xp, shown) * 100;
  const vPoint = waveVelocityAt(params, params.xp, shown);
  const reached = standing || shown >= r.delay;

  const change = (next: WaveParams, keepTime = false) => {
    setParams(next);
    // Moving the marked point does not disturb the wave; any other change starts it again.
    if (!keepTime) time.restart(DURATION);
  };
  const labels = {
    source: m('source'),
    fixedEnd: m('fixedEnd'),
    absorber: m('absorber'),
    point: m('point'),
    lambda: `λ = ${format(r.lambda)} ${unit('m')}`,
    halfLambda: `λ/2 = ${format(r.nodeGap)} ${unit('m')}`,
    metre: unit('m'),
  };

  const tChart = Math.min(DURATION, standing ? 4 * r.T : r.delay + 4 * r.T);
  const status = standing
    ? m('statusStanding', {
        n: params.n,
        nodes: r.nodes,
        antinodes: r.antinodes,
        f: format(r.freq),
      })
    : !time.running && shown === 0
      ? m('statusIdle')
      : reached
        ? m(longitudinal ? 'statusAlong' : 'statusAcross', {
            d: format(r.delay),
            lag: format(r.lag),
          })
        : m('statusNotYet', { d: format(r.delay - shown) });

  const steps = standing
    ? [
        m('step.standingLambda', {
          L: format(CORD_LENGTH),
          n: params.n,
          lambda: format(r.lambda),
        }),
        m('step.standingFreq', {
          n: params.n,
          v: format(params.v),
          L: format(CORD_LENGTH),
          f: format(r.freq),
        }),
        m('step.nodes', { gap: format(r.nodeGap), nodes: r.nodes, antinodes: r.antinodes }),
      ]
    : [
        m('step.lambda', { v: format(params.v), f: format(params.f), lambda: format(r.lambda) }),
        m('step.period', { f: format(params.f), T: format(r.T) }),
        m('step.delay', {
          x: format(params.xp),
          v: format(params.v),
          d: format(r.delay),
          lag: format(r.lag),
        }),
      ];

  const items = [
    { id: 'time', label: m('readouts.time'), symbol: 't', value: format(shown), unit: sec },
    {
      id: 's',
      label: m(longitudinal ? 'readouts.sAlong' : 'readouts.sAcross'),
      symbol: 's',
      value: format(sPoint),
      unit: cm,
    },
    {
      id: 'vPoint',
      label: m('readouts.vPoint'),
      symbol: 'u',
      value: format(vPoint),
      unit: unit('m/s'),
    },
    {
      id: 'lambda',
      label: m('results.lambda'),
      symbol: 'λ',
      value: format(r.lambda),
      unit: unit('m'),
    },
    { id: 'freq', label: m('results.freq'), symbol: 'ν', value: format(r.freq), unit: unit('Hz') },
    standing
      ? { id: 'nodes', label: m('results.nodes'), symbol: '', value: String(r.nodes), unit: '' }
      : { id: 'delay', label: m('results.delay'), symbol: 'Δt', value: format(r.delay), unit: sec },
  ];

  return (
    <LabFrame3D
      header={header}
      controls={
        <>
          <ModelControls
            model={waves}
            params={params}
            locale={locale}
            onChange={(k, v) => change({ ...params, [k]: v }, k === 'xp')}
          />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t('speed.title')}</span>
            <div
              role="group"
              aria-label={t('speed.title')}
              className="flex w-fit rounded-full border border-border bg-surface p-0.5"
            >
              {SPEEDS.map((sp) => (
                <button
                  key={sp.v}
                  type="button"
                  aria-pressed={speed === sp.v}
                  onClick={() => setSpeed(sp.v)}
                  className={cn(
                    'font-num grid h-10 min-w-11 place-items-center rounded-full px-2 text-sm transition-colors duration-150',
                    speed === sp.v
                      ? 'bg-accent font-semibold text-accent-contrast'
                      : 'text-text-muted hover:bg-surface-muted',
                  )}
                  data-testid={`waves-${sp.key}`}
                >
                  {t(`speed.${sp.key}`)}
                </button>
              ))}
            </div>
          </div>
        </>
      }
      running={time.running}
      onRun={time.run}
      onPause={time.stop}
      onReset={() => change(defaults)}
      canSave={canSave}
      saveStatus={saveStatus}
      scene3d={(h) => (
        <WavesScene3D
          {...h}
          params={params}
          t={time.tau}
          labels={labels}
          label={m('scene3d')}
          resetLabel={t('view.resetCamera')}
        />
      )}
      scene2d={<WavesSide2D params={params} t={time.tau} label={m('scene2d')} labels={labels} />}
      cards={
        <LabCards>
          <LabObservations title={m('resultsTitle')} items={items} />
          <LabChartCard
            label={t('stage.charts')}
            tabs={[
              {
                id: 'shape',
                label: m('chartShape'),
                content: (
                  <GameChart
                    title={m('chartShape')}
                    xLabel={`x, ${unit('m')}`}
                    yLabel={`s, ${cm}`}
                    series={waveProfile(params, time.tau).map((p) => ({ x: p.x, y: p.y * 100 }))}
                    xMax={CORD_LENGTH}
                    yMax={params.A}
                    yMin={-params.A}
                    marker={{ x: params.xp, y: waveAt(params, params.xp, time.tau) * 100 }}
                    description={m(standing ? 'chartShapeStanding' : 'chartShapeText', {
                      lambda: format(r.lambda),
                    })}
                  />
                ),
              },
              {
                id: 'point',
                label: m('chartPoint'),
                content: (
                  <GameChart
                    title={m('chartPoint')}
                    xLabel={`t, ${sec}`}
                    yLabel={`s, ${cm}`}
                    series={wavePointSeries(params, tChart).map((p) => ({ x: p.x, y: p.y * 100 }))}
                    xMax={tChart}
                    yMax={params.A}
                    yMin={-params.A}
                    marker={time.tau <= tChart ? { x: time.tau, y: sPoint } : undefined}
                    description={m('chartPointText', { T: format(r.T), A: format(r.ampPoint) })}
                  />
                ),
              },
            ]}
          />
          <LabInsight
            title={t('stage.insight')}
            formula={{
              label: m(standing ? 'formulaStanding' : 'formulaTravelling'),
              content: serifNu(standing ? 'L = n·λ/2,  ν = n·v/(2L)' : 'v = λ·ν'),
            }}
          >
            <p role="status" data-testid="waves-status" className="text-sm font-medium text-text">
              {status}
            </p>
          </LabInsight>
        </LabCards>
      }
      below={<CalcSteps title={m('stepsTitle')} testId="waves-steps" steps={steps.map(serifNu)} />}
    >
      {children}
    </LabFrame3D>
  );
}
