'use client';

import { INSTRUMENTS, readInstrument, toCsv } from '@knj/lab-kit';
import {
  averageSpeed,
  bodyPathAt,
  bodyPositionAt,
  bodySpeedAt,
  solveBody,
  SPEED_MAX,
  LENGTH_MAX,
  TIME_MAX,
  VEHICLES,
  type AverageSpeedState,
  type Body,
  type Segment,
  type SolvedBody,
} from '@knj/physics';
import { Button } from '@knj/ui';
import {
  fmtNum,
  GameChart,
  InstrumentDial,
  LabSpeed,
  LabTable,
  niceStep,
  useMeasuredWidth,
  LabCard,
  LabCards,
} from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { useModelTime } from '../use-model-time';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type Display = AverageSpeedState['display'];
const FACTORS: Record<
  Display,
  { L: number; V: number; T: number; l: string; v: string; t: string }
> = {
  si: { L: 1, V: 1, T: 1, l: 'm', v: 'mps', t: 's' },
  kmh: { L: 1000, V: 1 / 3.6, T: 3600, l: 'km', v: 'kmph', t: 'h' },
};
const LANE = ['fill-accent', 'fill-info', 'fill-success'] as const;
const STROKE = ['stroke-accent', 'stroke-info', 'stroke-success'] as const;

function Vehicle({ kind, lane }: { kind: Body['vehicle']; lane: number }) {
  const fill = LANE[lane % 3];
  switch (kind) {
    case 'walker':
      return (
        <g>
          <circle cx={0} cy={-26} r={5} className={fill} />
          <line x1={0} y1={-21} x2={0} y2={-8} className={STROKE[lane % 3]} strokeWidth={3} />
          <line x1={0} y1={-8} x2={-5} y2={0} className={STROKE[lane % 3]} strokeWidth={3} />
          <line x1={0} y1={-8} x2={5} y2={0} className={STROKE[lane % 3]} strokeWidth={3} />
        </g>
      );
    case 'bike':
      return (
        <g>
          <circle cx={-9} cy={-6} r={6} fill="none" className={STROKE[lane % 3]} strokeWidth={2} />
          <circle cx={9} cy={-6} r={6} fill="none" className={STROKE[lane % 3]} strokeWidth={2} />
          <path
            d="M-9 -6 L0 -16 L9 -6 M0 -16 L-3 -22"
            fill="none"
            className={STROKE[lane % 3]}
            strokeWidth={2}
          />
        </g>
      );
    case 'train':
      return (
        <g>
          <rect x={-26} y={-20} width={52} height={16} rx={4} className={fill} />
          {[-18, -6, 6, 18].map((x) => (
            <circle key={x} cx={x} cy={-3} r={3} className="fill-text" />
          ))}
        </g>
      );
    default:
      return (
        <g>
          <rect x={-14} y={-18} width={28} height={13} rx={4} className={fill} />
          <circle cx={-8} cy={-4} r={4} className="fill-text" />
          <circle cx={8} cy={-4} r={4} className="fill-text" />
        </g>
      );
  }
}

/** Side view of the road: markings, start/finish flags with time marks, the bodies at time τ. */
function Road({
  bodies,
  vehicles,
  tau,
  F,
  unitL,
  unitT,
  label,
}: {
  bodies: (SolvedBody | null)[];
  vehicles: Body['vehicle'][];
  tau: number;
  F: (typeof FACTORS)[Display];
  unitL: string;
  unitT: string;
  label: string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const ok = bodies.filter((b): b is SolvedBody => !!b);
  const xs = ok.flatMap((b) => [b.x0, ...b.segments.map((s) => s.x0 + s.dir * s.s)]);
  let lo = Math.min(0, ...xs);
  let hi = Math.max(1, ...xs);
  const step = niceStep((hi - lo) / F.L, W < 420 ? 4 : 7) * F.L;
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const L = 24;
  const R = W - 24;
  const px = (x: number) => L + ((x - lo) / (hi - lo || 1)) * (R - L);
  const laneY = (i: number) => 70 + i * 34;
  const H = laneY(Math.max(1, ok.length) - 1) + 56;
  const marks: number[] = [];
  for (let x = lo; x <= hi + step * 1e-9; x += step) marks.push(x);
  const first = bodies[0];
  // Flags where the first body starts, ends each segment and finishes; a stop puts two times on
  // one flag («100–160 с»).
  const flags: { x: number; label: string; edge: boolean }[] = [];
  if (first) {
    const times = [first.segments[0]?.t0 ?? first.start, ...first.segments.map((s) => s.t0 + s.t)];
    times.forEach((t, i) => {
      const x = i === 0 ? first.x0 : bodyPositionAt(first, t);
      const label = fmtNum(t / F.T, 2);
      const edge = i === 0 || i === times.length - 1;
      const prev = flags[flags.length - 1];
      if (prev && Math.abs(px(prev.x) - px(x)) < 1) {
        prev.label = `${prev.label.split('–')[0]}–${label}`;
        prev.edge ||= edge;
      } else flags.push({ x, label, edge });
    });
    for (const f of flags) f.label = `${f.label} ${unitT}`;
  }
  return (
    <div ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={label}
        className="w-full"
        data-testid="road"
      >
        <rect
          x={L - 8}
          y={laneY(0) - 4}
          width={R - L + 16}
          height={laneY(Math.max(1, ok.length) - 1) - laneY(0) + 12}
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
              {fmtNum(m / F.L, 3)}
            </text>
          </g>
        ))}
        <text x={R} y={H - 1} textAnchor="end" className="fill-text-muted text-[10px]">
          {`x, ${unitL}`}
        </text>
        {flags.map((f, i) => {
          const right = px(f.x) > R - 60;
          return (
            <g key={i} transform={`translate(${px(f.x)} ${laneY(0) - 4})`}>
              <line x1={0} y1={0} x2={0} y2={-34} className="stroke-text-muted" />
              <path
                d="M0 -34 L12 -29 L0 -24 Z"
                className={f.edge ? 'fill-accent' : 'fill-text-muted'}
              />
              <text
                x={right ? -2 : 2}
                y={-38}
                textAnchor={right ? 'end' : 'start'}
                className="font-num fill-text-muted text-[10px]"
              >
                {f.label}
              </text>
            </g>
          );
        })}
        {bodies.map((b, i) =>
          b ? (
            <g
              key={i}
              transform={`translate(${px(bodyPositionAt(b, tau))} ${laneY(i) + 4})`}
              data-testid={`body-${i}`}
            >
              <Vehicle kind={vehicles[i] ?? 'car'} lane={i} />
            </g>
          ) : null,
        )}
      </svg>
    </div>
  );
}

function SegmentRow({
  seg,
  k,
  F,
  units,
  onChange,
  onRemove,
  canRemove,
  t,
  goal,
}: {
  seg: Segment;
  k: number;
  F: (typeof FACTORS)[Display];
  units: { l: string; v: string; t: string };
  onChange: (s: Segment) => void;
  onRemove: () => void;
  canRemove: boolean;
  t: ReturnType<typeof useTranslations<'labs.kit.averageSpeed'>>;
  goal: boolean;
}) {
  const set = (key: 's' | 'v' | 't', v: number | undefined, f: number) => {
    const next: Segment = { ...seg };
    if (v === undefined) delete next[key];
    else next[key] = v * f;
    onChange(next);
  };
  const stop = seg.v === 0;
  return (
    <li
      className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2"
      data-testid={`segment-${k}`}
    >
      <span className="font-num min-w-6 self-center text-sm font-semibold">{k + 1}</span>
      {stop ? null : (
        <NumField
          label={t('s')}
          unit={units.l}
          value={seg.s === undefined ? undefined : seg.s / F.L}
          onChange={(v) => set('s', v, F.L)}
          max={LENGTH_MAX / F.L}
          testId={`seg-${k}-s`}
        />
      )}
      <NumField
        label={goal ? t('vGoal') : t('v')}
        unit={units.v}
        value={seg.v === undefined ? undefined : seg.v / F.V}
        onChange={(v) => set('v', v, F.V)}
        max={SPEED_MAX / F.V}
        testId={`seg-${k}-v`}
      />
      <NumField
        label={t('t')}
        unit={units.t}
        value={seg.t === undefined ? undefined : seg.t / F.T}
        onChange={(v) => set('t', v, F.T)}
        max={TIME_MAX / F.T}
        testId={`seg-${k}-t`}
      />
      {stop ? (
        <span className="self-center text-xs text-text-muted">{t('stop')}</span>
      ) : (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          aria-pressed={seg.dir === -1}
          onClick={() => onChange({ ...seg, dir: seg.dir === 1 ? -1 : 1 })}
        >
          {seg.dir === 1 ? t('forward') : t('back')}
        </Button>
      )}
      {canRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11"
          onClick={onRemove}
          aria-label={t('removeSegment', { k: k + 1 })}
        >
          {'✕'}
        </Button>
      ) : null}
    </li>
  );
}

/** Ф-01 «Средняя скорость и равномерное движение» (lab specification, ADR-0017). */
export default function AverageSpeedLab(props: KitViewProps<AverageSpeedState>) {
  const t = useTranslations('labs.kit.averageSpeed');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={averageSpeed}
      {...props}
      render={({ state, setState, solution, hidden, conceal }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
          hidden={hidden}
          conceal={conceal}
          blocked={solution.issues.some((i) => i.kind === 'impossible')}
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
  blocked,
  t,
  k,
}: {
  state: AverageSpeedState;
  setState: (s: AverageSpeedState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  blocked: boolean;
  t: ReturnType<typeof useTranslations<'labs.kit.averageSpeed'>>;
  k: ReturnType<typeof useTranslations<'labs.kit'>>;
}) {
  const F = FACTORS[state.display];
  const u = {
    l: k(`units.${F.l}` as 'units.m'),
    v: k(`units.${F.v}` as 'units.m'),
    t: k(`units.${F.t}` as 'units.m'),
  };
  const solved = useMemo(() => state.bodies.map((b, i) => solveBody(b, i, [])), [state]);
  const duration = blocked ? 0 : Math.max(0, ...solved.map((b) => b?.end ?? 0));
  const [speed, setSpeed] = useState(1);
  // A trip takes minutes or hours: the animation lasts ≈ 8 s at ×1 whatever the scale.
  const scale = duration > 0 ? duration / 8 : 1;
  const time = useModelTime(duration / scale, 'end', speed);
  const tau = time.tau * scale;
  useEffect(() => time.restart(duration / scale), [duration]); // eslint-disable-line react-hooks/exhaustive-deps

  const b0 = solved[0] ?? null;
  const setBody = (i: number, body: Body) =>
    setState({ ...state, bodies: state.bodies.map((b, j) => (j === i ? body : b)) });
  const body = state.bodies[0]!;
  const addSegment = (seg: Segment) => setBody(0, { ...body, segments: [...body.segments, seg] });

  const stopwatch = readInstrument(INSTRUMENTS.stopwatch, tau / F.T);
  const tape = readInstrument(
    { ...INSTRUMENTS.ruler, ranges: [{ max: LENGTH_MAX / F.L, division: 0.001 }] },
    b0 ? bodyPathAt(b0, tau) / F.L : 0,
  );
  const vMax = Math.max(1, ...(b0?.segments.map((s) => s.v / F.V) ?? [1]));
  const dialMax = niceStep(vMax * 1.2, 1) * Math.ceil((vMax * 1.2) / niceStep(vMax * 1.2, 1));
  const speedo = readInstrument(
    {
      kind: 'stopwatch',
      unit: 'm/s',
      ranges: [{ max: dialMax, division: state.display === 'kmh' ? 1 : 0.1 }],
    },
    b0 ? bodySpeedAt(b0, tau) / F.V : 0,
  );

  const series = (f: (b: SolvedBody, t: number) => number, b: SolvedBody, conv: number) => {
    const ts = [b.start, ...b.segments.map((s) => s.t0 + s.t)];
    return ts.map((x) => ({ x: x / F.T, y: f(b, x) / conv }));
  };
  const xMax = duration / F.T || 1;
  const xLines = solved.map((b) => (b ? series(bodyPositionAt, b, F.L) : []));
  const allX = xLines.flat().map((p) => p.y);
  const vSteps = b0
    ? b0.segments.flatMap((s) => [
        { x: s.t0 / F.T, y: s.v / F.V },
        { x: (s.t0 + s.t) / F.T, y: s.v / F.V },
      ])
    : [];
  const vAvg = values.vAvg;
  const readout = (key: string, conv: number, unit: string, digits = 2) =>
    conceal(key)
      ? '?'
      : values[key] === undefined
        ? '—'
        : `${fmtNum(values[key]! / conv, digits)} ${unit}`;
  const probe = {
    tangent: k('chart.tangent'),
    area: k('chart.area'),
    slope: k('chart.slope'),
    areaValue: k('chart.areaValue'),
  };

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <Road
            bodies={solved}
            vehicles={state.bodies.map((b) => b.vehicle)}
            tau={tau}
            F={F}
            unitL={u.l}
            unitT={u.t}
            label={t('roadLabel')}
          />
          <LabSpeed
            speed={speed}
            onSpeed={setSpeed}
            running={time.running}
            onToggle={() => (time.running ? time.stop() : time.run())}
            labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div
              className="rounded-md border border-border bg-surface-muted p-3 text-center"
              data-testid="stopwatch"
            >
              <div className="text-xs text-text-muted">{t('stopwatch')}</div>
              <div className="font-num text-2xl font-semibold tabular-nums">
                {fmtNum(stopwatch.shown, 2)} {u.t}
              </div>
            </div>
            <div
              className="rounded-md border border-border bg-surface-muted p-3 text-center"
              data-testid="tape"
            >
              <div className="text-xs text-text-muted">{t('tape')}</div>
              <div className="font-num text-2xl font-semibold tabular-nums">
                {fmtNum(tape.shown, 3)} {u.l}
              </div>
            </div>
            <InstrumentDial
              name={t('speedometer')}
              symbol="v"
              unit={u.v}
              max={dialMax}
              reading={speedo}
              digits={1}
              labels={{
                overflow: k('instrument.overflow'),
                burnt: k('instrument.burnt'),
                reversed: k('instrument.reversed'),
                range: k('instrument.range'),
              }}
            />
          </div>
        </section>
      }
      panel={
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="as-params">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="as-params" className="text-sm font-semibold">
                {t('segments')}
              </h2>
              <div
                role="radiogroup"
                aria-label={t('units')}
                className="inline-flex rounded-md border border-border p-0.5"
              >
                {(['si', 'kmh'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={state.display === d}
                    onClick={() => setState({ ...state, display: d })}
                    className={`min-h-11 rounded px-3 text-sm ${state.display === d ? 'bg-accent text-accent-contrast' : 'text-text-muted'}`}
                  >
                    {t(`display.${d}`)}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              {t('vehicle')}
              <select
                className="min-h-11 rounded-md border border-border bg-bg px-2"
                value={body.vehicle}
                onChange={(e) =>
                  setBody(0, { ...body, vehicle: e.target.value as Body['vehicle'] })
                }
              >
                {VEHICLES.map((v) => (
                  <option key={v} value={v}>
                    {t(`vehicles.${v}`)}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-xs text-text-muted">{t('anyTwo')}</p>
            <ol className="flex flex-col gap-2">
              {body.segments.map((seg, i) => (
                <SegmentRow
                  key={i}
                  seg={seg}
                  k={i}
                  F={F}
                  units={u}
                  t={t}
                  goal={body.goal !== undefined && i === body.segments.length - 1}
                  onChange={(s) =>
                    setBody(0, {
                      ...body,
                      segments: body.segments.map((x, j) => (j === i ? s : x)),
                    })
                  }
                  onRemove={() =>
                    setBody(0, { ...body, segments: body.segments.filter((_, j) => j !== i) })
                  }
                  canRemove={body.segments.length > 1}
                />
              ))}
            </ol>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                onClick={() => addSegment({ dir: 1, s: 100 * F.L, v: 10 * F.V })}
                disabled={body.segments.length >= 12}
                data-testid="add-segment"
              >
                {t('addSegment')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                onClick={() => addSegment({ dir: 1, v: 0, t: 60 })}
                disabled={body.segments.length >= 12}
              >
                {t('addStop')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                onClick={() => addSegment({ dir: -1, s: 50 * F.L, v: 10 * F.V })}
                disabled={body.segments.length >= 12}
              >
                {t('addTurn')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                disabled={state.bodies.length >= 6}
                onClick={() =>
                  setState({
                    ...state,
                    bodies: [
                      ...state.bodies,
                      {
                        vehicle: 'car',
                        x0: 0,
                        start: 0,
                        segments: [{ dir: 1, v: 15 * F.V, t: 60 * F.T }],
                      },
                    ],
                  })
                }
                data-testid="add-body"
              >
                {t('addBody')}
              </Button>
            </div>
            {state.bodies.slice(1).map((b, j) => {
              const i = j + 1;
              const seg = b.segments[0]!;
              return (
                <fieldset
                  key={i}
                  className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2"
                >
                  <legend className="px-1 text-sm font-semibold">{t('body', { n: i + 1 })}</legend>
                  <NumField
                    label={t('x0')}
                    unit={u.l}
                    value={b.x0 / F.L}
                    min={-LENGTH_MAX / F.L}
                    max={LENGTH_MAX / F.L}
                    allowEmpty={false}
                    onChange={(v) => setBody(i, { ...b, x0: (v ?? 0) * F.L })}
                  />
                  <NumField
                    label={t('start')}
                    unit={u.t}
                    value={b.start / F.T}
                    max={TIME_MAX / F.T}
                    allowEmpty={false}
                    onChange={(v) => setBody(i, { ...b, start: (v ?? 0) * F.T })}
                  />
                  <NumField
                    label={t('v')}
                    unit={u.v}
                    value={seg.v === undefined ? undefined : seg.v / F.V}
                    max={SPEED_MAX / F.V}
                    onChange={(v) =>
                      setBody(i, {
                        ...b,
                        segments: [
                          { ...seg, ...(v === undefined ? { v: undefined } : { v: v * F.V }) },
                        ],
                      })
                    }
                  />
                  <NumField
                    label={t('t')}
                    unit={u.t}
                    value={seg.t === undefined ? undefined : seg.t / F.T}
                    max={TIME_MAX / F.T}
                    onChange={(v) =>
                      setBody(i, {
                        ...b,
                        segments: [
                          { dir: seg.dir, v: seg.v, ...(v === undefined ? {} : { t: v * F.T }) },
                        ],
                      })
                    }
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11"
                    aria-pressed={seg.dir === -1}
                    onClick={() =>
                      setBody(i, { ...b, segments: [{ ...seg, dir: seg.dir === 1 ? -1 : 1 }] })
                    }
                  >
                    {seg.dir === 1 ? t('forward') : t('back')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    onClick={() =>
                      setState({ ...state, bodies: state.bodies.filter((_, q) => q !== i) })
                    }
                    aria-label={t('removeBody', { n: i + 1 })}
                  >
                    {'✕'}
                  </Button>
                </fieldset>
              );
            })}
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section aria-labelledby="as-results">
              <h2 id="as-results" className="text-sm font-semibold">
                {t('results')}
              </h2>
              <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-live="polite">
                {(
                  [
                    ['path', t('path'), F.L, u.l],
                    ['displacement', t('displacement'), F.L, u.l],
                    ['time', t('time'), F.T, u.t],
                    ['vAvg', t('vAvg'), F.V, u.v],
                    ...(values.vGoal !== undefined || hidden === 'vGoal'
                      ? [['vGoal', t('vGoal'), F.V, u.v] as const]
                      : []),
                    ...(state.bodies.length > 1
                      ? ([
                          ['meetTime', t('meetTime'), F.T, u.t],
                          ['meetX', t('meetX'), F.L, u.l],
                        ] as const)
                      : []),
                  ] as const
                ).map(([key, label, conv, unit]) => (
                  <div
                    key={key}
                    className="rounded-md border border-border bg-surface-muted px-3 py-2"
                    data-testid={`readout-${key}`}
                  >
                    <dt className="text-xs text-text-muted">{label}</dt>
                    <dd className="font-num text-lg font-semibold tabular-nums">
                      {readout(key, conv, unit)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </LabCard>
          {b0 && !blocked ? (
            <LabCard>
              <section className="grid gap-6 lg:grid-cols-3">
                <GameChart
                  title={t('chartX')}
                  xLabel={`t, ${u.t}`}
                  yLabel={`x, ${u.l}`}
                  series={xLines[0] ?? []}
                  more={xLines.slice(1).map((pts, i) => ({
                    points: pts,
                    tone: i === 0 ? 'info' : 'success',
                    label: t('body', { n: i + 2 }),
                  }))}
                  label={state.bodies.length > 1 ? t('body', { n: 1 }) : undefined}
                  xMax={xMax}
                  yMax={Math.max(1e-9, ...allX)}
                  yMin={Math.min(0, ...allX)}
                  marker={{ x: tau / F.T, y: bodyPositionAt(b0, tau) / F.L }}
                  description={t('chartXText')}
                  probe={probe}
                />
                <GameChart
                  title={t('chartS')}
                  xLabel={`t, ${u.t}`}
                  yLabel={`s, ${u.l}`}
                  series={series(bodyPathAt, b0, F.L)}
                  xMax={xMax}
                  yMax={Math.max(1e-9, b0.path / F.L)}
                  marker={{ x: tau / F.T, y: bodyPathAt(b0, tau) / F.L }}
                  description={t('chartSText')}
                  probe={probe}
                />
                <GameChart
                  title={t('chartV')}
                  xLabel={`t, ${u.t}`}
                  yLabel={`v, ${u.v}`}
                  series={vSteps}
                  more={
                    vAvg !== undefined && !conceal('vAvg')
                      ? [
                          {
                            points: [
                              { x: b0.start / F.T, y: vAvg / F.V },
                              { x: b0.end / F.T, y: vAvg / F.V },
                            ],
                            tone: 'muted',
                            label: t('vAvgLine'),
                          },
                        ]
                      : undefined
                  }
                  label={t('vLine')}
                  xMax={xMax}
                  yMax={Math.max(1e-9, vMax)}
                  description={t('chartVText')}
                  probe={probe}
                />
              </section>
            </LabCard>
          ) : null}
        </LabCards>
      }
    >
      {b0 ? (
        <LabTable
          caption={t('table')}
          header={['№', `s, ${u.l}`, `v, ${u.v}`, `t, ${u.t}`, `t₀, ${u.t}`]}
          rows={b0.segments.map((s, i) => [i + 1, s.s / F.L, s.v / F.V, s.t / F.T, s.t0 / F.T])}
          csv={() =>
            toCsv(
              ['№', `s, ${u.l}`, `v, ${u.v}`, `t, ${u.t}`, `t0, ${u.t}`],
              b0.segments.map((s, i) => [i + 1, s.s / F.L, s.v / F.V, s.t / F.T, s.t0 / F.T]),
            )
          }
          fileName="average-speed.csv"
          labels={{ download: k('table.download'), empty: k('table.empty') }}
        />
      ) : null}
    </KitStage>
  );
}
