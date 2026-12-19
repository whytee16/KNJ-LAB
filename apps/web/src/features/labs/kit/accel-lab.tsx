'use client';

import {
  ACCEL_A_MAX,
  ACCEL_LIMITS,
  ACCEL_T_MAX,
  ACCEL_V_MAX,
  ACCEL_X_MAX,
  accel,
  bodyResult,
  reachTime,
  type AccelBody,
  type AccelState,
} from '@knj/physics';
import { Button } from '@knj/ui';
import {
  fmtNum,
  GameChart,
  LabSpeed,
  niceStep,
  useMeasuredWidth,
  LabCard,
  LabCards,
} from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { useModelTime } from '../use-model-time';
import { Readout, Select } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.accel'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

const LANE = ['fill-accent', 'fill-info'] as const;
/** The animation lasts ≈ 8 s at ×1 whatever the observation time. */
const PLAY = 8;

const TIME_ASKS = ['T', 'tStop', 'tGate1', 'tGate2', 'meetTime'];
const SPEED_ASKS = ['v', 'speed', 'v0', 'vGate1', 'vGate2', 'vMeet2', 'vCrash', 'vAvg'];
const LENGTH_ASKS = [
  'x',
  'path',
  'displacement',
  'brakeDist',
  'xStop',
  'sN',
  'gap',
  'meetX',
  'vAvg',
];

/** Ф-02 «Равноускоренное движение» (lab specification, ADR-0017). */
export default function AccelLab(props: KitViewProps<AccelState>) {
  const t = useTranslations('labs.kit.accel');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={accel}
      {...props}
      render={({ state, setState, solution, hidden, conceal }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
          blocked={solution.issues.some((i) => i.kind === 'impossible')}
          hidden={hidden}
          conceal={conceal}
          t={t}
          k={k}
        />
      )}
    />
  );
}

function Vehicle({ kind, lane }: { kind: AccelBody['vehicle']; lane: number }) {
  const fill = LANE[lane % 2];
  return kind === 'cart' ? (
    <g>
      <rect x={-12} y={-14} width={24} height={10} rx={2} className={fill} />
      <circle cx={-7} cy={-3} r={3} className="fill-text" />
      <circle cx={7} cy={-3} r={3} className="fill-text" />
      <rect x={-2} y={-20} width={4} height={6} className="fill-text-muted" />
    </g>
  ) : (
    <g>
      <rect x={-14} y={-18} width={28} height={13} rx={4} className={fill} />
      <circle cx={-8} cy={-4} r={4} className="fill-text" />
      <circle cx={8} cy={-4} r={4} className="fill-text" />
    </g>
  );
}

function Road({
  state,
  tau,
  hideGate,
  unitS,
  unitM,
  label,
}: {
  state: AccelState;
  tau: number;
  hideGate: (k: number) => boolean;
  unitS: string;
  unitM: string;
  label: string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const results = state.bodies.map((_, i) => bodyResult(state, i));
  // The road spans every place the bodies visit (sampled), the gates and the lines.
  const xs: number[] = [];
  results.forEach((r) => {
    for (let i = 0; i <= 60; i++) xs.push(r.x((state.T * i) / 60));
  });
  xs.push(...state.gates);
  if (state.stopLine !== undefined) xs.push(state.stopLine);
  if (state.obstacle !== undefined) xs.push(state.obstacle);
  let lo = Math.min(0, ...xs);
  let hi = Math.max(1, ...xs);
  const step = niceStep(hi - lo || 1, W < 420 ? 4 : 7);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const L = 28;
  const R = W - 28;
  const px = (x: number) => L + ((x - lo) / (hi - lo || 1)) * (R - L);
  const laneY = (i: number) => 86 + i * 34;
  const H = laneY(Math.max(1, state.bodies.length) - 1) + 52;
  const marks: number[] = [];
  for (let x = lo; x <= hi + step * 1e-9; x += step) marks.push(x);
  const b0 = state.bodies[0]!;
  return (
    <div ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        className="w-full"
        data-testid="accel-road"
      >
        <rect
          x={L - 8}
          y={laneY(0) - 6}
          width={R - L + 16}
          height={laneY(state.bodies.length - 1) - laneY(0) + 14}
          rx={6}
          className="fill-surface-muted"
        />
        {marks.map((m) => (
          <g key={m}>
            <line x1={px(m)} x2={px(m)} y1={H - 30} y2={H - 22} className="stroke-text-muted" />
            <text
              x={px(m)}
              y={H - 10}
              textAnchor="middle"
              className="font-num fill-text-muted text-xs"
            >
              {fmtNum(m, 3)}
            </text>
          </g>
        ))}
        <text x={R} y={H - 1} textAnchor="end" className="fill-text-muted text-[10px]">
          {`x, ${unitM}`}
        </text>
        {state.gates.map((g, i) => {
          const tg = reachTime(b0, state.mode, g);
          const passed = tg !== null && tg <= tau + 1e-9 && tg <= state.T + 1e-9;
          const right = px(g) > R - 50;
          return (
            <g
              key={i}
              transform={`translate(${px(g)} ${laneY(0) - 6})`}
              data-testid={`gate-${i + 1}`}
            >
              <rect
                x={-3}
                y={-40}
                width={6}
                height={44}
                className={passed ? 'fill-success' : 'fill-text-muted'}
              />
              <text
                x={right ? -6 : 6}
                y={-30}
                textAnchor={right ? 'end' : 'start'}
                className="font-num fill-text text-[10px]"
              >
                {`${i + 1}${passed && !hideGate(i + 1) ? `: ${fmtNum(tg!, 3)} ${unitS}` : ''}`}
              </text>
            </g>
          );
        })}
        {state.stopLine !== undefined ? (
          <g data-testid="accel-stop-line">
            <line
              x1={px(state.stopLine)}
              x2={px(state.stopLine)}
              y1={laneY(0) - 8}
              y2={laneY(state.bodies.length - 1) + 8}
              className="stroke-danger"
              strokeWidth={3}
              strokeDasharray="6 3"
            />
            <text
              x={px(state.stopLine)}
              y={laneY(0) - 50}
              textAnchor="middle"
              className="fill-danger text-[10px]"
            >
              STOP
            </text>
          </g>
        ) : null}
        {state.obstacle !== undefined ? (
          <rect
            x={px(state.obstacle) - 4}
            y={laneY(0) - 30}
            width={8}
            height={36}
            className="fill-text"
            data-testid="accel-obstacle"
          />
        ) : null}
        {results.map((r, i) => (
          <g
            key={i}
            transform={`translate(${px(r.x(tau))} ${laneY(i) + 4})${state.bodies[i]!.v0 < 0 ? ' scale(-1 1)' : ''}`}
            data-testid={`accel-body-${i}`}
          >
            <Vehicle kind={state.bodies[i]!.vehicle} lane={i} />
          </g>
        ))}
      </svg>
    </div>
  );
}

function Scene({
  state,
  setState,
  values,
  blocked,
  hidden,
  conceal,
  t,
  k,
}: {
  state: AccelState;
  setState: (s: AccelState) => void;
  values: Record<string, number>;
  blocked: boolean;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
  k: K;
}) {
  const kmh = state.display === 'kmh';
  const V = kmh ? 1 / 3.6 : 1;
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const uv = u(kmh ? 'kmph' : 'mps');
  const set = (p: Partial<AccelState>) => setState({ ...state, ...p });
  const setBody = (i: number, p: Partial<AccelBody>) =>
    set({ bodies: state.bodies.map((b, j) => (j === i ? { ...b, ...p } : b)) });

  const [speed, setSpeed] = useState(1);
  const scale = state.T / PLAY;
  const time = useModelTime(PLAY, 'end', speed);
  const key = JSON.stringify(state);
  useEffect(() => time.restart(PLAY), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const tau = blocked ? 0 : time.tau * scale;
  const results = useMemo(() => state.bodies.map((_, i) => bodyResult(state, i)), [state]);
  const r0 = results[0]!;

  const hideTime = hidden !== null && TIME_ASKS.includes(hidden);
  const hideSpeed = hidden !== null && SPEED_ASKS.includes(hidden);
  const hideLength = hidden !== null && LENGTH_ASKS.includes(hidden);
  const hideA = hidden === 'a' || hidden === 'aMod';
  const show = (name: string, unit: string, conv = 1, digits = 3) =>
    conceal(name)
      ? '?'
      : values[name] === undefined
        ? '—'
        : `${fmtNum(values[name]! / conv, digits)} ${unit}`;

  // Charts: sampled; the stop and the turn are corners of the sampled line.
  const N = 160;
  const ts = Array.from({ length: N + 1 }, (_, i) => (state.T * i) / N);
  const xLines = results.map((r) => ts.map((x) => ({ x, y: r.x(x) })));
  const vLine = ts.map((x) => ({ x, y: r0.v(x) / V }));
  const b0 = state.bodies[0]!;
  const aLine = ts.map((x) => {
    const still =
      x < b0.start || (r0.m.stops && x >= r0.m.tZero!) || (r0.crash !== null && x >= r0.crash.t);
    return { x, y: still ? 0 : b0.a };
  });
  const allX = xLines.flat().map((p) => p.y);
  const allV = vLine.map((p) => p.y);
  const probe = {
    tangent: k('chart.tangent'),
    area: k('chart.area'),
    slope: k('chart.slope'),
    areaValue: k('chart.areaValue'),
  };

  const body = (i: number) => {
    const b = state.bodies[i]!;
    return (
      <div className="flex flex-wrap items-end gap-2" data-testid={`accel-body-input-${i}`}>
        <Select
          label={t('vehicle')}
          value={b.vehicle}
          options={[
            { value: 'car', label: t('vehicles.car') },
            { value: 'cart', label: t('vehicles.cart') },
          ]}
          onChange={(vehicle) => setBody(i, { vehicle })}
          testId={`accel-vehicle-${i}`}
        />
        <NumField
          label={t('x0')}
          unit={u('m')}
          value={b.x0}
          min={-ACCEL_X_MAX}
          max={ACCEL_X_MAX}
          allowEmpty={false}
          onChange={(v) => v !== undefined && setBody(i, { x0: v })}
          testId={`accel-x0-${i}`}
        />
        {i === 0 && hidden === 'v0' ? (
          <Readout label={t('v0')} testId="accel-v0-hidden">
            ?
          </Readout>
        ) : (
          <NumField
            label={t('v0')}
            unit={uv}
            value={Math.round((b.v0 / V) * 1000) / 1000}
            min={-ACCEL_V_MAX / V}
            max={ACCEL_V_MAX / V}
            allowEmpty={false}
            onChange={(v) => v !== undefined && setBody(i, { v0: v * V })}
            testId={`accel-v0-${i}`}
          />
        )}
        {i === 0 && hideA ? (
          <Readout label={t('a')} testId="accel-a-hidden">
            ?
          </Readout>
        ) : (
          <NumField
            label={t('a')}
            unit={u('mps2')}
            value={b.a}
            min={-ACCEL_A_MAX}
            max={ACCEL_A_MAX}
            allowEmpty={false}
            onChange={(v) => v !== undefined && setBody(i, { a: v })}
            testId={`accel-a-${i}`}
          />
        )}
        {i > 0 ? (
          <>
            <NumField
              label={t('start')}
              unit={u('s')}
              value={b.start}
              min={0}
              max={ACCEL_T_MAX}
              allowEmpty={false}
              onChange={(v) => v !== undefined && setBody(i, { start: v })}
              testId={`accel-start-${i}`}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11"
              onClick={() => set({ bodies: state.bodies.slice(0, 1) })}
              data-testid="accel-remove-body"
            >
              {t('removeBody')}
            </Button>
          </>
        ) : null}
      </div>
    );
  };

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <Road
            state={state}
            tau={tau}
            hideGate={(g) => hidden === `tGate${g}` || hidden === `vGate${g}`}
            unitS={u('s')}
            unitM={u('m')}
            label={t('roadLabel')}
          />
          <LabSpeed
            speed={speed}
            onSpeed={setSpeed}
            running={time.running}
            onToggle={() => (time.running ? time.stop() : time.run())}
            labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
          />
          <div className="grid grid-cols-3 gap-3">
            <Readout label={t('stopwatch')} testId="accel-stopwatch">
              {hideTime ? '?' : `${fmtNum(tau, 2)} ${u('s')}`}
            </Readout>
            <Readout label={t('speedometer')} testId="accel-speedometer">
              {hideSpeed || hideA ? '?' : `${fmtNum(Math.abs(r0.v(tau)) / V, 2)} ${uv}`}
            </Readout>
            <Readout label={t('tape')} testId="accel-tape">
              {hideLength ? '?' : `${fmtNum(r0.path(tau), 2)} ${u('m')}`}
            </Readout>
          </div>
        </section>
      }
      panel={
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="accel-setup">
            <h2 id="accel-setup" className="text-sm font-semibold">
              {t('setup')}
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              <Select
                label={t('mode')}
                value={state.mode}
                options={[
                  { value: 'brake', label: t('modes.brake') },
                  { value: 'const', label: t('modes.const') },
                ]}
                onChange={(mode) => set({ mode })}
                testId="accel-mode"
              />
              <Select
                label={t('display')}
                value={state.display}
                options={[
                  { value: 'si', label: u('mps') },
                  { value: 'kmh', label: u('kmph') },
                ]}
                onChange={(display) => set({ display })}
                testId="accel-display"
              />
              {hidden === 'T' ? (
                <Readout label={t('T')} testId="accel-T-hidden">
                  ?
                </Readout>
              ) : (
                <NumField
                  label={t('T')}
                  unit={u('s')}
                  value={state.T}
                  min={0.1}
                  max={ACCEL_T_MAX}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ T: v })}
                  testId="accel-T"
                />
              )}
              <NumField
                label={t('n')}
                unit=""
                value={state.n}
                min={1}
                max={ACCEL_T_MAX}
                onChange={(v) =>
                  set({ n: v === undefined ? undefined : Math.max(1, Math.round(v)) })
                }
                placeholder="—"
                testId="accel-n"
              />
            </div>
            {body(0)}
            {state.bodies[1] ? body(1) : null}
            <div className="flex flex-wrap items-end gap-2">
              {state.gates.map((g, i) => (
                <div key={i} className="flex items-end gap-1">
                  <NumField
                    label={t('gate', { k: i + 1 })}
                    unit={u('m')}
                    value={g}
                    min={-ACCEL_X_MAX}
                    max={ACCEL_X_MAX}
                    allowEmpty={false}
                    onChange={(v) =>
                      v !== undefined &&
                      set({ gates: state.gates.map((x, j) => (j === i ? v : x)) })
                    }
                    testId={`accel-gate-${i + 1}`}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    aria-label={t('removeGate', { k: i + 1 })}
                    onClick={() => set({ gates: state.gates.filter((_, j) => j !== i) })}
                  >
                    {'✕'}
                  </Button>
                </div>
              ))}
              {state.gates.length < ACCEL_LIMITS.gate ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  onClick={() => {
                    const last = state.gates[state.gates.length - 1] ?? state.bodies[0]!.x0;
                    set({ gates: [...state.gates, last + 10] });
                  }}
                  data-testid="accel-add-gate"
                >
                  {t('addGate')}
                </Button>
              ) : null}
              {state.bodies.length < ACCEL_LIMITS.body ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  onClick={() =>
                    set({
                      bodies: [
                        ...state.bodies,
                        { vehicle: 'car', x0: state.bodies[0]!.x0, v0: 0, a: 1, start: 0 },
                      ],
                    })
                  }
                  data-testid="accel-add-body"
                >
                  {t('addBody')}
                </Button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <NumField
                label={t('stopLine')}
                unit={u('m')}
                value={state.stopLine}
                min={-ACCEL_X_MAX}
                max={ACCEL_X_MAX}
                onChange={(v) => set({ stopLine: v })}
                placeholder="—"
                testId="accel-stop-line-in"
              />
              <NumField
                label={t('obstacle')}
                unit={u('m')}
                value={state.obstacle}
                min={-ACCEL_X_MAX}
                max={ACCEL_X_MAX}
                onChange={(v) => set({ obstacle: v })}
                placeholder="—"
                testId="accel-obstacle-in"
              />
            </div>
            <p className="text-xs text-text-muted">{t('emptyHint')}</p>
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t('results')}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="accel-values">
                <Readout label={t('value.x', { t: fmtNum(state.T, 3) })} testId="readout-x">
                  {show('x', u('m'))}
                </Readout>
                <Readout label={t('value.v')} testId="readout-v">
                  {show('v', uv, V)}
                </Readout>
                <Readout label={t('value.path')} testId="readout-path">
                  {show('path', u('m'))}
                </Readout>
                <Readout label={t('value.vAvg')} testId="readout-vAvg">
                  {show('vAvg', uv, V)}
                </Readout>
                {values.tStop !== undefined || hidden === 'tStop' ? (
                  <Readout label={t('value.tStop')} testId="readout-tStop">
                    {show('tStop', u('s'))}
                  </Readout>
                ) : null}
                {values.brakeDist !== undefined || hidden === 'brakeDist' ? (
                  <Readout label={t('value.brakeDist')} testId="readout-brakeDist">
                    {show('brakeDist', u('m'))}
                  </Readout>
                ) : null}
                {values.sN !== undefined || hidden === 'sN' ? (
                  <Readout label={t('value.sN', { n: state.n ?? 1 })} testId="readout-sN">
                    {show('sN', u('m'))}
                  </Readout>
                ) : null}
                {state.gates.slice(0, 2).map((_, i) =>
                  values[`tGate${i + 1}`] !== undefined || hidden?.endsWith(String(i + 1)) ? (
                    <Readout
                      key={i}
                      label={t('value.gate', { k: i + 1 })}
                      testId={`readout-gate${i + 1}`}
                    >
                      {conceal(`tGate${i + 1}`) || conceal(`vGate${i + 1}`)
                        ? '?'
                        : `${show(`tGate${i + 1}`, u('s'))} · ${show(`vGate${i + 1}`, uv, V)}`}
                    </Readout>
                  ) : null,
                )}
                {values.meetTime !== undefined || hidden === 'meetTime' || hidden === 'meetX' ? (
                  <Readout label={t('value.meet')} testId="readout-meet">
                    {conceal('meetTime') || conceal('meetX') || conceal('vMeet2')
                      ? '?'
                      : `${show('meetTime', u('s'))} · ${show('meetX', u('m'))}`}
                  </Readout>
                ) : null}
              </div>
            </section>
          </LabCard>
          {hidden !== null || blocked ? null : (
            <LabCard>
              <section className="grid gap-6 lg:grid-cols-3">
                <GameChart
                  title={t('chartX')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`x, ${u('m')}`}
                  series={xLines[0]!}
                  more={xLines
                    .slice(1)
                    .map((points) => ({ points, tone: 'info' as const, label: t('body2') }))}
                  label={state.bodies.length > 1 ? t('body1') : undefined}
                  xMax={state.T}
                  yMax={Math.max(1e-9, ...allX)}
                  yMin={Math.min(0, ...allX)}
                  marker={{ x: tau, y: r0.x(tau) }}
                  description={t('chartXText')}
                  probe={probe}
                />
                <GameChart
                  title={t('chartV')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`v, ${uv}`}
                  series={vLine}
                  xMax={state.T}
                  yMax={Math.max(1e-9, ...allV)}
                  yMin={Math.min(0, ...allV)}
                  marker={{ x: tau, y: r0.v(tau) / V }}
                  description={t('chartVText')}
                  probe={probe}
                />
                <GameChart
                  title={t('chartA')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`a, ${u('mps2')}`}
                  series={aLine}
                  xMax={state.T}
                  yMax={Math.max(1, Math.abs(b0.a))}
                  yMin={Math.min(0, b0.a)}
                  description={t('chartAText')}
                />
              </section>
            </LabCard>
          )}
        </LabCards>
      }
    ></KitStage>
  );
}
