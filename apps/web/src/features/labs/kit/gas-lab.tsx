'use client';

import {
  GAS_PROCESSES,
  GASES,
  gas,
  gasAt,
  R_GAS,
  loadAt,
  runGas,
  T_ZERO_C,
  type GasPoint,
  type GasProcess,
  type GasRun,
  type GasState,
} from '@knj/physics';
import { fmtNum, GameChart, LabCard, LabCards, LabSpeed, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { useModelTime } from '../use-model-time';
import { Readout, Select } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.gas'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

/** Duration of the process animation, s. */
const PLAY = 3;
const ATM = 101_325;

/** Values that give each other away in one step. */
const GROUPS = [
  ['p1', 'pA', 'pB', 'load1'],
  ['p2', 'kp', 'dp', 'load2'],
  ['V1'],
  ['V2', 'kV', 'dV'],
  ['T1'],
  ['T2', 'kT', 'dT', 't2C'],
  ['n', 'm', 'dm', 'share', 'n2'],
  ['M', 'rho1', 'rho2'],
];
const groupOf = (name: string) => GROUPS.find((g) => g.includes(name)) ?? [name];

/** Ф-21 «Газовые законы: поршень и изопроцессы» (lab specification, ADR-0017). */
export default function GasLab(props: KitViewProps<GasState>) {
  const t = useTranslations('labs.kit.gas');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={gas}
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

/** Targets a process needs when the student picks it in free mode. */
function withTargets(s: GasState, process: GasProcess): GasState {
  const T2 = Math.min(1500, Math.round(s.T1 * 1.5));
  const p1 = gas.solve(s).values.p1!;
  const clean = { ...s, process, p2: undefined, V2: undefined, T2: undefined };
  switch (process) {
    case 'isothermal':
      return { ...clean, V2: s.V1 / 2 };
    case 'isobaric':
    case 'isochoric':
      return { ...clean, T2 };
    case 'combined':
      return { ...clean, p2: Math.round(p1 * 1.5), T2 };
    case 'valve':
      return { ...clean, dn: s.dn !== 0 ? s.dn : s.n / 2 };
  }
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
  state: GasState;
  setState: (s: GasState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  free: boolean;
  t: T;
  k: K;
}) {
  const run = useMemo(() => runGas(state), [state]);
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(PLAY, 'start', speed);
  useEffect(() => time.restart(PLAY), [run]); // eslint-disable-line react-hooks/exhaustive-deps
  const share = time.tau / PLAY;
  const now = gasAt(run, share);
  const set = (p: Partial<GasState>) => setState({ ...state, ...p });
  const u = (x: string) => k(`units.${x}` as 'units.m');

  const hide = (name: string) =>
    !!hidden && (name === hidden || conceal(name) || groupOf(hidden).includes(name));
  const hideAny = (...names: string[]) => names.some(hide);
  const hideP = hideAny('p1', 'p2');
  const hideV = hideAny('V1', 'V2');
  const hideT = hideAny('T1', 'T2');
  const hideN = hideAny('n');
  const hideCharts = hideP || hideV || hideT;
  const show = (key: string, scale: number, unit: string, digits = 3) =>
    hide(key)
      ? '?'
      : values[key] === undefined
        ? '—'
        : `${fmtNum(values[key]! * scale, digits)} ${unit}`;

  const gasKey = GASES.find(([, M]) => M === state.M)?.[0] ?? 'custom';
  const process = state.process;
  const heating = run.last.T > run.first.T + 1e-9;
  const cooling = run.last.T < run.first.T - 1e-9;

  // Graphs: the path, the isotherms of the end states.
  const path = run.path;
  const Vs = path.map((q) => q.V * 1000);
  const ps = path.map((q) => q.p / 1000);
  const Ts = path.map((q) => q.T);
  const vMax = Math.max(...Vs) * 1.2;
  const pMax = Math.max(...ps) * 1.2;
  const tMax = Math.max(...Ts) * 1.2;
  const isotherm = (q: GasPoint) =>
    Array.from({ length: 121 }, (_, i) => {
      const V = (vMax * (i + 1)) / 121;
      return { x: V, y: (q.n * R_GAS * q.T) / (V / 1000) / 1000 };
    }).filter((pt) => pt.y <= pMax);

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <Drawing
            state={state}
            run={run}
            now={now}
            heating={heating}
            cooling={cooling}
            hideV={hideV}
            running={time.running}
            t={t}
            u={u}
          />
          <LabSpeed
            speed={speed}
            onSpeed={setSpeed}
            running={time.running}
            onToggle={() => (time.running ? time.stop() : time.run())}
            labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Readout label={t('manometer')} testId="gas-manometer">
              {hideP ? '?' : `${fmtNum(now.p / 1000, 2)} ${u('kPa')}`}
            </Readout>
            <Readout label={t('thermometer')} testId="gas-thermometer">
              {hideT
                ? '?'
                : `${fmtNum(now.T, 1)} ${u('K')} · ${fmtNum(now.T - T_ZERO_C, 1)} ${u('C')}`}
            </Readout>
            <Readout label={t('volume')} testId="gas-volume">
              {hideV ? '?' : `${fmtNum(now.V * 1000, 3)} ${u('L')}`}
            </Readout>
            <Readout label={t('amount')} testId="gas-amount">
              {hideN ? '?' : `${fmtNum(now.n, 4)} ${u('mol')}`}
            </Readout>
          </div>
        </section>
      }
      panel={
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="gas-params">
            <h2 id="gas-params" className="text-sm font-semibold">
              {t('params')}
            </h2>
            <div className="flex flex-wrap items-end gap-3">
              <Select
                label={t('gas')}
                value={gasKey}
                options={[
                  ...GASES.map(([key, M]) => ({
                    value: key as string,
                    label: `${t(`gases.${key}`)} · ${M} ${u('gmol')}`,
                  })),
                  ...(gasKey === 'custom'
                    ? [
                        {
                          value: 'custom',
                          label: hide('M') ? 'M = ?' : `M = ${fmtNum(state.M, 2)}`,
                        },
                      ]
                    : []),
                ]}
                onChange={(key) => {
                  const g = GASES.find(([x]) => x === key);
                  if (g) set({ M: g[1] });
                }}
                testId="gas-kind"
              />
              <Select
                label={t('process')}
                value={process}
                options={GAS_PROCESSES.map((p) => ({ value: p, label: t(`processes.${p}`) }))}
                onChange={(p) => setState(withTargets(state, p))}
                testId="gas-process"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <NumField
                label={t('n')}
                unit={u('mol')}
                value={hideN ? undefined : state.n}
                min={1e-6}
                max={1e7}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ n: v })}
                testId="gas-n"
              />
              <NumField
                label={t('T1')}
                unit={u('K')}
                value={hide('T1') ? undefined : state.T1}
                min={1}
                max={2000}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ T1: v })}
                testId="gas-T1"
              />
              <NumField
                label={t('V1')}
                unit={u('L')}
                value={hide('V1') ? undefined : round(state.V1 * 1000)}
                min={0.001}
                max={5e6}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ V1: v / 1000 })}
                testId="gas-V1"
              />
            </div>
            <h3 className="text-xs font-semibold text-text-muted">{t('target')}</h3>
            <div className="flex flex-wrap gap-2" data-testid="gas-targets">
              {process === 'isothermal' ? (
                <NumField
                  label={t('V2')}
                  unit={u('L')}
                  value={state.V2 === undefined || hide('V2') ? undefined : round(state.V2 * 1000)}
                  min={0.001}
                  max={5e6}
                  onChange={(v) =>
                    set({ V2: v === undefined ? undefined : v / 1000, p2: undefined })
                  }
                  testId="gas-V2"
                />
              ) : null}
              {process === 'isobaric' || process === 'isochoric' || process === 'combined' ? (
                <NumField
                  label={t('T2')}
                  unit={u('K')}
                  value={state.T2 === undefined || hide('T2') ? undefined : state.T2}
                  min={1}
                  max={2000}
                  onChange={(v) => set({ T2: v })}
                  testId="gas-T2"
                />
              ) : null}
              {process === 'combined' ? (
                <NumField
                  label={t('p2')}
                  unit={u('kPa')}
                  value={state.p2 === undefined || hide('p2') ? undefined : round(state.p2 / 1000)}
                  min={0.001}
                  max={1e6}
                  onChange={(v) => set({ p2: v === undefined ? undefined : v * 1000 })}
                  testId="gas-p2"
                />
              ) : null}
              {process === 'valve' ? (
                <NumField
                  label={t('dn')}
                  unit={u('mol')}
                  value={hide('n2') ? undefined : state.dn}
                  min={-1e7}
                  max={1e7}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ dn: v })}
                  testId="gas-dn"
                />
              ) : null}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <NumField
                label={t('nB')}
                unit={u('mol')}
                value={state.nB}
                max={1e7}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ nB: v })}
                testId="gas-nB"
              />
              {state.nB > 0 ? (
                <Select
                  label={t('gasB')}
                  value={GASES.find(([, M]) => M === state.MB)?.[0] ?? 'O2'}
                  options={GASES.map(([key, M]) => ({
                    value: key as string,
                    label: `${t(`gases.${key}`)} · ${M}`,
                  }))}
                  onChange={(key) => {
                    const g = GASES.find(([x]) => x === key);
                    if (g) set({ MB: g[1] });
                  }}
                  testId="gas-kindB"
                />
              ) : null}
            </div>
            {free ? (
              <div className="flex flex-wrap items-end gap-2">
                <NumField
                  label={t('S')}
                  unit={u('cm2')}
                  value={round(state.S * 1e4)}
                  min={1}
                  max={1e4}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ S: v / 1e4 })}
                  testId="gas-S"
                />
                <NumField
                  label={t('Vstop')}
                  unit={u('L')}
                  value={round(state.Vstop * 1000)}
                  min={0.001}
                  max={5e6}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ Vstop: v / 1000 })}
                  testId="gas-Vstop"
                />
                <NumField
                  label={t('pBurst')}
                  unit={t('atm')}
                  value={round(state.pBurst / ATM)}
                  min={0.1}
                  max={9000}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ pBurst: v * ATM })}
                  testId="gas-pBurst"
                />
                <Select
                  label={t('limits')}
                  value={state.limits ? 'on' : 'off'}
                  options={[
                    { value: 'on', label: t('limitsOn') },
                    { value: 'off', label: t('limitsOff') },
                  ]}
                  onChange={(v) => set({ limits: v === 'on' })}
                  testId="gas-limits"
                />
              </div>
            ) : null}
            <p className="text-xs text-text-muted">{t(`hint.${process}`)}</p>
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t('results')}</h2>
              <div className="overflow-x-auto">
                <table className="w-full whitespace-nowrap text-sm" data-testid="gas-table">
                  <thead>
                    <tr className="text-left text-xs text-text-muted">
                      <th className="py-1 pr-3 font-normal" />
                      <th className="py-1 pr-3 font-normal">{'p'}</th>
                      <th className="py-1 pr-3 font-normal">V</th>
                      <th className="py-1 pr-3 font-normal">T</th>
                      <th className="py-1 pr-3 font-normal">ρ</th>
                      <th className="py-1 font-normal">{t('load')}</th>
                    </tr>
                  </thead>
                  <tbody className="font-num tabular-nums">
                    {(['1', '2'] as const).map((i) => (
                      <tr key={i} data-testid={`gas-state-${i}`}>
                        <td className="py-1 pr-3 text-text-muted">{t(`state${i}`)}</td>
                        <td className="py-1 pr-3" data-testid={`readout-p${i}`}>
                          {show(`p${i}`, 1e-3, u('kPa'))}
                        </td>
                        <td className="py-1 pr-3" data-testid={`readout-V${i}`}>
                          {show(`V${i}`, 1000, u('L'))}
                        </td>
                        <td className="py-1 pr-3" data-testid={`readout-T${i}`}>
                          {show(`T${i}`, 1, u('K'), 2)}
                        </td>
                        <td className="py-1 pr-3" data-testid={`readout-rho${i}`}>
                          {show(`rho${i}`, 1, u('kgm3'))}
                        </td>
                        <td className="py-1" data-testid={`readout-load${i}`}>
                          {show(`load${i}`, 1, u('kg'), 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Readout label={t('value.n')} testId="readout-n">
                  {show('n', 1, u('mol'), 4)}
                </Readout>
                <Readout label={t('value.m')} testId="readout-m">
                  {show('m', 1000, u('g'), 3)}
                </Readout>
                <Readout label={t('value.M')} testId="readout-M">
                  {show('M', 1, u('gmol'), 2)}
                </Readout>
                {values.kp !== undefined ? (
                  <Readout label={t('value.ratios')} testId="readout-ratios">
                    {['kp', 'kV', 'kT'].some(hide)
                      ? '?'
                      : `${fmtNum(values.kp, 3)} · ${fmtNum(values.kV!, 3)} · ${fmtNum(values.kT!, 3)}`}
                  </Readout>
                ) : null}
                {values.pA !== undefined ? (
                  <>
                    <Readout label={t('value.pA')} testId="readout-pA">
                      {show('pA', 1e-3, u('kPa'))}
                    </Readout>
                    <Readout label={t('value.pB')} testId="readout-pB">
                      {show('pB', 1e-3, u('kPa'))}
                    </Readout>
                  </>
                ) : null}
                {values.dm !== undefined ? (
                  <Readout label={t('value.dm')} testId="readout-dm">
                    {show('dm', 1000, u('g'), 3)}
                  </Readout>
                ) : null}
              </div>
            </section>
          </LabCard>
          {hideCharts ? null : (
            <LabCard>
              <section className="grid gap-6 lg:grid-cols-3" data-testid="gas-charts">
                <GameChart
                  title={t('chartPV')}
                  xLabel={`V, ${u('L')}`}
                  yLabel={`p, ${u('kPa')}`}
                  series={path.map((q) => ({ x: q.V * 1000, y: q.p / 1000 }))}
                  label={t('path')}
                  more={[
                    { points: isotherm(run.first), tone: 'muted', label: t('isotherm1') },
                    ...(Math.abs(run.last.T - run.first.T) > 1e-6
                      ? [
                          {
                            points: isotherm(run.last),
                            tone: 'info' as const,
                            label: t('isotherm2'),
                          },
                        ]
                      : []),
                  ]}
                  xMax={vMax}
                  yMax={pMax}
                  marker={{ x: now.V * 1000, y: now.p / 1000 }}
                  description={t('chartPVText')}
                />
                <GameChart
                  title={t('chartPT')}
                  xLabel={`T, ${u('K')}`}
                  yLabel={`p, ${u('kPa')}`}
                  series={path.map((q) => ({ x: q.T, y: q.p / 1000 }))}
                  xMax={tMax}
                  yMax={pMax}
                  marker={{ x: now.T, y: now.p / 1000 }}
                  description={t('chartPTText')}
                />
                <GameChart
                  title={t('chartVT')}
                  xLabel={`T, ${u('K')}`}
                  yLabel={`V, ${u('L')}`}
                  series={path.map((q) => ({ x: q.T, y: q.V * 1000 }))}
                  xMax={tMax}
                  yMax={vMax}
                  marker={{ x: now.T, y: now.V * 1000 }}
                  description={t('chartVTText')}
                />
              </section>
            </LabCard>
          )}
        </LabCards>
      }
    />
  );
}

const round = (x: number) => Math.round(x * 1e6) / 1e6;

// ---------- drawing

/** Molecules flying in the gas: speed ∝ √T (a picture, the numbers come from the formulas). */
function useFlight(on: boolean) {
  const [clock, setClock] = useState(0);
  useEffect(() => {
    if (!on || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    let last = performance.now();
    const step = (time: number) => {
      setClock((c) => c + (time - last) / 1000);
      last = time;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [on]);
  return clock;
}

/** A fixed pseudo-random sequence (the picture must not jump between renders). */
const seeded = (i: number) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};
/** Bounce between 0 and 1. */
const bounce = (x: number) => {
  const f = ((x % 2) + 2) % 2;
  return f > 1 ? 2 - f : f;
};

function Drawing({
  state,
  run,
  now,
  heating,
  cooling,
  hideV,
  running,
  t,
  u,
}: {
  state: GasState;
  run: GasRun;
  now: GasPoint;
  heating: boolean;
  cooling: boolean;
  hideV: boolean;
  running: boolean;
  t: T;
  u: (x: string) => string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = 410;
  const clock = useFlight(true);
  const cx = Math.min(W / 2, 200);
  const w = 140;
  const bottom = 350;
  const Hc = 230;
  // The cylinder is drawn up to the stop; in tasks (no stop) — a bit above the largest volume.
  const Vtop = state.limits ? state.Vstop : Math.max(...run.path.map((q) => q.V)) * 1.25;
  const h = (V: number) => (Math.min(V, Vtop) / Vtop) * Hc;
  const pistonY = bottom - h(now.V);
  const load = loadAt(state, run, now);
  const blocks = load > 0 ? Math.min(5, Math.max(1, Math.round(Math.log2(1 + load)))) : 0;
  const process = state.process;
  const nMol = 36;
  const shareB = state.nB / (state.n + state.nB);
  const speed = 0.35 * Math.sqrt(now.T / 300);
  const ticks = niceTicks(Vtop * 1000);
  const burst = run.burst && !running;

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={t('sceneLabel')}
        data-testid="gas-scene"
        data-v={round(now.V)}
        data-state={run.burst ? 'burst' : run.stopped ? 'stop' : 'ok'}
      >
        {/* Gas */}
        <rect
          x={cx - w / 2}
          y={pistonY}
          width={w}
          height={bottom - pistonY}
          className={burst ? 'fill-danger/20' : 'fill-info/10'}
          data-testid="gas-fill"
        />
        {Array.from({ length: nMol }, (_, i) => {
          const fx = bounce(seeded(i) + clock * speed * (0.6 + seeded(i + 99)) * (i % 2 ? 1 : -1));
          const fy = bounce(
            seeded(i + 7) + clock * speed * (0.6 + seeded(i + 51)) * (i % 3 ? 1 : -1),
          );
          const B = i < Math.round(nMol * shareB);
          return (
            <circle
              key={i}
              cx={cx - w / 2 + 5 + fx * (w - 10)}
              cy={pistonY + 6 + fy * Math.max(0, bottom - pistonY - 12)}
              r={2.6}
              className={B ? 'fill-success' : 'fill-accent'}
            />
          );
        })}
        {/* Walls and the stop */}
        <path
          d={`M ${cx - w / 2} ${bottom - Hc - 20} V ${bottom} H ${cx + w / 2} V ${bottom - Hc - 20}`}
          fill="none"
          className={burst ? 'stroke-danger' : 'stroke-text'}
          strokeWidth={4}
          strokeDasharray={burst ? '10 6' : undefined}
        />
        {state.limits ? (
          <g data-testid="gas-stop">
            <rect
              x={cx - w / 2 - 2}
              y={bottom - Hc - 8}
              width={10}
              height={6}
              className="fill-text"
            />
            <rect
              x={cx + w / 2 - 8}
              y={bottom - Hc - 8}
              width={10}
              height={6}
              className="fill-text"
            />
            <text
              x={cx - w / 2 - 8}
              y={bottom - Hc - 2}
              textAnchor="end"
              className="fill-text-muted text-xs"
            >
              {t('stop')}
            </text>
          </g>
        ) : null}
        {/* Piston with weights; the lock for an isochore */}
        <rect
          x={cx - w / 2 + 2}
          y={pistonY - 12}
          width={w - 4}
          height={12}
          className="fill-text-muted"
          data-testid="gas-piston"
        />
        <line
          x1={cx}
          y1={pistonY - 12}
          x2={cx}
          y2={pistonY - 22}
          className="stroke-text-muted"
          strokeWidth={4}
        />
        {Array.from({ length: blocks }, (_, i) => (
          <rect
            key={i}
            x={cx - 22}
            y={pistonY - 22 - (i + 1) * 12}
            width={44}
            height={11}
            rx={2}
            className="fill-text"
          />
        ))}
        {load > 0.005 ? (
          <text
            x={cx - 30}
            y={pistonY - 22 - blocks * 6}
            textAnchor="end"
            className="fill-text-muted text-xs"
            data-testid="gas-load"
          >
            {`${fmtNum(load, 2)} ${u('kg')}`}
          </text>
        ) : null}
        {process === 'isochoric' ? (
          <g data-testid="gas-lock">
            <rect
              x={cx - w / 2 - 14}
              y={pistonY - 10}
              width={16}
              height={8}
              className="fill-warning"
            />
            <rect
              x={cx + w / 2 - 2}
              y={pistonY - 10}
              width={16}
              height={8}
              className="fill-warning"
            />
          </g>
        ) : null}
        {/* Heater, cooler, thermostat */}
        <g>
          {heating || cooling ? (
            <path
              d={Array.from(
                { length: 9 },
                (_, i) => `${i ? 'L' : 'M'} ${cx - 56 + i * 14} ${bottom + 14 + (i % 2 ? 8 : 0)}`,
              ).join(' ')}
              fill="none"
              className={heating ? 'stroke-danger' : 'stroke-info'}
              strokeWidth={3}
              opacity={running ? 1 : 0.5}
            />
          ) : null}
          <text x={cx} y={bottom + 44} textAnchor="middle" className="fill-text-muted text-xs">
            {heating
              ? t('heater')
              : cooling
                ? t('cooler')
                : process === 'isothermal'
                  ? t('thermostat')
                  : ''}
          </text>
        </g>
        {process === 'valve' ? (
          <g data-testid="gas-valve">
            <line
              x1={cx - w / 2 - 40}
              y1={bottom - 20}
              x2={cx - w / 2}
              y2={bottom - 20}
              className="stroke-text-muted"
              strokeWidth={6}
            />
            <text x={cx - w / 2 - 44} y={bottom - 30} className="fill-text-muted text-xs">
              {state.dn >= 0 ? t('valveIn') : t('valveOut')}
            </text>
          </g>
        ) : null}
        {/* Volume scale, L */}
        {hideV ? null : (
          <g data-testid="gas-scale">
            {ticks.map((v) => {
              const y = bottom - h(v / 1000);
              return (
                <g key={v}>
                  <line
                    x1={cx + w / 2 + 4}
                    y1={y}
                    x2={cx + w / 2 + 12}
                    y2={y}
                    className="stroke-text-muted"
                  />
                  <text x={cx + w / 2 + 16} y={y + 4} className="fill-text-muted text-[10px]">
                    {fmtNum(v, 3)}
                  </text>
                </g>
              );
            })}
            <text x={cx + w / 2 + 16} y={bottom + 16} className="fill-text-muted text-xs">
              {`V, ${u('L')}`}
            </text>
          </g>
        )}
        {burst ? (
          <text x={12} y={H - 10} className="fill-danger text-xs" data-testid="gas-burst">
            {t('burst')}
          </text>
        ) : null}
      </svg>
    </div>
  );
}

function niceTicks(max: number): number[] {
  const raw = max / 5;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
  const out: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) out.push(Math.round(v * 1e9) / 1e9);
  return out;
}
