'use client';

import {
  SLOPE_DYN,
  SLOPE_F_MAX,
  SLOPE_L_MAX,
  SLOPE_M_MAX,
  SLOPE_T_MAX,
  SLOPE_V_MAX,
  slope,
  slopeAt,
  slopeMotion,
  slopePhi,
  slopeRun,
  type SlopeState,
} from '@knj/physics';
import { Button } from '@knj/ui';
import { fmtNum, GameChart, LabSpeed, useMeasuredWidth, LabCard, LabCards } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { useModelTime } from '../use-model-time';
import { Arrow, Dynamometer, Markers } from './force-svg';
import { Readout, Select } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.slope'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

const G_OPTIONS = [9.8, 10];

/** Ф-07 «Наклонная плоскость» (lab specification, ADR-0017). */
export default function SlopeLab(props: KitViewProps<SlopeState>) {
  const t = useTranslations('labs.kit.slope');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={slope}
      {...props}
      render={({ state, setState, solution, hidden, conceal }) => (
        <Studio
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

function Studio({
  state,
  setState,
  values,
  blocked,
  hidden,
  conceal,
  t,
  k,
}: {
  state: SlopeState;
  setState: (s: SlopeState) => void;
  values: Record<string, number>;
  blocked: boolean;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
  k: K;
}) {
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const set = (p: Partial<SlopeState>) => setState({ ...state, ...p });
  const task = hidden !== null;
  const show = (name: string, unit: string, digits = 3) =>
    conceal(name)
      ? '?'
      : values[name] === undefined
        ? '—'
        : `${fmtNum(values[name]!, digits)} ${unit}`;
  const [proj, setProj] = useState(false);

  const run = useMemo(() => slopeRun(state), [state]);
  const motion = useMemo(() => slopeMotion(state, run), [state, run]);
  const tMax = Math.min(
    SLOPE_T_MAX,
    Math.max(0.5, motion.tEnd ?? (run.tStop !== null ? run.tStop + 2 : 4), state.T ?? 0),
  );
  const play = Math.min(8, Math.max(2, tMax));
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(play, 'end', speed);
  const key = JSON.stringify(state);
  useEffect(() => time.restart(play), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const tau = blocked ? 0 : (time.tau * tMax) / play;
  const now = slopeAt(motion, motion.tEnd !== null ? Math.min(tau, motion.tEnd) : tau);

  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = 280;
  const a = (state.alpha * Math.PI) / 180;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const padL = 80;
  const padR = 40;
  const padT = 40;
  const padB = 40;
  const sc = Math.min(
    (W - padL - padR) / Math.max(1e-6, state.L * ca),
    (H - padT - padB) / Math.max(1e-6, state.L * sa),
  );
  const ox = padL + Math.max(0, (W - padL - padR - state.L * ca * sc) / 2);
  const oy = H - padB;
  const P = (along: number, off = 0) => ({
    x: ox + along * ca * sc - off * sa,
    y: oy - along * sa * sc - off * ca,
  });
  const bw = 44;
  const bh = 28;
  const xNow = Math.min(state.L, Math.max(0, now.x));
  // The block stays on the slope: its centre runs from half a block above the foot to below the top.
  const half = Math.min(state.L / 2, bw / 2 / Math.max(1e-6, sc));
  const xDraw = Math.min(state.L - half, Math.max(half, xNow));
  const c = P(xDraw, bh / 2);
  const contact = P(xDraw, 3);
  const foot = P(0);
  const top = P(state.L);
  const deg = state.alpha;

  const forces = {
    Fg: state.m * state.g,
    N: run.N,
    fr: run.friction,
    F: state.F,
  };
  const fMax = Math.max(1e-9, ...Object.values(forces));
  const kLen = W < 500 ? 0.6 : 1;
  const len = (f: number) => (f <= 1e-9 ? 0 : (task ? 40 : 14 + (f / fMax) * 56) * kLen);
  const N = u('N');
  const lab = (sym: string, f: number) => (task ? sym : `${sym} = ${fmtNum(f, 3)} ${N}`);
  // Direction of the friction along the slope: against the velocity, or against the drive.
  const vSign = Math.sign(now.v);
  const frSign = vSign !== 0 ? -vSign : -Math.sign(run.drive);
  const frDeg = frSign > 0 ? deg : deg + 180;
  const forceDeg = deg + slopePhi(state);

  const NPTS = 160;
  const series = (fn: (tt: number) => number) =>
    Array.from({ length: NPTS + 1 }, (_, i) => {
      const x = (tMax * i) / NPTS;
      return { x, y: fn(motion.tEnd !== null ? Math.min(x, motion.tEnd) : x) };
    });
  const xLine = series((tt) => slopeAt(motion, tt).x);
  const vLine = series((tt) => slopeAt(motion, tt).v);
  const x0 = state.start === 'top' ? state.L : 0;
  const Fpar = state.F * Math.cos((slopePhi(state) * Math.PI) / 180);
  const E0 = (state.m * state.v0 * state.v0) / 2 + state.m * state.g * x0 * sa;
  const energy = (tt: number) => {
    const p = slopeAt(motion, tt);
    const ek = (state.m * p.v * p.v) / 2;
    const ep = state.m * state.g * p.x * sa;
    return { ek, ep, q: Math.max(0, E0 + Fpar * (p.x - x0) - ek - ep) };
  };
  const ekLine = series((tt) => energy(tt).ek);
  const epLine = series((tt) => energy(tt).ep);
  const qLine = series((tt) => energy(tt).q);
  const eMax = Math.max(
    1e-9,
    ...ekLine.map((p) => p.y),
    ...epLine.map((p) => p.y),
    ...qLine.map((p) => p.y),
  );

  const dynOptions = [...SLOPE_DYN] as number[];
  if (!dynOptions.includes(state.dyn)) dynOptions.push(state.dyn);
  const gOptions = [...G_OPTIONS];
  if (!gOptions.includes(state.g)) gOptions.push(state.g);
  const hideAlpha = hidden === 'h';
  const hiddenField = (label: string, testId: string) => (
    <Readout label={label} testId={testId}>
      ?
    </Readout>
  );
  const dynShown =
    state.F > state.dyn + 1e-9 ? k('instrument.overflow') : `${fmtNum(state.F, 3)} ${N}`;

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <div ref={ref}>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              role="img"
              aria-label={t('fieldLabel')}
              className="w-full"
              data-testid="slope-field"
            >
              <Markers />
              <polygon
                points={`${foot.x},${foot.y} ${top.x},${foot.y} ${top.x},${top.y}`}
                className="fill-surface-muted stroke-text-muted"
              />
              <path
                d={`M ${foot.x + 34} ${foot.y} A 34 34 0 0 0 ${foot.x + 34 * ca} ${foot.y - 34 * sa}`}
                className="fill-none stroke-text-muted"
              />
              <text
                x={foot.x + 42 * Math.cos(a / 2)}
                y={foot.y - 42 * Math.sin(a / 2) + 4}
                className="fill-text-muted text-[11px]"
              >
                {hideAlpha ? 'α = ?' : `α = ${fmtNum(state.alpha, 3)}°`}
              </text>
              {blocked ? null : (
                <>
                  <g
                    transform={`translate(${c.x} ${c.y}) rotate(${-deg})`}
                    data-testid="slope-block"
                  >
                    <rect
                      x={-bw / 2}
                      y={-bh / 2}
                      width={bw}
                      height={bh}
                      rx={3}
                      className="fill-accent/25 stroke-accent"
                    />
                  </g>
                  <Arrow
                    x={c.x}
                    y={c.y}
                    len={len(forces.Fg)}
                    deg={-90}
                    label={lab(t('sym.mg'), forces.Fg)}
                    tone="text"
                  />
                  <Arrow
                    x={c.x}
                    y={c.y}
                    len={len(forces.N)}
                    deg={deg + 90}
                    label={lab(t('sym.N'), forces.N)}
                    tone="success"
                  />
                  <Arrow
                    x={contact.x}
                    y={contact.y}
                    len={len(forces.fr)}
                    deg={frDeg}
                    label={lab(t('sym.fr'), forces.fr)}
                    tone="danger"
                    testId="slope-friction-arrow"
                  />
                  {state.F > 0 ? (
                    <Arrow
                      x={c.x}
                      y={c.y}
                      len={len(forces.F)}
                      deg={forceDeg}
                      label={lab(t('sym.F'), forces.F)}
                      tone="accent"
                    />
                  ) : null}
                  {proj ? (
                    <g data-testid="slope-projections" strokeDasharray="4 3">
                      <Arrow
                        x={c.x}
                        y={c.y}
                        len={len(forces.Fg) * sa}
                        deg={deg + 180}
                        label={t('sym.mgSin')}
                        tone="info"
                      />
                      <Arrow
                        x={c.x}
                        y={c.y}
                        len={len(forces.Fg) * ca}
                        deg={deg - 90}
                        label={t('sym.mgCos')}
                        tone="info"
                      />
                    </g>
                  ) : null}
                  {state.F > 0 ? (
                    <Dynamometer
                      x={16}
                      y={22}
                      deg={0}
                      fill={state.F / state.dyn}
                      shown={dynShown}
                      testId="slope-dyn"
                    />
                  ) : null}
                </>
              )}
            </svg>
          </div>
          <LabSpeed
            speed={speed}
            onSpeed={setSpeed}
            running={time.running}
            onToggle={() => (time.running ? time.stop() : time.run())}
            labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Readout label={t('stopwatch')} testId="slope-stopwatch">
              {task || blocked ? '?' : `${fmtNum(tau, 2)} ${u('s')}`}
            </Readout>
            <Readout label={t('protractor')} testId="slope-protractor">
              {hideAlpha ? '?' : `${fmtNum(state.alpha, 3)} ${u('deg')}`}
            </Readout>
            <Readout label={t('dynamometer')} testId="slope-dyn-readout">
              {dynShown}
            </Readout>
            <Readout label={t('speedometer')} testId="slope-speedometer">
              {task || blocked ? '?' : `${fmtNum(Math.abs(now.v), 2)} ${u('mps')}`}
            </Readout>
            <Readout label={t('tape')} testId="slope-tape">
              {task || blocked ? '?' : `${fmtNum(xNow, 2)} ${u('m')}`}
            </Readout>
          </div>
        </section>
      }
      panel={
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="slope-setup">
            <h2 id="slope-setup" className="text-sm font-semibold">
              {t('setup')}
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              {hideAlpha ? (
                hiddenField(t('alpha'), 'slope-alpha-hidden')
              ) : (
                <NumField
                  label={t('alpha')}
                  unit={u('deg')}
                  value={Math.round(state.alpha * 1000) / 1000}
                  min={0}
                  max={90}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ alpha: v })}
                  testId="slope-alpha"
                />
              )}
              <NumField
                label={t('L')}
                unit={u('m')}
                value={Math.round(state.L * 1000) / 1000}
                min={0.1}
                max={SLOPE_L_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ L: v })}
                testId="slope-L"
              />
              <NumField
                label={t('m')}
                unit={u('kg')}
                value={Math.round(state.m * 1000) / 1000}
                min={0.01}
                max={SLOPE_M_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ m: v })}
                testId="slope-m"
              />
              <Select
                label={t('g')}
                value={String(state.g)}
                options={gOptions.map((g) => ({
                  value: String(g),
                  label: `${fmtNum(g, 3)} ${u('mps2')}`,
                }))}
                onChange={(v) => set({ g: Number(v) })}
                testId="slope-g"
              />
            </div>
            <div className="flex flex-wrap items-end gap-2">
              {hidden === 'mu' ? (
                hiddenField(t('muS'), 'slope-mu-hidden')
              ) : (
                <>
                  <NumField
                    label={t('muS')}
                    unit=""
                    value={Math.round(state.muS * 1000) / 1000}
                    min={-1}
                    max={2}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ muS: v })}
                    testId="slope-muS"
                  />
                  <NumField
                    label={t('muK')}
                    unit=""
                    value={Math.round(state.muK * 1000) / 1000}
                    min={-1}
                    max={2}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ muK: v })}
                    testId="slope-muK"
                  />
                </>
              )}
              <NumField
                label={t('F')}
                unit={N}
                value={Math.round(state.F * 1000) / 1000}
                min={0}
                max={SLOPE_F_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ F: v })}
                testId="slope-F"
              />
              <Select
                label={t('force')}
                value={state.force}
                options={(['along', 'horizontal'] as const).map((f) => ({
                  value: f,
                  label: t(`forces.${f}`),
                }))}
                onChange={(v) => set({ force: v })}
                testId="slope-force"
              />
              <Select
                label={t('dyn')}
                value={String(state.dyn)}
                options={dynOptions.map((d) => ({
                  value: String(d),
                  label: `${fmtNum(d, 5)} ${N}`,
                }))}
                onChange={(v) => set({ dyn: Number(v) })}
                testId="slope-dyn-range"
              />
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <NumField
                label={t('v0')}
                unit={u('mps')}
                value={state.v0}
                min={-SLOPE_V_MAX}
                max={SLOPE_V_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ v0: v })}
                testId="slope-v0"
              />
              <Select
                label={t('start')}
                value={state.start}
                options={(['top', 'bottom'] as const).map((s) => ({
                  value: s,
                  label: t(`starts.${s}`),
                }))}
                onChange={(v) => set({ start: v })}
                testId="slope-start"
              />
              <NumField
                label={t('T')}
                unit={u('s')}
                value={state.T}
                min={0}
                max={SLOPE_T_MAX}
                onChange={(v) => set({ T: v })}
                placeholder="—"
                testId="slope-T"
              />
              <Button
                type="button"
                variant={proj ? 'primary' : 'secondary'}
                size="sm"
                className="min-h-11"
                aria-pressed={proj}
                onClick={() => setProj(!proj)}
                data-testid="slope-proj"
              >
                {t('projections')}
              </Button>
            </div>
            <p className="text-xs text-text-muted">{t('hint')}</p>
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t('results')}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="slope-values">
                <Readout label={t('value.mgSin')} testId="readout-mgSin">
                  {show('mgSin', N)}
                </Readout>
                <Readout label={t('value.N')} testId="readout-N">
                  {show('N', N)}
                </Readout>
                <Readout label={t('value.frictionMax')} testId="readout-frictionMax">
                  {show('frictionMax', N)}
                </Readout>
                <Readout label={t('value.friction')} testId="readout-friction">
                  {show('friction', N)}
                </Readout>
                <Readout label={t('value.a')} testId="readout-a">
                  {show('a', u('mps2'))}
                </Readout>
                <Readout label={t('value.alphaSlip')} testId="readout-alphaSlip">
                  {show('alphaSlip', u('deg'), 4)}
                </Readout>
                <Readout label={t('value.h')} testId="readout-h">
                  {show('h', u('m'))}
                </Readout>
                <Readout label={t('value.Fup')} testId="readout-Fup">
                  {show('Fup', N)}
                </Readout>
                <Readout label={t('value.Fhold')} testId="readout-Fhold">
                  {show('Fhold', N)}
                </Readout>
                <Readout label={t('value.eff')} testId="readout-eff">
                  {show('eff', '%')}
                </Readout>
                {values.tEnd !== undefined || conceal('tEnd') ? (
                  <Readout
                    label={t(`value.end.${motion.endAt === 'top' ? 'top' : 'bottom'}`)}
                    testId="readout-end"
                  >
                    {conceal('tEnd') || conceal('vEnd')
                      ? '?'
                      : `${show('tEnd', u('s'))} · ${show('vEnd', u('mps'))}`}
                  </Readout>
                ) : null}
                {values.tStop !== undefined ? (
                  <Readout label={t('value.stop')} testId="readout-stop">
                    {conceal('tStop') || conceal('sStop')
                      ? '?'
                      : `${show('tStop', u('s'))} · ${show('sStop', u('m'))}`}
                  </Readout>
                ) : null}
                {values.aBack !== undefined ? (
                  <Readout label={t('value.aBack')} testId="readout-aBack">
                    {show('aBack', u('mps2'))}
                  </Readout>
                ) : null}
                {state.T !== undefined ? (
                  <Readout label={t('value.at', { t: fmtNum(state.T, 3) })} testId="readout-at">
                    {conceal('vAt') || conceal('xAt')
                      ? '?'
                      : `${show('vAt', u('mps'))} · ${show('xAt', u('m'))}`}
                  </Readout>
                ) : null}
                {values.Q !== undefined ? (
                  <Readout label={t('value.Q')} testId="readout-Q">
                    {show('Q', u('J'))}
                  </Readout>
                ) : null}
              </div>
            </section>
          </LabCard>
          {task || blocked ? null : (
            <LabCard>
              <section className="grid gap-6 lg:grid-cols-2">
                <GameChart
                  title={t('chartX')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`x, ${u('m')}`}
                  series={xLine}
                  xMax={tMax}
                  yMax={Math.max(1e-9, state.L)}
                  marker={{ x: tau, y: xNow }}
                  description={t('chartXText')}
                />
                <GameChart
                  title={t('chartV')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`v, ${u('mps')}`}
                  series={vLine}
                  xMax={tMax}
                  yMax={Math.max(0.1, ...vLine.map((p) => p.y), ...vLine.map((p) => -p.y))}
                  yMin={Math.min(0, ...vLine.map((p) => p.y))}
                  marker={{ x: tau, y: now.v }}
                  description={t('chartVText')}
                />
                <GameChart
                  title={t('chartE')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`E, ${u('J')}`}
                  series={ekLine}
                  label={t('energy.ek')}
                  more={[
                    { points: epLine, tone: 'info', label: t('energy.ep') },
                    { points: qLine, tone: 'muted', label: t('energy.q') },
                  ]}
                  xMax={tMax}
                  yMax={eMax}
                  description={t('chartEText')}
                />
              </section>
            </LabCard>
          )}
        </LabCards>
      }
    ></KitStage>
  );
}
