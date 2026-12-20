'use client';

import type { Locale } from '@knj/i18n';
import {
  deviationSeries,
  glassIndex,
  indexSeries,
  prism,
  RED_NM,
  VIOLET_NM,
  YELLOW_NM,
  type PrismParams,
} from '@knj/physics';
import { GameChart, LabCards, LabChartCard, LabInsight, LabObservations } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useId, useState, type ReactNode } from 'react';
import { LabFrame3D, SceneLoading } from '../lab-frame-3d';
import { useLabSession } from '../use-lab-session';
import { CalcSteps, ModelControls, useLabFormat, useModelMessages } from './common';
import { wavelengthColor } from './prism-geometry';
import { PrismSide2D } from './prism-side2d';

const PrismScene3D = dynamic(() => import('./prism-scene3d'), {
  ssr: false,
  loading: SceneLoading,
});

/** Colour strip of the spectrum on the screen, red → violet, placed by the deviation of each colour. */
function SpectrumStrip({
  params,
  label,
  caption,
}: {
  params: PrismParams;
  label: string;
  caption: string;
}) {
  // A fixed angular scale (15°) so that crown and flint can be compared by eye.
  const SCALE = 15;
  const r = prism.compute(params);
  const stops: { nm: number; x: number }[] = [];
  for (let nm = RED_NM; nm >= VIOLET_NM; nm -= 10) {
    const d = prism.compute({ ...params, light: 1, lambda: nm });
    if (d.tir) continue;
    stops.push({ nm, x: ((d.delta - r.deltaRed) / SCALE) * 100 });
  }
  const shown = stops.filter((s) => s.x <= 100);
  const id = `spectrum-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const x0 = shown[0]?.x ?? 0;
  const x1 = shown[shown.length - 1]?.x ?? 0;
  const r3 = (v: number) => Number(v.toFixed(3));
  return (
    <figure className="flex flex-col gap-1" data-testid="prism-spectrum">
      <svg
        role="img"
        aria-label={label}
        viewBox="0 0 100 10"
        preserveAspectRatio="none"
        className="h-6 w-full rounded-md border border-border bg-[#14110d]"
      >
        {shown.length > 1 ? (
          <>
            <defs>
              <linearGradient id={id}>
                {shown.map((s) => (
                  <stop
                    key={s.nm}
                    offset={r3((s.x - x0) / (x1 - x0 || 1))}
                    stopColor={wavelengthColor(s.nm)}
                  />
                ))}
              </linearGradient>
            </defs>
            <rect
              x={r3(x0)}
              y={0}
              width={r3(Math.max(x1 - x0, 0.4))}
              height={10}
              fill={`url(#${id})`}
            />
          </>
        ) : null}
      </svg>
      <figcaption className="text-xs text-text-muted">{caption}</figcaption>
    </figure>
  );
}

/** «Призма и спектр»: dispersion of white light in a glass prism. */
export default function PrismLab({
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
  defaults: PrismParams;
  initial: PrismParams;
  canSave: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('labs');
  const m = useModelMessages(code);
  const { format, format4, unit } = useLabFormat(locale);
  const [params, setParams] = useState(initial);
  const saveStatus = useLabSession(code, params, canSave);
  const r = prism.compute(params);
  const deg = unit('deg');
  const nm = unit('nm');
  const white = params.light === 0;
  const shownNm = white ? YELLOW_NM : params.lambda;
  const labels = {
    white: m('white'),
    screen: m('screen'),
    tir: m('tir'),
    lamp: m('lamp'),
  };
  const glass = m(`choices.glass.${prism.params.glass.choices![params.glass]!.key}`);

  const steps = [
    m(white ? 'step.nWhite' : 'step.n', { nm: format(shownNm), n: format4(r.n) }),
    m('step.r1', { i: format(params.i), n: format4(r.n), r1: format(r.r1), deg }),
    m('step.r2', { A: format(params.A), r1: format(r.r1), r2: format(r.r2), deg }),
    r.tir
      ? m('step.tir', { s: format(r.n * Math.sin((r.r2 * Math.PI) / 180)) })
      : m('step.i2', { i2: format(r.i2), deg }),
    ...(r.tir
      ? []
      : [
          m('step.delta', {
            i: format(params.i),
            i2: format(r.i2),
            A: format(params.A),
            delta: format(r.delta),
            deg,
          }),
        ]),
    m('step.min', {
      A: format(params.A),
      dmin: format(r.deltaMin),
      imin: format(r.iMin),
      n: format4(r.n),
      deg,
    }),
  ];

  const status =
    r.blocked === 2
      ? m('statusTir')
      : white
        ? r.blocked === 1
          ? m('statusPartial')
          : m('statusWhite', { spread: format(r.spread), glass })
        : m('statusSingle', {
            lambda: format(params.lambda),
            delta: format(r.delta),
            dmin: format(r.deltaMin),
            imin: format(r.iMin),
          });

  const observations = white
    ? [
        { id: 'nViolet', value: format4(r.nViolet), unit: '' },
        { id: 'nRed', value: format4(r.nRed), unit: '' },
        {
          id: 'deltaViolet',
          value: r.blocked ? '—' : format(r.deltaViolet),
          unit: r.blocked ? '' : deg,
        },
        {
          id: 'deltaRed',
          value: r.blocked === 2 ? '—' : format(r.deltaRed),
          unit: r.blocked === 2 ? '' : deg,
        },
        { id: 'spread', value: r.blocked ? '—' : format(r.spread), unit: r.blocked ? '' : deg },
        { id: 'deltaMin', label: 'deltaMinYellow', value: format(r.deltaMin), unit: deg },
      ]
    : [
        { id: 'n', value: format4(r.n), unit: '' },
        { id: 'r1', value: format(r.r1), unit: deg },
        { id: 'i2', value: r.tir ? '—' : format(r.i2), unit: r.tir ? '' : deg },
        { id: 'delta', value: r.tir ? '—' : format(r.delta), unit: r.tir ? '' : deg },
        { id: 'deltaMin', value: format(r.deltaMin), unit: deg },
        { id: 'iMin', value: format(r.iMin), unit: deg },
      ];

  const nSeries = indexSeries(params.glass);
  const nLow = Math.floor(glassIndex(params.glass, RED_NM) * 100) / 100;
  const nHigh = Math.ceil(glassIndex(params.glass, VIOLET_NM) * 100) / 100;
  const dSeries = deviationSeries(params);

  return (
    <LabFrame3D
      header={header}
      controls={
        <ModelControls
          model={prism}
          params={params}
          locale={locale}
          onChange={(k, v) => setParams({ ...params, [k]: v })}
        />
      }
      running={false}
      onRun={() => {}}
      onPause={() => {}}
      onReset={() => setParams(defaults)}
      runnable={false}
      canSave={canSave}
      saveStatus={saveStatus}
      scene3d={(h) => (
        <PrismScene3D
          {...h}
          params={params}
          labels={labels}
          label={m('scene3d')}
          resetLabel={t('view.resetCamera')}
        />
      )}
      scene2d={<PrismSide2D params={params} label={m('scene2d')} labels={labels} />}
      cards={
        <LabCards>
          <LabObservations
            title={m('resultsTitle')}
            items={observations.map(
              (o: { id: string; label?: string; value: string; unit: string }) => ({
                id: o.id,
                label: m(`results.${o.label ?? o.id}`),
                symbol: prism.results[o.id as keyof typeof prism.results].symbol,
                value: o.value,
                unit: o.unit,
              }),
            )}
          />
          <LabChartCard
            label={t('stage.charts')}
            tabs={[
              {
                id: 'deviation',
                label: m('chartDeviation'),
                content: (
                  <GameChart
                    title={m('chartDeviation')}
                    xLabel={`i, ${deg}`}
                    yLabel={`δ, ${deg}`}
                    series={dSeries}
                    xMax={90}
                    yMax={90}
                    marker={r.tir ? undefined : { x: params.i, y: r.delta }}
                    description={m('chartDeviationText', {
                      dmin: format(r.deltaMin),
                      imin: format(r.iMin),
                    })}
                  />
                ),
              },
              {
                id: 'index',
                label: m('chartIndex'),
                content: (
                  <GameChart
                    title={m('chartIndex')}
                    xLabel={`λ, ${nm}`}
                    yLabel="n"
                    series={nSeries}
                    xMin={VIOLET_NM}
                    xMax={RED_NM}
                    yMin={nLow}
                    yMax={nHigh}
                    marker={{ x: shownNm, y: r.n }}
                    description={m('chartIndexText', { glass })}
                  />
                ),
              },
            ]}
          />
          <LabInsight
            title={t('stage.insight')}
            formula={{ label: m('formulaLabel'), content: 'n = sin((A + δmin)/2) / sin(A/2)' }}
          >
            <p role="status" data-testid="optics-status" className="text-sm font-medium text-text">
              {status}
            </p>
            {white ? (
              <SpectrumStrip
                params={params}
                label={m('spectrumLabel')}
                caption={m('spectrumCaption')}
              />
            ) : null}
          </LabInsight>
        </LabCards>
      }
      below={<CalcSteps title={m('stepsTitle')} testId="optics-steps" steps={steps} />}
    >
      {children}
    </LabFrame3D>
  );
}
