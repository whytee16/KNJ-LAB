'use client';

import { INSTRUMENTS, bestRange, readInstrument, type InstrumentSpec } from '@knj/lab-kit';
import {
  PENDULUM_FRAMES,
  PENDULUM_L_MAX,
  PENDULUM_L_MIN,
  PLANETS,
  THREAD_STRENGTHS,
  oscillationsBy,
  swing,
  swingAt,
  runSwing,
  type SwingRun,
  type SwingState,
} from '@knj/physics';
import {
  fmtNum,
  GameChart,
  InstrumentDial,
  LabSpeed,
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

type T = ReturnType<typeof useTranslations<'labs.kit.pendulum'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

const SENSOR: InstrumentSpec = {
  ...INSTRUMENTS.dynamometer,
  ranges: [
    ...INSTRUMENTS.dynamometer.ranges,
    { max: 200, division: 2 },
    { max: 1000, division: 10 },
  ],
};
const DEG = 180 / Math.PI;

/** Ф-17 «Математический маятник» (lab specification, ADR-0017). */
export default function PendulumLab(props: KitViewProps<SwingState>) {
  const t = useTranslations('labs.kit.pendulum');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={swing}
      {...props}
      render={({ state, setState, solution, hidden, conceal, mode }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
          hidden={hidden}
          conceal={conceal}
          free={mode === 'free'}
          t={t}
          k={k}
        />
      )}
    />
  );
}

function Scene({
  state,
  setState,
  values,
  hidden,
  conceal,
  free,
  t,
  k,
}: {
  state: SwingState;
  setState: (s: SwingState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  free: boolean;
  t: T;
  k: K;
}) {
  const run = useMemo(() => runSwing(state), [state]);
  const duration = run.duration;
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(duration, 'start', speed);
  useEffect(() => time.restart(duration), [duration]); // eslint-disable-line react-hooks/exhaustive-deps
  const tau = time.tau;
  const now = swingAt(run, tau);
  const set = (p: Partial<SwingState>) => setState({ ...state, ...p });
  const u = (x: string) => k(`units.${x}` as 'units.m');

  // In task mode the instruments that would read the asked value off directly are masked.
  const hideTime = hidden === 'T' || hidden === 'nu' || hidden === 'N';
  const hideLength = hidden === 'l';
  const hideSpeed = hidden === 'vmax' || hidden === 'energy';
  const hideTension = hidden === 'tension';
  const readout = (key: string, unit: string, digits = 3) =>
    conceal(key) || (key === 'Tformula' && hideTime) || (key === 'Tformula' && hideLength)
      ? '?'
      : values[key] === undefined
        ? '—'
        : `${fmtNum(values[key]!, digits)} ${unit}`;

  const [range, setRange] = useState<number | null>(null);
  const rng = range ?? bestRange(SENSOR, values.tension ?? state.m * run.geff);
  const dial = readInstrument(SENSOR, hideTension ? 0 : now.T, rng);
  const planet = PLANETS.find((p) => p.g === state.g)?.key ?? 'custom';

  const N = 240;
  const thetaPts = Array.from({ length: N + 1 }, (_, i) => {
    const x = (duration * i) / N;
    return { x, y: swingAt(run, x).theta * DEG };
  });
  const energy = Array.from({ length: N + 1 }, (_, i) => {
    const s = swingAt(run, (duration * i) / N);
    return {
      x: s.t,
      ek: (state.m * s.v * s.v) / 2,
      ep: state.m * run.geff * (state.l - s.y),
    };
  });
  const thMax = Math.max(1, ...thetaPts.map((p) => Math.abs(p.y)));
  const eMax = Math.max(1e-6, ...energy.map((e) => Math.max(e.ek, e.ep)));

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <Drawing
            state={state}
            run={run}
            tau={tau}
            label={t('sceneLabel')}
            t={t}
            hideLength={hideLength}
          />
          <LabSpeed
            speed={speed}
            onSpeed={setSpeed}
            running={time.running}
            onToggle={() => (time.running ? time.stop() : time.run())}
            labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Readout label={t('stopwatch')} testId="pendulum-time">
              {hideTime ? '?' : `${fmtNum(tau, 2)} ${u('s')}`}
            </Readout>
            <Readout label={t('counter')} testId="pendulum-count">
              {hideTime ? '?' : oscillationsBy(run, tau)}
            </Readout>
            <Readout label={t('ruler')} testId="pendulum-ruler">
              {hideLength ? '?' : `${fmtNum(state.l, 3)} ${u('m')}`}
            </Readout>
            <Readout label={t('protractor')} testId="pendulum-angle">
              {`${fmtNum(now.theta * DEG, 1)}°`}
            </Readout>
          </div>
          <InstrumentDial
            name={t('sensor')}
            symbol="T"
            unit={u('N')}
            max={SENSOR.ranges[rng]!.max}
            reading={dial}
            ranges={SENSOR.ranges.map((r) => r.max)}
            range={rng}
            onRange={setRange}
            digits={2}
            labels={{
              overflow: k('instrument.overflow'),
              burnt: k('instrument.burnt'),
              reversed: k('instrument.reversed'),
              range: k('instrument.range'),
            }}
          />
        </section>
      }
      panel={
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="pd-params">
            <h2 id="pd-params" className="text-sm font-semibold">
              {t('params')}
            </h2>
            <div className="flex flex-wrap items-end gap-3">
              <Select
                label={t('planet')}
                value={planet}
                options={[
                  ...PLANETS.map((p) => ({
                    value: p.key,
                    label: `${t(`planets.${p.key}`)} · ${fmtNum(p.g, 2)}`,
                  })),
                  ...(planet === 'custom'
                    ? [{ value: 'custom', label: `g = ${fmtNum(state.g, 2)}` }]
                    : []),
                ]}
                onChange={(v) => {
                  const p = PLANETS.find((x) => x.key === v);
                  if (p) set({ g: p.g });
                }}
                testId="pendulum-planet"
              />
              <Select
                label={t('frame')}
                value={state.frame}
                options={PENDULUM_FRAMES.map((f) => ({ value: f, label: t(`frames.${f}`) }))}
                onChange={(frame) => set({ frame })}
                testId="pendulum-frame"
              />
              {free ? (
                <Select
                  label={t('strength')}
                  value={state.strength === undefined ? 'inf' : String(state.strength)}
                  options={[
                    { value: 'inf', label: t('unbreakable') },
                    ...THREAD_STRENGTHS.map((s) => ({ value: String(s), label: `${s} ${u('N')}` })),
                  ]}
                  onChange={(v) => set({ strength: v === 'inf' ? undefined : Number(v) })}
                  testId="pendulum-strength"
                />
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <NumField
                label={t('l')}
                unit={u('m')}
                value={hideLength ? undefined : state.l}
                min={PENDULUM_L_MIN}
                max={PENDULUM_L_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ l: v })}
                testId="pendulum-l"
              />
              <NumField
                label={t('m')}
                unit={u('kg')}
                value={state.m}
                min={0.01}
                max={10}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ m: v })}
                testId="pendulum-m"
              />
              <NumField
                label={t('angle')}
                unit="°"
                value={state.angle}
                max={179}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ angle: v })}
                testId="pendulum-angle0"
              />
              <NumField
                label={t('v0')}
                unit={u('mps')}
                value={state.v0}
                max={50}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ v0: v })}
                testId="pendulum-v0"
              />
              <NumField
                label="g"
                unit={u('mps2')}
                value={state.g}
                min={0.1}
                max={30}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ g: v })}
                testId="pendulum-g"
              />
              {state.frame !== 'lab' ? (
                <NumField
                  label={t(state.frame === 'elevator' ? 'aLift' : 'aWagon')}
                  unit={u('mps2')}
                  value={state.a}
                  min={-30}
                  max={30}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ a: v })}
                  testId="pendulum-a"
                />
              ) : null}
              <NumField
                label={t('damping')}
                unit={t('perSecond')}
                value={state.damping}
                max={5}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ damping: v })}
                testId="pendulum-damping"
              />
            </div>
            <p className="text-xs text-text-muted">{t(`frameHint.${state.frame}`)}</p>
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t('results')}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="pendulum-values">
                <Readout label={t('value.T')} testId="readout-T">
                  {readout('T', u('s'))}
                </Readout>
                <Readout label={t('value.Tformula')} testId="readout-Tformula">
                  {readout('Tformula', u('s'))}
                </Readout>
                <Readout label={t('value.nu')} testId="readout-nu">
                  {readout('nu', u('Hz'))}
                </Readout>
                {state.frame !== 'lab' ? (
                  <Readout label={t('value.geff')} testId="readout-geff">
                    {readout('geff', u('mps2'))}
                  </Readout>
                ) : null}
                <Readout label={t('value.vmax')} testId="readout-vmax">
                  {readout('vmax', u('mps'))}
                </Readout>
                <Readout label={t('value.tension')} testId="readout-tension">
                  {readout('tension', u('N'))}
                </Readout>
                <Readout label={t('value.energy')} testId="readout-energy">
                  {readout('energy', u('J'))}
                </Readout>
                {values.N !== undefined ? (
                  <Readout
                    label={t('value.N', { t: fmtNum(state.duration!, 2) })}
                    testId="readout-N"
                  >
                    {readout('N', '', 2)}
                  </Readout>
                ) : null}
              </div>
            </section>
          </LabCard>
          <LabCard>
            <section className="grid gap-6 lg:grid-cols-2">
              {hideTime ? null : (
                <GameChart
                  title={t('chartTheta')}
                  xLabel={`t, ${u('s')}`}
                  yLabel="θ, °"
                  series={thetaPts}
                  xMax={duration}
                  yMax={thMax}
                  yMin={-thMax}
                  marker={{ x: tau, y: now.theta * DEG }}
                  description={t('chartThetaText')}
                />
              )}
              {hideSpeed ? null : (
                <GameChart
                  title={t('chartEnergy')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`E, ${u('J')}`}
                  series={energy.map((e) => ({ x: e.x, y: e.ek }))}
                  label={t('ek')}
                  more={[
                    {
                      points: energy.map((e) => ({ x: e.x, y: e.ep })),
                      tone: 'info',
                      label: t('ep'),
                    },
                  ]}
                  xMax={duration}
                  yMax={eMax}
                  description={t('chartEnergyText')}
                />
              )}
            </section>
          </LabCard>
        </LabCards>
      }
    ></KitStage>
  );
}

// ---------- drawing

function Drawing({
  state,
  run,
  tau,
  label,
  t,
  hideLength,
}: {
  state: SwingState;
  run: SwingRun;
  tau: number;
  label: string;
  t: T;
  hideLength: boolean;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = 320;
  const cabin = state.frame !== 'lab';
  const px0 = W / 2;
  // A swing above the pivot (over 90°, a full turn) needs the pivot in the middle.
  const high = run.samples.some((p) => p.mode !== 'broken' && p.y < 0);
  const py0 = high ? H / 2 : 34;
  const scale = Math.min((high ? H / 2 - 24 : 200) / state.l, 400);
  const now = swingAt(run, tau);
  // The cabin's vertical is tilted backwards in an accelerating wagon.
  const phi = -run.tilt;
  const rot = (x: number, y: number) => [
    px0 + scale * (x * Math.cos(phi) + y * Math.sin(phi)),
    py0 + scale * (-x * Math.sin(phi) + y * Math.cos(phi)),
  ];
  const [bx, by] = rot(now.x, now.y);
  const r = Math.max(6, Math.min(16, 6 + Math.cbrt(state.m) * 6));
  const arcR = 46;
  const ticks = [-90, -60, -30, 0, 30, 60, 90];
  const vert = rot(0, state.l);

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={label}
        data-testid="pendulum-scene"
      >
        <defs>
          <marker
            id="pd-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" className="fill-warning" />
          </marker>
        </defs>
        {cabin ? (
          <g data-testid="pendulum-cabin">
            <rect
              x={8}
              y={8}
              width={W - 16}
              height={H - 30}
              rx={8}
              fill="none"
              className="stroke-text-muted"
              strokeWidth={2}
            />
            {state.frame === 'wagon' ? (
              <>
                <circle cx={60} cy={H - 16} r={10} className="fill-text-muted" />
                <circle cx={W - 60} cy={H - 16} r={10} className="fill-text-muted" />
              </>
            ) : null}
            {state.a !== 0 ? (
              <g>
                <line
                  x1={W - 40}
                  y1={state.frame === 'elevator' ? H / 2 + (state.a > 0 ? 24 : -24) : 30}
                  x2={state.frame === 'elevator' ? W - 40 : W - 40 + (state.a > 0 ? 24 : -24)}
                  y2={state.frame === 'elevator' ? H / 2 + (state.a > 0 ? -24 : 24) : 30}
                  className="stroke-warning"
                  strokeWidth={2.5}
                  markerEnd="url(#pd-arrow)"
                />
                <text
                  x={W - 60}
                  y={state.frame === 'elevator' ? H / 2 + 44 : 50}
                  className="fill-text text-xs"
                  textAnchor="middle"
                >
                  {`a = ${fmtNum(state.a, 2)}`}
                </text>
              </g>
            ) : null}
          </g>
        ) : null}
        {/* Stand */}
        <line
          x1={px0 - 70}
          y1={py0}
          x2={px0 + 70}
          y2={py0}
          className="stroke-text-muted"
          strokeWidth={5}
        />
        {/* Protractor around the effective vertical */}
        <g data-testid="pendulum-protractor">
          {ticks.map((d) => {
            const a = (d * Math.PI) / 180;
            const [x1, y1] = rot(
              ((arcR - 6) / scale) * Math.sin(a),
              ((arcR - 6) / scale) * Math.cos(a),
            );
            const [x2, y2] = rot((arcR / scale) * Math.sin(a), (arcR / scale) * Math.cos(a));
            return (
              <line
                key={d}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                className="stroke-text-muted"
                strokeWidth={1.2}
              />
            );
          })}
          <line
            x1={px0}
            y1={py0}
            x2={vert[0]}
            y2={vert[1]}
            className="stroke-text-muted"
            strokeDasharray="4 4"
          />
          <path
            d={`M ${rot(-arcR / scale, 0).join(' ')} A ${arcR} ${arcR} 0 0 0 ${rot(arcR / scale, 0).join(' ')}`}
            fill="none"
            className="stroke-text-muted"
            strokeWidth={1}
          />
        </g>
        {now.mode === 'taut' ? (
          <line
            x1={px0}
            y1={py0}
            x2={bx}
            y2={by}
            className="stroke-text"
            strokeWidth={1.6}
            data-testid="pendulum-thread"
          />
        ) : null}
        <circle cx={bx} cy={by} r={r} className="fill-accent" data-testid="pendulum-bob" />
        <circle cx={px0} cy={py0} r={3.5} className="fill-text" />
        <text x={px0 + 10} y={py0 + 18} className="fill-text-muted text-xs">
          {hideLength ? 'l = ?' : `l = ${fmtNum(state.l, 3)}`}
        </text>
        {now.mode === 'broken' ? (
          <text x={12} y={H - 10} className="fill-danger text-xs" data-testid="pendulum-broken">
            {t('broken')}
          </text>
        ) : null}
        {now.mode === 'free' ? (
          <text x={12} y={H - 10} className="fill-text-muted text-xs">
            {t('flying')}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
