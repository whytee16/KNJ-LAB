'use client';

import {
  FUELS,
  STOVE_CONTENTS,
  STOVE_TARGETS,
  STOVE_VESSELS,
  heatingTime,
  powerIn,
  stages,
  stove,
  stoveAt,
  type StoveState,
} from '@knj/physics';
import { fmtNum, GameChart, LabSpeed, useMeasuredWidth, LabCard, LabCards } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useModelTime } from '../use-model-time';
import { Readout, Select } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.stove'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

/** The whole heating plays in this many seconds of real time at ×1. */
const PLAY = 12;

/** Ф-24 «Печь и нагреватель» (lab specification, ADR-0017). */
export default function StoveLab(props: KitViewProps<StoveState>) {
  const t = useTranslations('labs.kit.stove');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={stove}
      {...props}
      render={({ state, setState, solution, hidden, conceal }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
          solved={solution.values.tEnd !== undefined}
          hidden={hidden}
          conceal={conceal}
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
  solved,
  hidden,
  conceal,
  t,
  k,
}: {
  state: StoveState;
  setState: (s: StoveState) => void;
  values: Record<string, number>;
  solved: boolean;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
  k: K;
}) {
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const set = (p: Partial<StoveState>) => setState({ ...state, ...p });
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(PLAY, 'start', speed);
  const key = JSON.stringify(state);
  useEffect(() => time.restart(PLAY), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const eta = state.etaUnknown ? (values.eta ?? 100) / 100 : state.eta;
  const st = { ...state, eta };
  const list = stages(st);
  const duration = heatingTime(state);
  const Pin = powerIn(st);
  const total = list.reduce((a, x) => a + x.Q, 0);
  const tau = solved ? (time.tau / PLAY) * duration : 0;
  const now = stoveAt(st, Math.min(Pin * tau, total), list);

  // In task mode the instruments that would read the asked value off directly are masked.
  const hideTemp = conceal('tEnd');
  const hideTime = conceal('tau');
  const hideHeat = hidden === 'Q' || hidden === 'Qneed' || hidden === 'mFuel' || hidden === 'eta';
  const hideMass = hidden === 'melted' || hidden === 'boiled' || hidden === 'waterLeft';
  const show = (name: string, unit: string, digits = 3) =>
    conceal(name)
      ? '?'
      : values[name] === undefined
        ? '—'
        : `${fmtNum(values[name]!, digits)} ${unit}`;

  // t(τ): the corners of the stages.
  const pts: { x: number; y: number }[] = [{ x: 0, y: state.t0 }];
  let q = 0;
  for (const s of list) {
    const end = Math.min(q + s.Q, Pin * duration);
    const at = stoveAt(st, end, list);
    if (Pin > 0) pts.push({ x: end / Pin, y: at.T });
    q += s.Q;
    if (q >= Pin * duration) break;
  }
  if (Pin > 0 && pts[pts.length - 1]!.x < duration)
    pts.push({ x: duration, y: pts[pts.length - 1]!.y });
  const yMax = Math.max(10, ...pts.map((p) => p.y)) * 1.1;
  const yMin = Math.min(0, ...pts.map((p) => p.y)) * 1.1;
  const isWater = state.content === 'water' || state.content === 'ice';

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <Drawing
            state={state}
            T={hideTemp ? undefined : now.T}
            melted={hideMass ? 0 : now.melted}
            boiled={hideMass ? 0 : now.boiled}
            burning={time.running && solved && tau < duration && Pin * tau < total}
            label={t('sceneLabel')}
            t={t}
          />
          <LabSpeed
            speed={speed}
            onSpeed={setSpeed}
            running={time.running}
            onToggle={() => (time.running ? time.stop() : time.run())}
            labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Readout label={t('thermometer')} testId="stove-thermometer">
              {hideTemp ? '?' : `${fmtNum(now.T, 1)} °C`}
            </Readout>
            <Readout label={t('stopwatch')} testId="stove-time">
              {hideTime ? '?' : `${fmtNum(tau / 60, 2)} ${u('min')}`}
            </Readout>
            <Readout label={t('stage')} testId="stove-stage">
              {hideTemp || hideTime ? '?' : t(`stages.${now.stage}`)}
            </Readout>
            <Readout label={t('power')} testId="stove-power">
              {hideHeat ? '?' : `${fmtNum(Pin, 1)} ${u('W')}`}
            </Readout>
          </div>
        </section>
      }
      panel={
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="stove-heater">
            <h2 id="stove-heater" className="text-sm font-semibold">
              {t('heater')}
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              <Select
                label={t('heat')}
                value={state.heat}
                options={[
                  { value: 'electric', label: t('electric') },
                  { value: 'fuel', label: t('fuelBurner') },
                ]}
                onChange={(heat) => set({ heat })}
                testId="stove-heat"
              />
              {state.heat === 'electric' ? (
                <>
                  <NumField
                    label={t('P')}
                    unit={u('W')}
                    value={state.P}
                    min={0}
                    max={1e7}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ P: v })}
                    testId="stove-P"
                  />
                  <NumField
                    label={t('time')}
                    unit={u('min')}
                    value={Math.round((state.time / 60) * 1000) / 1000}
                    min={0}
                    max={1e4}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ time: v * 60 })}
                    testId="stove-time-in"
                  />
                </>
              ) : (
                <>
                  <Select
                    label={t('fuel')}
                    value={state.fuel}
                    options={[
                      ...(Object.keys(FUELS) as (keyof typeof FUELS)[]),
                      'other' as const,
                    ].map((f) => ({
                      value: f,
                      label:
                        f === 'other'
                          ? t('fuels.other')
                          : `${t(`fuels.${f}`)} · ${fmtNum(FUELS[f] / 1e6, 1)} МДж/кг`,
                    }))}
                    onChange={(fuel) => set({ fuel, q: undefined })}
                    testId="stove-fuel"
                  />
                  {state.fuel === 'other' ? (
                    <NumField
                      label={t('q')}
                      unit="МДж/кг"
                      value={state.q === undefined ? undefined : state.q / 1e6}
                      min={0.1}
                      max={1000}
                      onChange={(v) => set({ q: v === undefined ? undefined : v * 1e6 })}
                      testId="stove-q"
                    />
                  ) : null}
                  <NumField
                    label={t('mf')}
                    unit={u('g')}
                    value={hidden === 'mFuel' ? undefined : Math.round(state.mf * 1e6) / 1e3}
                    min={0}
                    max={1e7}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ mf: v / 1000 })}
                    testId="stove-mf"
                  />
                  <NumField
                    label={t('tBurn')}
                    unit={u('min')}
                    value={Math.round((state.tBurn / 60) * 1000) / 1000}
                    min={0.01}
                    max={1e4}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ tBurn: v * 60 })}
                    testId="stove-tburn"
                  />
                </>
              )}
              {state.etaUnknown ? null : (
                <NumField
                  label={t('eta')}
                  unit="%"
                  value={Math.round(state.eta * 1000) / 10}
                  min={1}
                  max={100}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ eta: v / 100 })}
                  testId="stove-eta"
                />
              )}
            </div>
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="stove-pot">
            <h2 id="stove-pot" className="text-sm font-semibold">
              {t('pot')}
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              <Select
                label={t('content')}
                value={state.content}
                options={STOVE_CONTENTS.map((c) => ({ value: c, label: t(`contents.${c}`) }))}
                onChange={(content) =>
                  set({
                    content,
                    c: undefined,
                    lm: undefined,
                    t0:
                      content === 'ice'
                        ? Math.min(state.t0, 0)
                        : content === 'water'
                          ? Math.min(Math.max(state.t0, 0), 100)
                          : Math.min(state.t0, 20),
                    target: content === 'water' && state.target === 'melt' ? 'none' : state.target,
                  })
                }
                testId="stove-content"
              />
              <NumField
                label={t('m')}
                unit={u('kg')}
                value={state.m}
                min={0.001}
                max={1e5}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ m: v })}
                testId="stove-m"
              />
              <NumField
                label={t('t0')}
                unit="°C"
                value={state.t0}
                min={-100}
                max={2000}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ t0: v })}
                testId="stove-t0"
              />
              <Select
                label={t('vessel')}
                value={state.vessel}
                options={STOVE_VESSELS.map((v) => ({ value: v, label: t(`vessels.${v}`) }))}
                onChange={(vessel) => set({ vessel })}
                testId="stove-vessel"
              />
              {state.vessel !== 'none' ? (
                <NumField
                  label={t('mv')}
                  unit={u('kg')}
                  value={state.mv}
                  max={100}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ mv: v })}
                  testId="stove-mv"
                />
              ) : null}
              <Select
                label={t('target')}
                value={state.target}
                options={STOVE_TARGETS.map((g) => ({ value: g, label: t(`targets.${g}`) }))}
                onChange={(target) =>
                  set({
                    target,
                    tTarget: target === 'temp' ? (state.tTarget ?? 100) : state.tTarget,
                  })
                }
                testId="stove-target"
              />
              {state.target === 'temp' ? (
                <NumField
                  label={t('tTarget')}
                  unit="°C"
                  value={state.tTarget}
                  min={-100}
                  max={3000}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ tTarget: v })}
                  testId="stove-ttarget"
                />
              ) : null}
            </div>
            {isWater ? (
              <details className="rounded-md border border-border p-2">
                <summary className="min-h-11 cursor-pointer text-sm">{t('constants')}</summary>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(
                    [
                      ['cw', 'JkgC'],
                      ['ci', 'JkgC'],
                      ['lambda', 'Jkg'],
                      ['L', 'Jkg'],
                    ] as const
                  ).map(([c, unit]) => (
                    <NumField
                      key={c}
                      label={t(`const.${c}`)}
                      unit={u(unit)}
                      value={state[c]}
                      min={1}
                      max={1e8}
                      allowEmpty={false}
                      onChange={(v) => v !== undefined && set({ [c]: v })}
                      testId={`stove-${c}`}
                    />
                  ))}
                </div>
              </details>
            ) : null}
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t('results')}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="stove-values">
                <Readout label={t('value.tEnd')} testId="readout-tEnd">
                  {show('tEnd', '°C', 2)}
                </Readout>
                <Readout label={t('value.Q')} testId="readout-Q">
                  {hideHeat ? '?' : show('Q', u('J'), 0)}
                </Readout>
                {values.Qneed !== undefined || hidden === 'Qneed' ? (
                  <Readout label={t('value.Qneed')} testId="readout-Qneed">
                    {show('Qneed', u('J'), 0)}
                  </Readout>
                ) : null}
                {values.tau !== undefined || hidden === 'tau' ? (
                  <Readout label={t('value.tau')} testId="readout-tau">
                    {conceal('tau') ? '?' : `${fmtNum(values.tau! / 60, 3)} ${u('min')}`}
                  </Readout>
                ) : null}
                {values.mFuel !== undefined || hidden === 'mFuel' ? (
                  <Readout label={t('value.mFuel')} testId="readout-mFuel">
                    {conceal('mFuel') ? '?' : `${fmtNum(values.mFuel! * 1000, 3)} ${u('g')}`}
                  </Readout>
                ) : null}
                {values.eta !== undefined || hidden === 'eta' ? (
                  <Readout label={t('value.eta')} testId="readout-eta">
                    {show('eta', '%', 1)}
                  </Readout>
                ) : null}
                {state.content !== 'water' ? (
                  <Readout label={t('value.melted')} testId="readout-melted">
                    {hideMass ? '?' : show('melted', u('kg'))}
                  </Readout>
                ) : null}
                {isWater ? (
                  <Readout label={t('value.boiled')} testId="readout-boiled">
                    {hideMass ? '?' : show('boiled', u('kg'))}
                  </Readout>
                ) : null}
              </div>
            </section>
          </LabCard>
          <LabCard>
            <section className="grid gap-6 lg:grid-cols-2">
              {hideTemp || hideTime || !solved || Pin <= 0 ? null : (
                <GameChart
                  title={t('chartT')}
                  xLabel={`τ, ${u('s')}`}
                  yLabel="t, °C"
                  series={pts}
                  xMax={duration}
                  yMax={yMax}
                  yMin={yMin}
                  marker={{ x: tau, y: now.T }}
                  description={t('chartTText')}
                />
              )}
              {hideHeat || !solved ? null : (
                <figure className="flex flex-col gap-2" data-testid="stove-stages">
                  <figcaption className="text-sm font-semibold">{t('chartQ')}</figcaption>
                  <ul className="flex flex-col gap-1 text-sm">
                    {list
                      .filter((s) => Number.isFinite(s.Q))
                      .map((s, i) => (
                        <li
                          key={i}
                          className="flex justify-between gap-2 border-b border-border py-1"
                        >
                          <span>{t(`stages.${s.kind}`)}</span>
                          <span className="tabular-nums">{`${fmtNum(s.Q, 0)} ${u('J')}`}</span>
                        </li>
                      ))}
                  </ul>
                </figure>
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
  T,
  melted,
  boiled,
  burning,
  label,
  t,
}: {
  state: StoveState;
  T: number | undefined;
  melted: number;
  boiled: number;
  burning: boolean;
  label: string;
  t: T;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = 260;
  const cx = W / 2 - 30;
  const potW = Math.min(200, W * 0.45);
  const potH = 110;
  const top = 70;
  const water = state.content === 'water' || state.content === 'ice';
  const left = Math.max(0, 1 - boiled / state.m);
  const iceShare = state.content === 'ice' ? Math.max(0, 1 - melted / state.m) : 0;
  const metal = !water;
  const moltenShare = metal ? melted / state.m : 0;
  const level = potH * (0.25 + 0.5 * Math.min(1, state.m / 3)) * (water ? left : 1);
  const thx = cx + potW / 2 + 40;
  // Water: −30…150 °C; metals: −30…1600 °C.
  const tTop = water ? 150 : 1600;
  const ty = (x: number) =>
    top + potH - ((Math.max(-30, Math.min(tTop, x)) + 30) / (tTop + 30)) * potH;
  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={label}
        data-testid="stove-scene"
      >
        {/* Stove */}
        <rect
          x={cx - potW / 2 - 20}
          y={top + potH + 26}
          width={potW + 40}
          height={40}
          rx={4}
          className="fill-text-muted/30"
        />
        {state.heat === 'electric' ? (
          <rect
            x={cx - potW / 2}
            y={top + potH + 14}
            width={potW}
            height={10}
            rx={3}
            className={burning ? 'fill-danger' : 'fill-text-muted'}
            data-testid="stove-coil"
          />
        ) : (
          <g data-testid="stove-flame">
            {[-0.3, 0, 0.3].map((k) => (
              <path
                key={k}
                d={`M ${cx + k * potW - 10} ${top + potH + 26} Q ${cx + k * potW} ${top + potH - (burning ? 4 : 18)} ${cx + k * potW + 10} ${top + potH + 26} Z`}
                className={burning ? 'fill-warning' : 'fill-text-muted/30'}
              />
            ))}
          </g>
        )}
        {/* Pot or crucible */}
        <path
          d={`M ${cx - potW / 2} ${top} L ${cx - potW / 2} ${top + potH} L ${cx + potW / 2} ${top + potH} L ${cx + potW / 2} ${top}`}
          fill="none"
          className={state.vessel === 'none' ? 'stroke-text-muted' : 'stroke-text'}
          strokeWidth={state.vessel === 'none' ? 2 : 4}
        />
        {water && left > 0 && (state.content === 'water' || iceShare < 1) ? (
          <rect
            x={cx - potW / 2 + 3}
            y={top + potH - level}
            width={potW - 6}
            height={level - 2}
            className="fill-info/30"
            data-testid="stove-water"
          />
        ) : null}
        {iceShare > 0 ? (
          <rect
            x={cx - potW * 0.3 * Math.sqrt(iceShare)}
            y={top + potH - 6 - potH * 0.45 * Math.sqrt(iceShare)}
            width={potW * 0.6 * Math.sqrt(iceShare)}
            height={potH * 0.45 * Math.sqrt(iceShare)}
            rx={4}
            className="fill-info/50 stroke-info"
            data-testid="stove-ice"
          />
        ) : null}
        {metal ? (
          <>
            {moltenShare < 1 ? (
              <rect
                x={cx - potW * 0.25}
                y={top + potH - 6 - potH * 0.4 * (1 - moltenShare)}
                width={potW * 0.5}
                height={potH * 0.4 * (1 - moltenShare)}
                className="fill-text-muted stroke-text"
              />
            ) : null}
            {moltenShare > 0 ? (
              <rect
                x={cx - potW / 2 + 3}
                y={top + potH - 3 - potH * 0.2 * moltenShare}
                width={potW - 6}
                height={potH * 0.2 * moltenShare}
                className="fill-warning/70"
              />
            ) : null}
          </>
        ) : null}
        {boiled > 0 && left > 0
          ? [0, 1, 2, 3].map((i) => (
              <circle
                key={i}
                cx={cx - potW / 3 + (i * potW) / 4.5}
                cy={top - 14 - (i % 2) * 14}
                r={7}
                className="fill-text-muted/20 stroke-text-muted"
              />
            ))
          : null}
        {/* Thermometer */}
        <rect
          x={thx - 5}
          y={top}
          width={10}
          height={potH}
          rx={5}
          fill="none"
          className="stroke-text"
        />
        <circle cx={thx} cy={top + potH + 6} r={9} className="fill-danger" />
        {T !== undefined ? (
          <rect
            x={thx - 2.5}
            y={ty(T)}
            width={5}
            height={top + potH - ty(T)}
            className="fill-danger"
          />
        ) : null}
        <text x={thx} y={top - 8} className="fill-text text-xs" textAnchor="middle">
          {T === undefined ? 't = ?' : `${fmtNum(T, 1)} °C`}
        </text>
        <text x={12} y={20} className="fill-text-muted text-xs">
          {`${t(`contents.${state.content}`)}, ${fmtNum(state.m, 3)} кг · ${t(`vessels.${state.vessel}`)}`}
        </text>
      </svg>
    </div>
  );
}
