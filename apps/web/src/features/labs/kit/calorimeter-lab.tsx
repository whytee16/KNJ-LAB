'use client';

import {
  BODY_KINDS,
  BODY_MASS_MAX,
  BODY_MASS_MIN,
  CAL_LIMITS,
  calorimeter,
  mixCalorimeter,
  type BodyKind,
  type CalBody,
  type CalorimeterState,
} from '@knj/physics';
import { fmtNum, GameChart, LabSpeed, useMeasuredWidth, LabCard, LabCards } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useModelTime } from '../use-model-time';
import { Readout, Select } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.calorimeter'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

/** Model time of mixing, s: the curves relax to the exact final temperature. */
const DURATION = 60;
const TAU = 9;

/** Ф-23 «Калориметр» (lab specification, ADR-0017). */
export default function CalorimeterLab(props: KitViewProps<CalorimeterState>) {
  const t = useTranslations('labs.kit.calorimeter');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={calorimeter}
      {...props}
      render={({ state, setState, solution, hidden, conceal }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
          solved={solution.values.tFinal !== undefined}
          hidden={hidden}
          conceal={conceal}
          t={t}
          k={k}
        />
      )}
    />
  );
}

/** Temperature of a body at model time τ (exponential relaxation to tFinal). */
const tempAt = (t0: number, tF: number, tau: number) => tF + (t0 - tF) * Math.exp(-tau / TAU);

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
  state: CalorimeterState;
  setState: (s: CalorimeterState) => void;
  values: Record<string, number>;
  solved: boolean;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
  k: K;
}) {
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(DURATION, 'start', speed);
  const key = JSON.stringify(state);
  useEffect(() => time.restart(DURATION), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const tau = solved ? time.tau : 0;
  const progress = 1 - Math.exp(-tau / TAU);
  const set = (p: Partial<CalorimeterState>) => setState({ ...state, ...p });
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const [grams, setGrams] = useState(false);

  // In task mode the instruments that would read the asked value off directly are masked.
  const hideTemp = conceal('tFinal');
  const hidePhase = hidden === 'melted' || hidden === 'iceLeft' || hidden === 'condensed';
  const hideHeat = hidden === 'Q' || hidden === 'c' || hidden === 'C';
  const tF = values.tFinal ?? 0;
  const liquid =
    state.bodies.find((b) => b.kind === 'water' || b.kind === 'oil') ?? state.bodies[0];
  const thermo = liquid && solved ? tempAt(liquid.t, tF, tau) : liquid?.t;
  const readout = (name: string, unit: string, digits = 3) =>
    conceal(name)
      ? '?'
      : values[name] === undefined
        ? '—'
        : `${fmtNum(values[name]!, digits)} ${unit}`;

  const setBody = (id: string, p: Partial<CalBody>) =>
    set({ bodies: state.bodies.map((b) => (b.id === id ? { ...b, ...p } : b)) });
  const addBody = () => {
    const n = Math.max(0, ...state.bodies.map((b) => Number(b.id.slice(1)) || 0)) + 1;
    set({ bodies: [...state.bodies, { id: `b${n}`, kind: 'water', m: 0.1, t: 20 }] });
  };
  const kindLabel = (kd: BodyKind) => t(`kinds.${kd}`);
  const name = (id: string) => {
    if (id === 'cal') return t('vessel');
    const i = state.bodies.findIndex((b) => b.id === id);
    return i < 0 ? id : `${i + 1}. ${kindLabel(state.bodies[i]!.kind)}`;
  };

  const N = 120;
  const curves = state.bodies.map((b) =>
    Array.from({ length: N + 1 }, (_, i) => {
      const x = (DURATION * i) / N;
      return { x, y: tempAt(b.t, tF, x) };
    }),
  );
  const all = state.bodies.map((b) => b.t).concat(tF);
  const yMax = Math.max(10, ...all) + 5;
  const low = Math.min(0, ...all);
  const yMin = low < 0 ? low - 5 : 0;

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <Drawing
            state={state}
            progress={progress}
            solved={solved}
            thermo={hideTemp ? undefined : thermo}
            hidePhase={hidePhase}
            values={values}
            label={t('sceneLabel')}
            t={t}
            kindLabel={kindLabel}
          />
          <LabSpeed
            speed={speed}
            onSpeed={setSpeed}
            running={time.running}
            onToggle={() => (time.running ? time.stop() : time.run())}
            labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Readout label={t('thermometer')} testId="cal-thermometer">
              {hideTemp || thermo === undefined ? '?' : `${fmtNum(thermo, 1)} °C`}
            </Readout>
            <Readout label={t('stopwatch')} testId="cal-time">
              {`${fmtNum(tau, 1)} ${u('s')}`}
            </Readout>
            <Readout label={t('scales')} testId="cal-scales">
              {`${fmtNum(state.bodies.reduce((a, b) => a + b.m, 0) * 1000, 1)} ${u('g')}`}
            </Readout>
          </div>
        </section>
      }
      panel={
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="cal-bodies">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 id="cal-bodies" className="text-sm font-semibold">
                {t('bodies')}
              </h2>
              <Select
                label={t('massUnit')}
                value={grams ? 'g' : 'kg'}
                options={[
                  { value: 'kg', label: u('kg') },
                  { value: 'g', label: u('g') },
                ]}
                onChange={(v) => setGrams(v === 'g')}
                testId="cal-mass-unit"
              />
            </div>
            <ul className="flex flex-col gap-3" data-testid="cal-body-list">
              {state.bodies.map((b, i) => (
                <li
                  key={b.id}
                  className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2"
                  data-testid={`cal-body-${i + 1}`}
                >
                  <Select
                    label={`${i + 1}. ${t('kind')}`}
                    value={b.kind}
                    options={BODY_KINDS.map((kd) => ({ value: kd, label: kindLabel(kd) }))}
                    onChange={(kind) =>
                      setBody(b.id, {
                        kind,
                        c: undefined,
                        t:
                          kind === 'ice'
                            ? Math.min(b.t, 0)
                            : kind === 'steam'
                              ? Math.max(b.t, 100)
                              : b.t,
                      })
                    }
                    testId={`cal-kind-${i + 1}`}
                  />
                  <NumField
                    label={t('m')}
                    unit={grams ? u('g') : u('kg')}
                    value={grams ? Math.round(b.m * 1e6) / 1e3 : b.m}
                    min={grams ? BODY_MASS_MIN * 1000 : BODY_MASS_MIN}
                    max={grams ? BODY_MASS_MAX * 1000 : BODY_MASS_MAX}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && setBody(b.id, { m: grams ? v / 1000 : v })}
                    testId={`cal-m-${i + 1}`}
                  />
                  <NumField
                    label={t('t0')}
                    unit="°C"
                    value={b.t}
                    min={-100}
                    max={2000}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && setBody(b.id, { t: v })}
                    testId={`cal-t-${i + 1}`}
                  />
                  {b.kind === 'other' ? (
                    <NumField
                      label={t('c')}
                      unit={u('JkgC')}
                      value={hidden === 'c' ? undefined : b.c}
                      min={1}
                      max={1e5}
                      onChange={(c) => setBody(b.id, { c })}
                      testId={`cal-c-${i + 1}`}
                    />
                  ) : null}
                  <button
                    type="button"
                    className="min-h-11 rounded-md border border-border px-3 text-sm hover:bg-surface"
                    onClick={() => set({ bodies: state.bodies.filter((x) => x.id !== b.id) })}
                    disabled={state.bodies.length <= 1}
                    data-testid={`cal-remove-${i + 1}`}
                  >
                    {t('remove')}
                  </button>
                </li>
              ))}
            </ul>
            <div>
              <button
                type="button"
                className="min-h-11 rounded-md border border-border px-3 text-sm hover:bg-surface disabled:opacity-50"
                onClick={addBody}
                disabled={state.bodies.length >= CAL_LIMITS.bodies}
                data-testid="cal-add"
              >
                {t('add', { max: CAL_LIMITS.bodies })}
              </button>
            </div>
            <p className="text-xs text-text-muted">{t('otherHint')}</p>
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="cal-vessel">
            <h2 id="cal-vessel" className="text-sm font-semibold">
              {t('vessel')}
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              <Select
                label={t('calMode')}
                value={state.calUnknown ? 'unknown' : 'known'}
                options={[
                  { value: 'known', label: t('calKnown') },
                  { value: 'unknown', label: t('calUnknownLabel') },
                ]}
                onChange={(v) => set({ calUnknown: v === 'unknown' })}
                testId="cal-mode"
              />
              {state.calUnknown ? null : (
                <NumField
                  label={t('calC')}
                  unit={u('JC')}
                  value={state.calC}
                  max={1e5}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ calC: v })}
                  testId="cal-calC"
                />
              )}
              <NumField
                label={t('tMeasured')}
                unit="°C"
                value={state.tMeasured}
                min={-100}
                max={2000}
                onChange={(tMeasured) => set({ tMeasured })}
                testId="cal-tmeasured"
              />
            </div>
            <p className="text-xs text-text-muted">{t('measuredHint')}</p>
            <details className="rounded-md border border-border p-2">
              <summary className="min-h-11 cursor-pointer text-sm">{t('constants')}</summary>
              <div className="mt-2 flex flex-wrap gap-2">
                {(
                  [
                    ['cw', 'JkgC'],
                    ['ci', 'JkgC'],
                    ['cs', 'JkgC'],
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
                    testId={`cal-${c}`}
                  />
                ))}
              </div>
            </details>
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t('results')}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="cal-values">
                <Readout label={t('value.tFinal')} testId="readout-tFinal">
                  {readout('tFinal', '°C', 2)}
                </Readout>
                {values.melted !== undefined || hidden === 'melted' ? (
                  <Readout label={t('value.melted')} testId="readout-melted">
                    {readout('melted', u('kg'))}
                  </Readout>
                ) : null}
                {values.melted !== undefined || hidden === 'iceLeft' ? (
                  <Readout label={t('value.iceLeft')} testId="readout-iceLeft">
                    {hidePhase ? '?' : readout('iceLeft', u('kg'))}
                  </Readout>
                ) : null}
                {values.condensed !== undefined || hidden === 'condensed' ? (
                  <Readout label={t('value.condensed')} testId="readout-condensed">
                    {readout('condensed', u('kg'))}
                  </Readout>
                ) : null}
                <Readout label={t('value.Q')} testId="readout-Q">
                  {hideHeat ? '?' : readout('Q', u('J'), 0)}
                </Readout>
                {values.c !== undefined || hidden === 'c' ? (
                  <Readout label={t('value.c')} testId="readout-c">
                    {readout('c', u('JkgC'), 0)}
                  </Readout>
                ) : null}
                {values.C !== undefined || hidden === 'C' ? (
                  <Readout label={t('value.C')} testId="readout-C">
                    {readout('C', u('JC'), 0)}
                  </Readout>
                ) : null}
              </div>
            </section>
          </LabCard>
          <LabCard>
            <section className="grid gap-6 lg:grid-cols-2">
              {hideTemp || !solved ? null : (
                <GameChart
                  title={t('chartT')}
                  xLabel={`τ, ${u('s')}`}
                  yLabel="t, °C"
                  series={curves[0] ?? []}
                  label={name(state.bodies[0]?.id ?? '')}
                  more={curves.slice(1).map((points, i) => ({
                    points,
                    tone: (['info', 'success', 'muted'] as const)[i % 3]!,
                    label: name(state.bodies[i + 1]!.id),
                  }))}
                  xMax={DURATION}
                  yMax={yMax}
                  yMin={yMin}
                  marker={thermo === undefined ? undefined : { x: tau, y: thermo }}
                  description={t('chartTText')}
                />
              )}
              {hideHeat || !solved ? null : (
                <HeatBars
                  heat={mixCalorimeter(state, values.c ?? values.C)?.heat ?? []}
                  name={name}
                  t={t}
                  u={u}
                />
              )}
            </section>
          </LabCard>
        </LabCards>
      }
    ></KitStage>
  );
}

function HeatBars({
  heat,
  name,
  t,
  u,
}: {
  heat: { id: string; Q: number }[];
  name: (id: string) => string;
  t: T;
  u: (x: string) => string;
}) {
  const max = Math.max(1, ...heat.map((h) => Math.abs(h.Q)));
  return (
    <figure className="flex flex-col gap-2" data-testid="cal-heat">
      <figcaption className="text-sm font-semibold">{t('chartQ')}</figcaption>
      <p className="text-xs text-text-muted">{t('chartQText')}</p>
      <ul className="flex flex-col gap-2">
        {heat.map((h) => (
          <li key={h.id} className="flex flex-col gap-1 text-xs">
            <div className="flex justify-between gap-2">
              <span className="truncate">{name(h.id)}</span>
              <span className="tabular-nums text-text-muted">
                {`${h.Q < 0 ? t('given') : t('received')} ${fmtNum(Math.abs(h.Q), 0)} ${u('J')}`}
              </span>
            </div>
            <div className="relative h-4 rounded bg-surface">
              <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
              <div
                className={`absolute inset-y-0.5 rounded ${h.Q < 0 ? 'bg-danger/70' : 'bg-info/70'}`}
                style={{
                  left: h.Q < 0 ? `${50 - (50 * Math.abs(h.Q)) / max}%` : '50%',
                  width: `${(50 * Math.abs(h.Q)) / max}%`,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}

// ---------- drawing

function Drawing({
  state,
  progress,
  solved,
  thermo,
  hidePhase,
  values,
  label,
  t,
  kindLabel,
}: {
  state: CalorimeterState;
  progress: number;
  solved: boolean;
  thermo: number | undefined;
  hidePhase: boolean;
  values: Record<string, number>;
  label: string;
  t: T;
  kindLabel: (k: BodyKind) => string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = 300;
  const vw = Math.min(W - 120, 360);
  const vx = (W - vw) / 2 - 20;
  const vy = 60;
  const vh = 200;
  const liquids = state.bodies.filter((b) => b.kind === 'water' || b.kind === 'oil');
  const level = Math.min(0.85, 0.25 + liquids.reduce((a, b) => a + b.m, 0) / 4);
  const surface = vy + vh * (1 - level);
  const solids = state.bodies.filter((b) => b.kind !== 'water' && b.kind !== 'oil');
  const iceEnd = values.iceLeft ?? 0;
  const ice0 = state.bodies.filter((b) => b.kind === 'ice').reduce((a, b) => a + b.m, 0);
  // Ice shrinks as it melts (unless the melted mass is the asked value).
  const iceShare =
    hidePhase || !solved || ice0 === 0 ? 1 : 1 - progress * (1 - Math.min(1, iceEnd / ice0));
  const tTop = 120;
  const tBot = -20;
  const thx = vx + vw + 50;
  const thy0 = vy - 20;
  const thy1 = vy + vh;
  const ty = (x: number) =>
    thy1 - ((Math.max(tBot, Math.min(tTop, x)) - tBot) / (tTop - tBot)) * (thy1 - thy0);

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={label}
        data-testid="cal-scene"
      >
        {/* Outer and inner vessels with the air gap */}
        <rect
          x={vx - 12}
          y={vy - 12}
          width={vw + 24}
          height={vh + 24}
          rx={10}
          fill="none"
          className="stroke-text-muted"
          strokeWidth={2}
        />
        <rect
          x={vx}
          y={vy}
          width={vw}
          height={vh}
          rx={6}
          fill="none"
          className="stroke-text"
          strokeWidth={2}
        />
        {liquids.length ? (
          <rect
            x={vx + 2}
            y={surface}
            width={vw - 4}
            height={vy + vh - surface - 2}
            className={liquids.some((b) => b.kind === 'water') ? 'fill-info/25' : 'fill-warning/25'}
            data-testid="cal-liquid"
          />
        ) : null}
        {solids.map((b, i) => {
          const share = b.kind === 'ice' ? iceShare : 1;
          const s = Math.max(10, Math.min(46, 14 + Math.cbrt(b.m) * 30)) * Math.sqrt(share);
          const cx = vx + ((i + 1) * vw) / (solids.length + 1);
          const cy = b.kind === 'steam' ? vy + 20 : vy + vh - s / 2 - 6;
          const cls =
            b.kind === 'ice'
              ? 'fill-info/40 stroke-info'
              : b.kind === 'steam'
                ? 'fill-text-muted/20 stroke-text-muted'
                : 'fill-warning/40 stroke-warning';
          return (
            <g key={b.id} data-testid={`cal-solid-${b.kind}`}>
              {b.kind === 'steam' ? (
                <circle cx={cx} cy={cy} r={s / 2} className={cls} strokeDasharray="3 3" />
              ) : (
                <rect x={cx - s / 2} y={cy - s / 2} width={s} height={s} rx={3} className={cls} />
              )}
              <text
                x={cx}
                y={b.kind === 'steam' ? cy + s / 2 + 14 : cy - s / 2 - 6}
                className="fill-text text-[11px]"
                textAnchor="middle"
              >
                {`${state.bodies.indexOf(b) + 1}`}
              </text>
            </g>
          );
        })}
        {/* Stirrer */}
        <line
          x1={vx + vw - 30}
          y1={vy - 40}
          x2={vx + vw - 30}
          y2={vy + vh - 20}
          className="stroke-text-muted"
          strokeWidth={2}
        />
        <line
          x1={vx + vw - 44}
          y1={vy + vh - 20}
          x2={vx + vw - 16}
          y2={vy + vh - 20}
          className="stroke-text-muted"
          strokeWidth={3}
        />
        {/* Thermometer */}
        <g data-testid="cal-thermo">
          <rect
            x={thx - 5}
            y={thy0}
            width={10}
            height={thy1 - thy0}
            rx={5}
            fill="none"
            className="stroke-text"
          />
          <circle cx={thx} cy={thy1 + 6} r={9} className="fill-danger" />
          {thermo !== undefined ? (
            <rect
              x={thx - 2.5}
              y={ty(thermo)}
              width={5}
              height={thy1 - ty(thermo)}
              className="fill-danger"
            />
          ) : null}
          {[0, 50, 100].map((v) => (
            <g key={v}>
              <line
                x1={thx + 6}
                y1={ty(v)}
                x2={thx + 12}
                y2={ty(v)}
                className="stroke-text-muted"
              />
              <text x={thx + 15} y={ty(v) + 4} className="fill-text-muted text-[10px]">
                {v}
              </text>
            </g>
          ))}
          <text x={thx} y={thy0 - 8} className="fill-text text-xs" textAnchor="middle">
            {thermo === undefined ? 't = ?' : `${fmtNum(thermo, 1)} °C`}
          </text>
        </g>
        <text x={12} y={20} className="fill-text-muted text-xs">
          {state.bodies.map((b, i) => `${i + 1}: ${kindLabel(b.kind)}`).join(' · ')}
        </text>
        {!solved ? (
          <text x={12} y={H - 10} className="fill-text-muted text-xs">
            {t('notMixed')}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
