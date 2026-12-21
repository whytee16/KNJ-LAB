'use client';

import { bestRange, G_CHOICES, INSTRUMENTS, readInstrument } from '@knj/lab-kit';
import {
  OSC_CONNECTS,
  OSC_K_MAX,
  OSC_K_MIN,
  OSC_M_MAX,
  OSC_M_MIN,
  OSC_ORIENTS,
  oscAt,
  oscCount,
  oscillator,
  oscStiffness,
  runOscillator,
  type OscRun,
  type OscState,
} from '@knj/physics';
import {
  fmtNum,
  GameChart,
  InstrumentDial,
  LabCard,
  LabCards,
  LabSpeed,
  useMeasuredWidth,
} from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { useModelTime } from '../use-model-time';
import { Readout, Select } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.oscillator'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

/** Asked values that the motion itself shows (stopwatch, graphs, live readouts). */
const MOTION = ['T', 'nu', 'omega', 'N', 'A', 'vmax', 'amax', 'x', 'v', 'E', 'dA'];
/** Groups of values that give each other away in one step. */
const GROUPS = [
  ['T', 'nu', 'omega', 'N'],
  ['k', 'keff'],
  ['A', 'E', 'vmax', 'amax'],
];

/** Ф-18 «Пружинный маятник» (lab specification, ADR-0017). */
export default function OscillatorLab(props: KitViewProps<OscState>) {
  const t = useTranslations('labs.kit.oscillator');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={oscillator}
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
  state: OscState;
  setState: (s: OscState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  free: boolean;
  t: T;
  k: K;
}) {
  const run = useMemo(() => runOscillator(state), [state]);
  const duration = run.stopAt !== null ? Math.min(run.duration, run.stopAt + 1) : run.duration;
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(duration, 'start', speed);
  useEffect(() => time.restart(duration), [duration]); // eslint-disable-line react-hooks/exhaustive-deps
  const tau = time.tau;
  const now = oscAt(run, tau);
  const set = (p: Partial<OscState>) => setState({ ...state, ...p });
  const u = (x: string) => k(`units.${x}` as 'units.m');

  // In task mode the asked value is not shown anywhere: neither its readout, nor one that gives it
  // away in a step, nor the instrument that reads it off (the stopwatch for the period).
  const hide = (name: string) =>
    !!hidden &&
    (name === hidden ||
      conceal(name) ||
      GROUPS.some((g) => g.includes(hidden) && g.includes(name)));
  const hideMotion = !!hidden && MOTION.includes(hidden);
  const hideForce = !!hidden && ['Fmax', 'k', 'keff', 'dl0'].includes(hidden);
  const hideK = hidden === 'k' || hidden === 'keff';
  const hideM = hidden === 'm';
  const hideSwing = !!hidden && GROUPS[2]!.includes(hidden);
  const readout = (key: string, unit: string, digits = 3) =>
    hide(key) ? '?' : values[key] === undefined ? '—' : `${fmtNum(values[key]!, digits)} ${unit}`;

  const vertical = state.orient === 'vertical';
  const two = state.connect !== 'single';
  const force = run.keff * (run.d0 + now.x);
  const [range, setRange] = useState<number | null>(null);
  const DYN = INSTRUMENTS.dynamometer;
  const rng = range ?? bestRange(DYN, run.keff * (run.d0 + Math.abs(values.A ?? 0)));
  const dial = readInstrument(DYN, hideForce ? 0 : Math.abs(force), rng);

  // The graphs show about four periods (or the motion up to the stop): ten would be too dense.
  const span = Math.min(
    duration,
    (4.25 * 2 * Math.PI) / run.omega,
    run.stopAt !== null ? run.stopAt + 0.2 : Infinity,
  );
  const N = 300;
  const pts = Array.from({ length: N + 1 }, (_, i) => oscAt(run, (span * i) / N));
  const mark = tau <= span + 1e-9;
  const peak = (f: (p: (typeof pts)[number]) => number) =>
    Math.max(1e-9, ...pts.map((p) => Math.abs(f(p))));
  const xMax = peak((p) => p.x * 100);
  const vMax = peak((p) => p.v);
  const aMax = peak((p) => p.a);
  const E0 = (run.keff * state.x0 ** 2) / 2 + (state.m * state.v0 ** 2) / 2;
  const energy = pts.map((p) => ({
    t: p.t,
    ek: (state.m * p.v * p.v) / 2,
    ep: (run.keff * p.x * p.x) / 2,
  }));
  const eMax = Math.max(1e-9, E0);

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <Drawing
            state={state}
            run={run}
            pts={pts}
            tau={tau}
            label={t('sceneLabel')}
            hideK={hideK}
            hideM={hideM}
            free={free && !time.running}
            onDrag={(x0) => set({ x0, v0: 0 })}
            ruined={run.end === 'ruined' && run.stopAt !== null && tau >= run.stopAt}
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
            <Readout label={t('stopwatch')} testId="osc-time">
              {hideMotion ? '?' : `${fmtNum(tau, 2)} ${u('s')}`}
            </Readout>
            <Readout label={t('counter')} testId="osc-count">
              {hideMotion ? '?' : oscCount(run, tau)}
            </Readout>
            <Readout label={t('position')} testId="osc-x">
              {hideMotion ? '?' : `${fmtNum(now.x * 100, 2)} ${u('cm')}`}
            </Readout>
            <Readout label={t('velocity')} testId="osc-v">
              {hideMotion ? '?' : `${fmtNum(now.v, 3)} ${u('mps')}`}
            </Readout>
          </div>
          <InstrumentDial
            name={t('dynamometer')}
            symbol="F"
            unit={u('N')}
            max={DYN.ranges[rng]!.max}
            reading={dial}
            ranges={DYN.ranges.map((r) => r.max)}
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
          <section className="flex flex-col gap-3" aria-labelledby="osc-params">
            <h2 id="osc-params" className="text-sm font-semibold">
              {t('params')}
            </h2>
            <div className="flex flex-wrap items-end gap-3">
              <Select
                label={t('orient')}
                value={state.orient}
                options={OSC_ORIENTS.map((o) => ({ value: o, label: t(`orients.${o}`) }))}
                onChange={(orient) => set({ orient })}
                testId="osc-orient"
              />
              <Select
                label={t('connect')}
                value={state.connect}
                options={OSC_CONNECTS.map((c) => ({ value: c, label: t(`connects.${c}`) }))}
                onChange={(connect) => set({ connect })}
                testId="osc-connect"
              />
              {vertical || state.mu > 0 ? (
                <Select
                  label="g"
                  value={String(state.g)}
                  options={[
                    ...G_CHOICES.map((g) => ({ value: String(g), label: `${g} ${u('mps2')}` })),
                    ...((G_CHOICES as readonly number[]).includes(state.g)
                      ? []
                      : [{ value: String(state.g), label: `${state.g} ${u('mps2')}` }]),
                  ]}
                  onChange={(g) => set({ g: Number(g) })}
                  testId="osc-g"
                />
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <NumField
                label={t('m')}
                unit={u('kg')}
                value={hideM ? undefined : state.m}
                min={OSC_M_MIN}
                max={OSC_M_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ m: v })}
                testId="osc-m"
              />
              <NumField
                label={two ? t('k1') : t('k')}
                unit={u('Nm')}
                value={hideK ? undefined : state.k}
                min={OSC_K_MIN}
                max={OSC_K_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ k: v })}
                testId="osc-k"
              />
              {two ? (
                <NumField
                  label={t('k2')}
                  unit={u('Nm')}
                  value={hideK ? undefined : state.k2}
                  min={OSC_K_MIN}
                  max={OSC_K_MAX}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ k2: v })}
                  testId="osc-k2"
                />
              ) : null}
              <NumField
                label={t('x0')}
                unit={u('cm')}
                value={hideSwing ? undefined : round(state.x0 * 100)}
                min={-500}
                max={500}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ x0: v / 100 })}
                testId="osc-x0"
              />
              <NumField
                label={t('v0')}
                unit={u('mps')}
                value={hideSwing ? undefined : state.v0}
                min={-100}
                max={100}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ v0: v })}
                testId="osc-v0"
              />
              {vertical ? null : (
                <NumField
                  label={t('mu')}
                  value={state.mu}
                  max={1}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ mu: v })}
                  testId="osc-mu"
                />
              )}
            </div>
            {free ? (
              <div className="flex flex-wrap items-end gap-2">
                <NumField
                  label={t('L0')}
                  unit={u('cm')}
                  value={round(state.L0 * 100)}
                  min={2}
                  max={500}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ L0: v / 100 })}
                  testId="osc-L0"
                />
                <NumField
                  label={t('dlMax')}
                  unit={u('cm')}
                  value={round(state.dlMax * 100)}
                  min={0.1}
                  max={1000}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ dlMax: v / 100 })}
                  testId="osc-dlmax"
                />
                <Select
                  label={t('limits')}
                  value={state.limits ? 'on' : 'off'}
                  options={[
                    { value: 'on', label: t('limitsOn') },
                    { value: 'off', label: t('limitsOff') },
                  ]}
                  onChange={(v) => set({ limits: v === 'on' })}
                  testId="osc-limits"
                />
              </div>
            ) : null}
            <p className="text-xs text-text-muted">
              {t(vertical ? 'hintVertical' : state.mu > 0 ? 'hintFriction' : 'hintHorizontal')}
              {free ? ` ${t('hintDrag')}` : ''}
            </p>
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t('results')}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="osc-values">
                <Readout label={t('value.T')} testId="readout-T">
                  {readout('T', u('s'))}
                </Readout>
                <Readout label={t('value.nu')} testId="readout-nu">
                  {readout('nu', u('Hz'))}
                </Readout>
                <Readout label={t('value.omega')} testId="readout-omega">
                  {readout('omega', u('radps'))}
                </Readout>
                {two ? (
                  <Readout label={t('value.keff')} testId="readout-keff">
                    {readout('keff', u('Nm'))}
                  </Readout>
                ) : null}
                <Readout label={t('value.A')} testId="readout-A">
                  {readout('A', u('m'))}
                </Readout>
                <Readout label={t('value.vmax')} testId="readout-vmax">
                  {readout('vmax', u('mps'))}
                </Readout>
                <Readout label={t('value.amax')} testId="readout-amax">
                  {readout('amax', u('mps2'))}
                </Readout>
                <Readout label={t('value.E')} testId="readout-E">
                  {readout('E', u('J'))}
                </Readout>
                <Readout label={t('value.Fmax')} testId="readout-Fmax">
                  {readout('Fmax', u('N'))}
                </Readout>
                {vertical ? (
                  <Readout label={t('value.dl0')} testId="readout-dl0">
                    {readout('dl0', u('m'))}
                  </Readout>
                ) : null}
                {values.dA !== undefined ? (
                  <Readout label={t('value.dA')} testId="readout-dA">
                    {readout('dA', u('m'))}
                  </Readout>
                ) : null}
                {values.tStop !== undefined ? (
                  <Readout label={t('value.tStop')} testId="readout-tStop">
                    {readout('tStop', u('s'), 2)}
                  </Readout>
                ) : null}
                {values.x !== undefined ? (
                  <Readout label={t('value.x', { t: fmtNum(state.t1!, 3) })} testId="readout-xt">
                    {readout('x', u('m'))}
                  </Readout>
                ) : null}
                {values.v !== undefined ? (
                  <Readout label={t('value.v', { t: fmtNum(state.t1!, 3) })} testId="readout-vt">
                    {readout('v', u('mps'))}
                  </Readout>
                ) : null}
                {values.N !== undefined ? (
                  <Readout
                    label={t('value.N', { t: fmtNum(state.duration!, 3) })}
                    testId="readout-N"
                  >
                    {readout('N', '', 2)}
                  </Readout>
                ) : null}
              </div>
            </section>
          </LabCard>
          {hideMotion ? null : (
            <LabCard>
              <section className="grid gap-6 lg:grid-cols-2" data-testid="osc-charts">
                <GameChart
                  title={t('chartX')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`x, ${u('cm')}`}
                  series={pts.map((p) => ({ x: p.t, y: p.x * 100 }))}
                  xMax={span}
                  yMax={xMax}
                  yMin={-xMax}
                  marker={mark ? { x: tau, y: now.x * 100 } : undefined}
                  description={t('chartXText')}
                />
                <GameChart
                  title={t('chartV')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`v, ${u('mps')}`}
                  series={pts.map((p) => ({ x: p.t, y: p.v }))}
                  xMax={span}
                  yMax={vMax}
                  yMin={-vMax}
                  marker={mark ? { x: tau, y: now.v } : undefined}
                  description={t('chartVText')}
                />
                <GameChart
                  title={t('chartA')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`a, ${u('mps2')}`}
                  series={pts.map((p) => ({ x: p.t, y: p.a }))}
                  xMax={span}
                  yMax={aMax}
                  yMin={-aMax}
                  marker={mark ? { x: tau, y: now.a } : undefined}
                  description={t('chartAText')}
                />
                <GameChart
                  title={t('chartEnergy')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`E, ${u('J')}`}
                  series={energy.map((e) => ({ x: e.t, y: e.ek }))}
                  label={t('ek')}
                  more={[
                    {
                      points: energy.map((e) => ({ x: e.t, y: e.ep })),
                      tone: 'info',
                      label: t('ep'),
                    },
                    ...(state.mu > 0 && !vertical
                      ? [
                          {
                            points: energy.map((e) => ({
                              x: e.t,
                              y: Math.max(0, E0 - e.ek - e.ep),
                            })),
                            tone: 'muted' as const,
                            label: t('heat'),
                          },
                        ]
                      : []),
                  ]}
                  xMax={span}
                  yMax={eMax}
                  description={t(vertical ? 'chartEnergyTextVertical' : 'chartEnergyText')}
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

/** Zigzag of a spring from (x1, y1) to (x2, y2). */
function springPath(x1: number, y1: number, x2: number, y2: number, coils: number, w: number) {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const lead = Math.min(8, len * 0.1);
  const pts: string[] = [`M ${x1} ${y1}`, `L ${x1 + ux * lead} ${y1 + uy * lead}`];
  const body = len - 2 * lead;
  for (let i = 0; i < coils * 2; i++) {
    const s = lead + (body * (i + 0.5)) / (coils * 2);
    const side = i % 2 === 0 ? w : -w;
    pts.push(`L ${x1 + ux * s - uy * side} ${y1 + uy * s + ux * side}`);
  }
  pts.push(`L ${x2 - ux * lead} ${y2 - uy * lead}`, `L ${x2} ${y2}`);
  return pts.join(' ');
}

function niceStep(span: number) {
  const raw = span / 6;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
}

function Drawing({
  state,
  run,
  pts,
  tau,
  label,
  hideK,
  hideM,
  free,
  onDrag,
  ruined,
  t,
  u,
}: {
  state: OscState;
  run: OscRun;
  pts: { x: number }[];
  tau: number;
  label: string;
  hideK: boolean;
  hideM: boolean;
  free: boolean;
  onDrag: (x0: number) => void;
  ruined: boolean;
  t: T;
  u: (x: string) => string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const vertical = state.orient === 'vertical';
  const H = vertical ? 400 : 185;
  /** Table top (horizontal pendulum). */
  const TY = 110;
  const keff = oscStiffness(state);
  const series = state.connect === 'series';
  const parallel = state.connect === 'parallel';
  const Ltot = series ? 2 * state.L0 : state.L0;
  const shares = series ? [keff / state.k, keff / state.k2] : [1];
  const x = drag ?? oscAt(run, tau).x;
  const xs = [...pts.map((p) => p.x), state.x0, x];
  const extMax = Math.max(...xs) + run.d0;
  const extMin = Math.min(...xs) + run.d0;
  const side = Math.max(30, Math.min(64, 22 + Math.cbrt(state.m) * 16));
  const origin = vertical ? 30 : 40;
  const avail = (vertical ? H - 60 : W - 70) - origin - side;
  const scale = avail / Math.max(Ltot + Math.max(extMax, 0), 1e-6);
  // Distance from the fixed end to the load along the spring axis, px.
  const at = (ext: number) => origin + scale * Math.max(Ltot + ext, 0.02 * Ltot);
  const pos = at(run.d0 + x);
  const eqPos = at(run.d0);
  const freePos = at(0);
  const axis = vertical ? Math.max(W / 2 - 40, 170) : TY - side / 2;
  const P = (along: number, across: number): [number, number] =>
    vertical ? [axis + across, along] : [along, axis + across];
  const coils = 12;
  const tone = ruined ? 'stroke-danger' : 'stroke-text';
  const extNow = run.d0 + x;
  const springs: { from: number; to: number; off: number }[] = series
    ? [
        { from: origin, to: at(-state.L0 + shares[0]! * extNow), off: 0 },
        { from: at(-state.L0 + shares[0]! * extNow), to: pos, off: 0 },
      ]
    : parallel
      ? [
          { from: origin, to: pos, off: -side / 4 },
          { from: origin, to: pos, off: side / 4 },
        ]
      : [{ from: origin, to: pos, off: 0 }];
  // The ruler: centimetres from the equilibrium.
  const spanM = Math.max(extMax - extMin, 0.01);
  const step = niceStep(spanM * 100) / 100;
  const ticks: number[] = [];
  for (let v = Math.ceil((extMin - run.d0) / step) * step; v <= extMax - run.d0 + 1e-9; v += step)
    ticks.push(Math.round(v * 1e9) / 1e9);
  const rulerAt = vertical ? axis + side / 2 + 46 : TY + 26;

  const toModel = (e: RPointerEvent) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    const px = vertical
      ? ((e.clientY - r.top) / r.height) * H
      : ((e.clientX - r.left) / r.width) * W;
    return (px - origin) / scale - Ltot - run.d0;
  };

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-none"
        role="img"
        aria-label={label}
        data-testid="osc-scene"
        data-x={round(x)}
        data-orient={state.orient}
        data-state={ruined ? 'ruined' : run.end}
      >
        {/* Fixed end: a wall or the bar of the stand */}
        {vertical ? (
          <g>
            <line
              x1={axis - 110}
              y1={origin - 6}
              x2={axis + 60}
              y2={origin - 6}
              className="stroke-text-muted"
              strokeWidth={8}
            />
            <line
              x1={axis - 110}
              y1={origin - 6}
              x2={axis - 110}
              y2={H - 10}
              className="stroke-text-muted"
              strokeWidth={5}
            />
            <line
              x1={axis - 150}
              y1={H - 10}
              x2={axis - 70}
              y2={H - 10}
              className="stroke-text-muted"
              strokeWidth={6}
            />
          </g>
        ) : (
          <g>
            <rect x={origin - 16} y={TY - 90} width={12} height={92} className="fill-text-muted" />
            <line
              x1={origin - 16}
              y1={TY}
              x2={W - 8}
              y2={TY}
              className="stroke-text-muted"
              strokeWidth={3}
            />
            {state.mu > 0
              ? Array.from({ length: Math.floor((W - origin) / 14) }, (_, i) => (
                  <line
                    key={i}
                    x1={origin + i * 14}
                    y1={TY + 2}
                    x2={origin + i * 14 - 8}
                    y2={TY + 10}
                    className="stroke-text-muted"
                    strokeWidth={1}
                  />
                ))
              : null}
          </g>
        )}
        {/* Free length and equilibrium marks */}
        {vertical && run.d0 > 0 ? (
          <g data-testid="osc-free-mark">
            <line
              x1={axis - side}
              x2={axis + side}
              y1={freePos}
              y2={freePos}
              className="stroke-text-muted"
              strokeDasharray="3 4"
            />
            <text
              x={axis - side / 2 - 8}
              y={freePos + 4}
              textAnchor="end"
              className="fill-text-muted text-xs"
            >
              {t('freeEnd')}
            </text>
          </g>
        ) : null}
        <line
          {...(vertical
            ? { x1: axis - side, x2: axis + side + 30, y1: eqPos, y2: eqPos }
            : { x1: eqPos, x2: eqPos, y1: TY - 90, y2: TY + 32 })}
          className="stroke-accent"
          strokeDasharray="5 4"
          data-testid="osc-eq-mark"
        />
        {springs.map((s, i) => {
          const [ax, ay] = P(s.from, s.off);
          const [bx, by] = P(s.to, s.off);
          return (
            <path
              key={i}
              d={springPath(ax, ay, bx, by, coils, parallel ? 5 : 8)}
              fill="none"
              className={i === 1 && series ? (ruined ? 'stroke-danger' : 'stroke-info') : tone}
              strokeWidth={1.6}
              strokeLinejoin="round"
              data-testid={`osc-spring-${i + 1}`}
            />
          );
        })}
        {series ? (
          <circle
            {...(() => {
              const [cx, cy] = P(springs[0]!.to, 0);
              return { cx, cy };
            })()}
            r={3.5}
            className="fill-text"
          />
        ) : null}
        {parallel ? (
          <line
            {...(() => {
              const [x1, y1] = P(pos, -side / 3);
              const [x2, y2] = P(pos, side / 3);
              return { x1, y1, x2, y2 };
            })()}
            className="stroke-text"
            strokeWidth={3}
          />
        ) : null}
        {/* The load */}
        <g
          data-testid="osc-load"
          className={free ? 'cursor-grab' : undefined}
          onPointerDown={
            free
              ? (e) => {
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  setDrag(toModel(e));
                }
              : undefined
          }
          onPointerMove={
            drag !== null
              ? (e) => {
                  const v = toModel(e);
                  if (v !== null) setDrag(v);
                }
              : undefined
          }
          onPointerUp={
            drag !== null
              ? () => {
                  onDrag(Math.max(-5, Math.min(5, Math.round(drag * 1000) / 1000)));
                  setDrag(null);
                }
              : undefined
          }
        >
          <rect
            {...(vertical ? { x: axis - side / 2, y: pos } : { x: pos, y: TY - side })}
            width={side}
            height={side}
            rx={4}
            className="fill-accent"
          />
          <text
            {...(vertical
              ? { x: axis, y: pos + side / 2 + 4 }
              : { x: pos + side / 2, y: TY - side / 2 + 4 })}
            textAnchor="middle"
            className="fill-bg text-xs font-semibold"
          >
            {hideM ? 'm' : `${fmtNum(state.m, 3)}`}
          </text>
        </g>
        <text
          {...(vertical
            ? { x: axis + 14, y: origin + 24, textAnchor: 'start' as const }
            : { x: (origin + pos) / 2, y: TY - side - 14, textAnchor: 'middle' as const })}
          className="fill-text-muted text-xs"
        >
          {hideK
            ? 'k = ?'
            : series || parallel
              ? `k₁ = ${fmtNum(state.k, 4)}, k₂ = ${fmtNum(state.k2, 4)} ${u('Nm')}`
              : `k = ${fmtNum(state.k, 4)} ${u('Nm')}`}
        </text>
        {/* Ruler, cm from the equilibrium */}
        <g data-testid="osc-ruler">
          {ticks.map((v) => {
            const p = at(run.d0 + v);
            const [x1, y1] = vertical ? [rulerAt, p] : [p, rulerAt];
            const [x2, y2] = vertical ? [rulerAt + 8, p] : [p, rulerAt + 8];
            return (
              <g key={v}>
                <line x1={x1} y1={y1} x2={x2} y2={y2} className="stroke-text-muted" />
                <text
                  x={vertical ? rulerAt + 12 : p}
                  y={vertical ? p + 4 : rulerAt + 20}
                  textAnchor={vertical ? 'start' : 'middle'}
                  className="fill-text-muted text-[10px]"
                >
                  {fmtNum(v * 100, 3)}
                </text>
              </g>
            );
          })}
          <text
            x={vertical ? rulerAt : W - 10}
            y={vertical ? H - 16 : rulerAt + 36}
            textAnchor={vertical ? 'start' : 'end'}
            className="fill-text-muted text-xs"
          >
            {t('rulerCaption')}
          </text>
        </g>
        {ruined ? (
          <text x={12} y={H - 12} className="fill-danger text-xs" data-testid="osc-ruined">
            {t('ruined')}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
