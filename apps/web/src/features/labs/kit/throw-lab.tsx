'use client';

import {
  THROW_G,
  THROW_H_MAX,
  THROW_LIMITS,
  THROW_T_MAX,
  THROW_V_MAX,
  THROW_X_MAX,
  flight,
  throwLab,
  type Flight,
  type ThrowBody,
  type ThrowState,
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

type T = ReturnType<typeof useTranslations<'labs.kit.throw'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

const TONE = [
  { stroke: 'stroke-accent', fill: 'fill-accent', dot: 'fill-accent/60' },
  { stroke: 'stroke-info', fill: 'fill-info', dot: 'fill-info/60' },
] as const;
const TIME_ASKS = ['tFlight', 'tUp', 'tMarkUp', 'tMarkDown', 'meetTime', 'dtLand'];
const X_ASKS = ['L', 'xAt', 'sN', 'sLast', 'gap'];
const Y_ASKS = ['H', 'rise', 'yAt', 'meetY', 'h', 'sN', 'sLast', 'gap'];
const SPEED_ASKS = ['vEnd', 'vTop', 'vx', 'vy0', 'vAt', 'vyAt', 'vMark', 'v0'];
const ANGLE_ASKS = ['impactAngle'];

/** Ф-03 «Свободное падение и бросок тела» (lab specification, ADR-0017). */
export default function ThrowLab(props: KitViewProps<ThrowState>) {
  const t = useTranslations('labs.kit.throw');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={throwLab}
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

/** Highest point of a flight (for the frame of the scene). */
function topOf(f: Flight, h: number, g: number): number {
  const u = f.vy > 0 ? Math.min(f.vy / g, f.tEnd - f.t0) : 0;
  return h + f.vy * u - (g * u * u) / 2;
}

function Field({
  state,
  flights,
  tau,
  hideTicks,
  hideStrobe,
  showVector,
  unitM,
  label,
}: {
  state: ThrowState;
  flights: Flight[];
  tau: number;
  hideTicks: boolean;
  hideStrobe: boolean;
  showVector: boolean;
  unitM: string;
  label: string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const g = state.g;
  const xs = [1, ...flights.map((f) => f.x(f.tEnd))];
  const ys = [1, ...flights.map((f, i) => topOf(f, state.bodies[i]!.h, g))];
  if (state.target) {
    xs.push(state.target.x + state.target.r);
    ys.push(state.target.y + state.target.r);
  }
  if (state.wall) {
    xs.push(state.wall.x + 1);
    ys.push(state.wall.height);
  }
  const step = niceStep(Math.max(...xs, ...ys), W < 420 ? 4 : 6);
  const xMax = Math.ceil((Math.max(...xs) * 1.05) / step) * step;
  const yMax = Math.ceil((Math.max(...ys) * 1.1) / step) * step;
  const padL = 58;
  const padR = 14;
  const padT = 24;
  const padB = 30;
  // Equal scale on both axes: the angles on the screen are the true angles of the throw.
  const kx = (W - padL - padR) / xMax;
  const Hpx = Math.min(440, Math.max(200, yMax * kx + padT + padB));
  const k = Math.min(kx, (Hpx - padT - padB) / yMax);
  const X = (x: number) => padL + x * k;
  const Y = (y: number) => Hpx - padB - y * k;
  const gx: number[] = [];
  for (let x = 0; x <= xMax + 1e-9; x += step) gx.push(x);
  const gy: number[] = [];
  for (let y = 0; y <= (Hpx - padT - padB) / k + 1e-9; y += step) gy.push(y);
  const h0 = state.bodies[0]!.h;
  const vMax = Math.max(1, ...state.bodies.map((b) => b.v0));
  const arrow = (0.18 * Math.min(xMax, yMax)) / vMax;

  return (
    <div ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${Hpx}`}
        role="img"
        aria-label={label}
        className="w-full"
        data-testid="throw-field"
      >
        <defs>
          <marker
            id="throw-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M0 0 L10 5 L0 10 z" className="fill-text" />
          </marker>
        </defs>
        {gx.map((x) => (
          <line
            key={`gx${x}`}
            x1={X(x)}
            x2={X(x)}
            y1={padT}
            y2={Y(0)}
            className="stroke-border"
            strokeWidth={0.5}
          />
        ))}
        {gy.map((y) => (
          <line
            key={`gy${y}`}
            x1={padL}
            x2={W - padR}
            y1={Y(y)}
            y2={Y(y)}
            className="stroke-border"
            strokeWidth={0.5}
          />
        ))}
        {hideTicks
          ? null
          : gx.map((x) => (
              <text
                key={`tx${x}`}
                x={X(x)}
                y={Hpx - 12}
                textAnchor="middle"
                className="font-num fill-text-muted text-[10px]"
              >
                {fmtNum(x, 3)}
              </text>
            ))}
        {hideTicks
          ? null
          : gy.map((y) => (
              <text
                key={`ty${y}`}
                x={padL - 20}
                y={Y(y) + 3}
                textAnchor="end"
                className="font-num fill-text-muted text-[10px]"
              >
                {fmtNum(y, 3)}
              </text>
            ))}
        <text x={W - padR} y={Hpx - 1} textAnchor="end" className="fill-text-muted text-[10px]">
          {`x, ${unitM}`}
        </text>
        <text x={padL - 20} y={padT - 12} textAnchor="end" className="fill-text-muted text-[10px]">
          {`y, ${unitM}`}
        </text>
        <rect
          x={padL - 30}
          y={Y(0)}
          width={W - padL - padR + 30}
          height={6}
          className="fill-success/40"
        />
        {h0 > 0 ? (
          <rect
            x={X(0) - 16}
            y={Y(h0)}
            width={16}
            height={Y(0) - Y(h0)}
            className="fill-surface-muted stroke-text-muted"
            data-testid="throw-tower"
          />
        ) : null}
        {state.wall ? (
          <rect
            x={X(state.wall.x) - 3}
            y={Y(state.wall.height)}
            width={6}
            height={Y(0) - Y(state.wall.height)}
            className="fill-text-muted"
            data-testid="throw-wall"
          />
        ) : null}
        {state.target ? (
          <g data-testid="throw-target">
            <circle
              cx={X(state.target.x)}
              cy={Y(state.target.y)}
              r={Math.max(4, state.target.r * k)}
              className="fill-danger/20 stroke-danger"
            />
            <circle cx={X(state.target.x)} cy={Y(state.target.y)} r={2} className="fill-danger" />
          </g>
        ) : null}
        {flights.map((f, i) => {
          const tone = TONE[i % 2]!;
          const N = 120;
          const pts = Array.from({ length: N + 1 }, (_, j) => {
            const tt = f.t0 + ((f.tEnd - f.t0) * j) / N;
            return `${X(f.x(tt))},${Y(f.y(tt))}`;
          }).join(' ');
          const marks: number[] = [];
          if (!hideStrobe)
            for (
              let tt = f.t0;
              tt <= Math.min(tau, f.tEnd) + 1e-9 && marks.length < 200;
              tt += state.strobe
            )
              marks.push(tt);
          const bx = X(f.x(tau));
          const by = Y(f.y(tau));
          const vx = f.vxAt(tau);
          const vy = f.vyAt(tau);
          return (
            <g key={i} data-testid={`throw-body-${i}`}>
              <polyline
                points={pts}
                fill="none"
                className={tone.stroke}
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              {marks.map((tt) => (
                <circle key={tt} cx={X(f.x(tt))} cy={Y(f.y(tt))} r={2.5} className={tone.dot} />
              ))}
              {showVector && i === 0 && (vx !== 0 || vy !== 0) ? (
                <g data-testid="throw-vector">
                  <line
                    x1={bx}
                    y1={by}
                    x2={bx + vx * arrow * k}
                    y2={by}
                    className="stroke-text-muted"
                    strokeDasharray="3 2"
                    markerEnd="url(#throw-arrow)"
                  />
                  <line
                    x1={bx}
                    y1={by}
                    x2={bx}
                    y2={by - vy * arrow * k}
                    className="stroke-text-muted"
                    strokeDasharray="3 2"
                    markerEnd="url(#throw-arrow)"
                  />
                  <line
                    x1={bx}
                    y1={by}
                    x2={bx + vx * arrow * k}
                    y2={by - vy * arrow * k}
                    className="stroke-text"
                    strokeWidth={1.5}
                    markerEnd="url(#throw-arrow)"
                  />
                </g>
              ) : null}
              <circle
                cx={bx}
                cy={by}
                r={6}
                className={`${tone.fill} stroke-surface`}
                strokeWidth={1.5}
              />
            </g>
          );
        })}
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
  state: ThrowState;
  setState: (s: ThrowState) => void;
  values: Record<string, number>;
  blocked: boolean;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
  k: K;
}) {
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const set = (p: Partial<ThrowState>) => setState({ ...state, ...p });
  const setBody = (i: number, p: Partial<ThrowBody>) =>
    set({ bodies: state.bodies.map((b, j) => (j === i ? { ...b, ...p } : b)) });

  const flights = useMemo(() => state.bodies.map((_, i) => flight(state, i)), [state]);
  const f0 = flights[0]!;
  const tMax = Math.max(0.1, ...flights.map((f) => f.tEnd));
  const play = Math.min(8, Math.max(2, tMax));
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(play, 'end', speed);
  const key = JSON.stringify(state);
  useEffect(() => time.restart(play), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const tau = blocked ? 0 : (time.tau * tMax) / play;

  const is = (list: string[]) => hidden !== null && list.includes(hidden);
  const hideTime = is(TIME_ASKS);
  const hideX = is(X_ASKS);
  const hideY = is(Y_ASKS);
  const hideV = is(SPEED_ASKS);
  const hideAngle = is(ANGLE_ASKS);
  // In task mode a result is hidden if it is the asked value, has its dimension (all times, all
  // lengths, …) or simply equals it: at h = 0 the rise is the greatest height (`concealer`).
  const hid = conceal;
  const any = (names: string[]) => names.some(hid);
  const show = (name: string, unit: string, digits = 3) =>
    hid(name) ? '?' : values[name] === undefined ? '—' : `${fmtNum(values[name]!, digits)} ${unit}`;

  const gOptions = [...THROW_G] as number[];
  if (!gOptions.includes(state.g)) gOptions.push(state.g);
  const gLabel = (g: number) => {
    const i = THROW_G.indexOf(g as (typeof THROW_G)[number]);
    const where = i === 3 ? t('planets.moon') : i === 4 ? t('planets.mars') : t('planets.earth');
    return `${where}: ${fmtNum(g, 3)} ${u('mps2')}`;
  };

  // Each line runs over its own flight: after the landing the body rests and the chart stops.
  const N = 120;
  const line = (fn: (f: Flight, x: number) => number) =>
    flights.map((f) =>
      Array.from({ length: N + 1 }, (_, i) => {
        const x = f.t0 + ((f.tEnd - f.t0) * i) / N;
        return { x, y: fn(f, Math.min(x, f.tEnd - 1e-9)) };
      }),
    );
  const xLines = line((f, x) => f.x(x));
  const yLines = line((f, x) => f.y(x));
  const vxLines = line((f, x) => f.vxAt(x));
  const vyLines = line((f, x) => f.vyAt(x));
  const probe = {
    tangent: k('chart.tangent'),
    area: k('chart.area'),
    slope: k('chart.slope'),
    areaValue: k('chart.areaValue'),
  };
  const chart = (
    title: string,
    yLabel: string,
    lines: { x: number; y: number }[][],
    text: string,
    marker: number,
  ) => {
    const all = lines.flat().map((p) => p.y);
    return (
      <GameChart
        title={title}
        xLabel={`t, ${u('s')}`}
        yLabel={yLabel}
        series={lines[0]!}
        more={lines
          .slice(1)
          .map((points) => ({ points, tone: 'info' as const, label: t('body2') }))}
        label={lines.length > 1 ? t('body1') : undefined}
        xMax={tMax}
        yMax={Math.max(1e-9, ...all)}
        yMin={Math.min(0, ...all)}
        marker={{ x: Math.min(tau, f0.tEnd), y: marker }}
        description={text}
        probe={probe}
      />
    );
  };

  const body = (i: number) => {
    const b = state.bodies[i]!;
    return (
      <div className="flex flex-wrap items-end gap-2" data-testid={`throw-body-input-${i}`}>
        {i === 0 && hidden === 'v0' ? (
          <Readout label={t('v0')} testId="throw-v0-hidden">
            ?
          </Readout>
        ) : (
          <NumField
            label={t('v0')}
            unit={u('mps')}
            value={Math.round(b.v0 * 1000) / 1000}
            min={0}
            max={THROW_V_MAX}
            allowEmpty={false}
            onChange={(v) => v !== undefined && setBody(i, { v0: v })}
            testId={`throw-v0-${i}`}
          />
        )}
        <NumField
          label={t('angle')}
          unit={u('deg')}
          value={Math.round(b.angle * 100) / 100}
          min={-90}
          max={90}
          allowEmpty={false}
          onChange={(v) => v !== undefined && setBody(i, { angle: v })}
          testId={`throw-angle-${i}`}
        />
        {i === 0 && hidden === 'h' ? (
          <Readout label={t('h')} testId="throw-h-hidden">
            ?
          </Readout>
        ) : (
          <NumField
            label={t('h')}
            unit={u('m')}
            value={Math.round(b.h * 1000) / 1000}
            min={0}
            max={THROW_H_MAX}
            allowEmpty={false}
            onChange={(v) => v !== undefined && setBody(i, { h: v })}
            testId={`throw-h-${i}`}
          />
        )}
        {i > 0 ? (
          <>
            <NumField
              label={t('delay')}
              unit={u('s')}
              value={b.delay}
              min={0}
              max={60}
              allowEmpty={false}
              onChange={(v) => v !== undefined && setBody(i, { delay: v })}
              testId={`throw-delay-${i}`}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11"
              onClick={() => set({ bodies: state.bodies.slice(0, 1) })}
              data-testid="throw-remove-body"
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
          <Field
            state={state}
            flights={blocked ? [] : flights}
            tau={tau}
            hideTicks={hideX || hideY}
            hideStrobe={hideTime}
            showVector={!hideV && !hideAngle}
            unitM={u('m')}
            label={t('fieldLabel')}
          />
          <LabSpeed
            speed={speed}
            onSpeed={setSpeed}
            running={time.running}
            onToggle={() => (time.running ? time.stop() : time.run())}
            labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Readout label={t('stopwatch')} testId="throw-stopwatch">
              {hideTime ? '?' : `${fmtNum(tau, 2)} ${u('s')}`}
            </Readout>
            <Readout label={t('tapeX')} testId="throw-tape-x">
              {hideX || blocked ? '?' : `${fmtNum(f0.x(tau), 2)} ${u('m')}`}
            </Readout>
            <Readout label={t('tapeY')} testId="throw-tape-y">
              {hideY || blocked ? '?' : `${fmtNum(f0.y(tau), 2)} ${u('m')}`}
            </Readout>
            <Readout label={t('vxy')} testId="throw-vxy">
              {hideV || blocked
                ? '?'
                : `${fmtNum(f0.vxAt(tau), 2)} · ${fmtNum(f0.vyAt(tau), 2)} ${u('mps')}`}
            </Readout>
            <Readout label={t('protractor')} testId="throw-protractor">
              {hideAngle || hideV || blocked
                ? '?'
                : f0.vxAt(tau) === 0 && f0.vyAt(tau) === 0
                  ? '—'
                  : `${fmtNum((Math.atan2(f0.vyAt(tau), f0.vxAt(tau)) * 180) / Math.PI, 1)} ${u('deg')}`}
            </Readout>
          </div>
        </section>
      }
      panel={
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="throw-setup">
            <h2 id="throw-setup" className="text-sm font-semibold">
              {t('setup')}
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              <Select
                label={t('g')}
                value={String(state.g)}
                options={gOptions.map((g) => ({ value: String(g), label: gLabel(g) }))}
                onChange={(v) => set({ g: Number(v) })}
                testId="throw-g"
              />
              <NumField
                label={t('strobe')}
                unit={u('s')}
                value={state.strobe}
                min={0.05}
                max={10}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ strobe: v })}
                testId="throw-strobe"
              />
            </div>
            {body(0)}
            {state.bodies[1] ? body(1) : null}
            <div className="flex flex-wrap items-end gap-2">
              {state.bodies.length < THROW_LIMITS.body ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  onClick={() =>
                    set({ bodies: [...state.bodies, { ...state.bodies[0]!, delay: 1 }] })
                  }
                  data-testid="throw-add-body"
                >
                  {t('addBody')}
                </Button>
              ) : null}
              {state.target ? (
                <>
                  <NumField
                    label={t('targetX')}
                    unit={u('m')}
                    value={state.target.x}
                    min={0.1}
                    max={THROW_X_MAX}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ target: { ...state.target!, x: v } })}
                    testId="throw-target-x"
                  />
                  <NumField
                    label={t('targetY')}
                    unit={u('m')}
                    value={state.target.y}
                    min={0}
                    max={THROW_X_MAX}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ target: { ...state.target!, y: v } })}
                    testId="throw-target-y"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    aria-label={t('removeTarget')}
                    onClick={() => set({ target: undefined })}
                  >
                    {'✕'}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  onClick={() => set({ target: { x: 30, y: 0, r: 1 } })}
                  data-testid="throw-add-target"
                >
                  {t('addTarget')}
                </Button>
              )}
              {state.wall ? (
                <>
                  <NumField
                    label={t('wallX')}
                    unit={u('m')}
                    value={state.wall.x}
                    min={0.1}
                    max={THROW_X_MAX}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ wall: { ...state.wall!, x: v } })}
                    testId="throw-wall-x"
                  />
                  <NumField
                    label={t('wallH')}
                    unit={u('m')}
                    value={state.wall.height}
                    min={0}
                    max={THROW_X_MAX}
                    allowEmpty={false}
                    onChange={(v) =>
                      v !== undefined && set({ wall: { ...state.wall!, height: v } })
                    }
                    testId="throw-wall-h"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    aria-label={t('removeWall')}
                    onClick={() => set({ wall: undefined })}
                  >
                    {'✕'}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  onClick={() => set({ wall: { x: 10, height: 5 } })}
                  data-testid="throw-add-wall"
                >
                  {t('addWall')}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <NumField
                label={t('probeT')}
                unit={u('s')}
                value={state.t}
                min={0}
                max={THROW_T_MAX}
                onChange={(v) => set({ t: v })}
                placeholder="—"
                testId="throw-t"
              />
              <NumField
                label={t('mark')}
                unit={u('m')}
                value={state.mark}
                min={0}
                max={THROW_X_MAX}
                onChange={(v) => set({ mark: v })}
                placeholder="—"
                testId="throw-mark"
              />
              <NumField
                label={t('n')}
                unit=""
                value={state.n}
                min={1}
                max={THROW_T_MAX}
                onChange={(v) =>
                  set({ n: v === undefined ? undefined : Math.max(1, Math.round(v)) })
                }
                placeholder="—"
                testId="throw-n"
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
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="throw-values">
                <Readout label={t('value.tFlight')} testId="readout-tFlight">
                  {show('tFlight', u('s'))}
                </Readout>
                <Readout label={t('value.L')} testId="readout-L">
                  {show('L', u('m'))}
                </Readout>
                <Readout label={t('value.H')} testId="readout-H">
                  {show('H', u('m'))}
                </Readout>
                <Readout label={t('value.vEnd')} testId="readout-vEnd">
                  {show('vEnd', u('mps'))}
                </Readout>
                {values.tUp !== undefined || any(['tUp', 'rise']) ? (
                  <Readout label={t('value.rise')} testId="readout-rise">
                    {any(['tUp', 'rise'])
                      ? '?'
                      : `${show('tUp', u('s'))} · ${show('rise', u('m'))}`}
                  </Readout>
                ) : null}
                {state.t !== undefined ? (
                  <Readout label={t('value.at', { t: fmtNum(state.t, 3) })} testId="readout-at">
                    {any(['xAt', 'yAt', 'vAt', 'vyAt'])
                      ? '?'
                      : `${show('xAt', u('m'))} · ${show('yAt', u('m'))} · ${show('vAt', u('mps'))}`}
                  </Readout>
                ) : null}
                {state.mark !== undefined ? (
                  <Readout
                    label={t('value.mark', { y: fmtNum(state.mark, 3) })}
                    testId="readout-mark"
                  >
                    {any(['tMarkUp', 'tMarkDown', 'vMark'])
                      ? '?'
                      : `${show('tMarkUp', u('s'))} · ${show('tMarkDown', u('s'))}`}
                  </Readout>
                ) : null}
                {state.n !== undefined ? (
                  <Readout label={t('value.sN', { n: state.n })} testId="readout-sN">
                    {show('sN', u('m'))}
                  </Readout>
                ) : null}
                {state.target ? (
                  <Readout label={t('value.aim')} testId="readout-aim">
                    {any(['aimLow', 'aimHigh'])
                      ? '?'
                      : `${show('aimLow', u('deg'), 2)} · ${show('aimHigh', u('deg'), 2)}`}
                  </Readout>
                ) : null}
                {state.bodies[1] ? (
                  <Readout label={t('value.meet')} testId="readout-meet">
                    {any(['meetTime', 'meetY', 'gap', 'dtLand'])
                      ? '?'
                      : `${show('meetTime', u('s'))} · ${show('meetY', u('m'))}`}
                  </Readout>
                ) : null}
              </div>
            </section>
          </LabCard>
          {hidden !== null || blocked ? null : (
            <LabCard>
              <section className="grid gap-6 lg:grid-cols-2">
                {chart(t('chartX'), `x, ${u('m')}`, xLines, t('chartXText'), f0.x(tau))}
                {chart(t('chartY'), `y, ${u('m')}`, yLines, t('chartYText'), f0.y(tau))}
                {chart(
                  t('chartVx'),
                  `v_x, ${u('mps')}`,
                  vxLines,
                  t('chartVxText'),
                  f0.vxAt(Math.min(tau, f0.tEnd - 1e-9)),
                )}
                {chart(
                  t('chartVy'),
                  `v_y, ${u('mps')}`,
                  vyLines,
                  t('chartVyText'),
                  f0.vyAt(Math.min(tau, f0.tEnd - 1e-9)),
                )}
              </section>
            </LabCard>
          )}
        </LabCards>
      }
    ></KitStage>
  );
}
