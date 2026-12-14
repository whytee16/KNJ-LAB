'use client';

import {
  TRIG_A_MAX,
  TRIG_ANGLE_MAX,
  TRIG_ENDS,
  TRIG_FNS,
  TRIG_K_MAX,
  TRIG_OPS,
  TRIG_SCENES,
  cosDeg,
  seriesBases,
  sinDeg,
  solveOn,
  trig,
  trigAt,
  wheelHeight,
  type TrigFn,
  type TrigState,
} from '@knj/algebra';
import { exactForm } from '@knj/geometry';
import { fmtNum, GameChart, LabSpeed, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Readout, Select } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.trig'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

const RAD = Math.PI / 180;
/** Readouts about the point P and about the equation (hidden by group in task mode). */
const POINT_ASKS = ['sin', 'cos', 'tg', 'ctg', 'rad', 'radPi', 'quarter', 'base'];
const EQ_ASKS = ['arc', 'nRoots', 'x1', 'xN', 'sumRoots', 'length', 'lengthPi', 'points', 'ints'];
const WHEEL_ASKS = ['h', 'hMax', 'hMin', 'tAbove', 'v'];
const SNAP = [0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330, 360];
const FN_TEXT: Record<TrigFn, string> = { sin: 'sin', cos: 'cos', tg: 'tg', ctg: 'ctg' };
const OP_TEXT = { eq: '=', gt: '>', ge: '≥', lt: '<', le: '≤' } as const;
const BR = { closed: ['[', ']'], open: ['(', ')'], leftOpen: ['(', ']'], rightOpen: ['[', ')'] };

/** 210 → «7π/6» or «210°». */
export function angleText(d: number, unit: 'deg' | 'rad'): string {
  if (unit === 'deg') return `${fmtNum(d, 2)}°`;
  if (Math.abs(d) < 1e-9) return '0';
  const e = exactForm(d / 180);
  if (!e || /[√π]/.test(e.text)) return fmtNum(d * RAD, 3);
  const m = /^(−?)(\d+)(?:\/(\d+))?$/.exec(e.text);
  if (!m) return fmtNum(d * RAD, 3);
  const [, sign, p, q] = m;
  const top = `${sign}${p === '1' ? '' : p}π`;
  return q ? `${top}/${q}` : top;
}

/** Value with its exact form when it is short: «0,866 = √3/2». */
function valueText(x: number): string {
  const e = exactForm(x);
  const shown = fmtNum(x, 3);
  return e && /[√/]/.test(e.text) && !e.text.includes('π') ? `${shown} = ${e.text}` : shown;
}

/** М-04 «Тригонометрическая окружность» (lab specification, ADR-0017, ADR-0019). */
export default function TrigLab(props: KitViewProps<TrigState>) {
  const t = useTranslations('labs.kit.trig');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      lab={trig}
      {...props}
      render={({ state, setState, solution, hidden, conceal }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
          hidden={hidden}
          conceal={conceal}
          t={t}
          k={k}
        />
      )}
    />
  );
}

/** A steady clock for the «Пуск» button: calls `tick(dt)` every frame while running. */
function useSpin(running: boolean, tick: (dt: number) => void) {
  const ref = useRef(tick);
  useEffect(() => {
    ref.current = tick;
  });
  useEffect(() => {
    if (!running) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      ref.current(Math.min(0.1, (now - last) / 1000));
      last = now;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [running]);
}

function Scene({
  state,
  setState,
  values,
  hidden,
  conceal,
  t,
  k,
}: {
  state: TrigState;
  setState: (s: TrigState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
  k: K;
}) {
  const set = (p: Partial<TrigState>) => setState({ ...state, ...p });
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(1);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  useSpin(running, (dt) => {
    const s = stateRef.current;
    if (s.scene === 'wheel') {
      setState({ ...s, t: Number(((s.t + dt * speed * 4) % s.T).toFixed(3)) });
    } else {
      const next = s.angle + dt * speed * 40;
      setState({ ...s, angle: Number((next > 360 ? next - 360 : next).toFixed(2)) });
    }
  });

  const hidePoint = hidden !== null && POINT_ASKS.includes(hidden);
  const hideEq = hidden !== null && EQ_ASKS.includes(hidden);
  const hideWheel = hidden !== null && WHEEL_ASKS.includes(hidden);
  const readout = (key: string, unit = '', digits = 3) =>
    conceal(key)
      ? '?'
      : values[key] === undefined
        ? '—'
        : unit === 'angle'
          ? angleText(values[key]!, state.unit)
          : unit === 'count'
            ? String(values[key])
            : unit
              ? `${fmtNum(values[key]!, digits)} ${unit}`
              : valueText(values[key]!);
  const set_ = solveOn(state);
  const eqText = `${FN_TEXT[state.fn]} ${state.k === 1 ? '' : state.k}x ${OP_TEXT[state.op]} ${fmtNum(state.a, 3)}`;
  const [lb, rb] = BR[state.ends];
  const segText = `${lb}${angleText(state.from, state.unit)}; ${angleText(state.to, state.unit)}${rb}`;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label={t('scene')}
            value={state.scene}
            options={TRIG_SCENES.map((s) => ({ value: s, label: t(`scenes.${s}`) }))}
            onChange={(scene) => set({ scene })}
            testId="trig-scene"
          />
          <Select
            label={t('unit')}
            value={state.unit}
            options={(['deg', 'rad'] as const).map((x) => ({ value: x, label: t(`units.${x}`) }))}
            onChange={(unit) => set({ unit })}
            testId="trig-unit"
          />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {state.scene === 'circle' ? (
            <Circle
              state={state}
              onAngle={(angle) => {
                setRunning(false);
                set({ angle });
              }}
              hidePoint={hidePoint}
              hideEq={hideEq}
              t={t}
            />
          ) : (
            <Wheel state={state} hide={hideWheel} t={t} />
          )}
          <Graph state={state} hideEq={hideEq} t={t} />
        </div>
        <LabSpeed
          speed={speed}
          onSpeed={setSpeed}
          running={running}
          onToggle={() => {
            // Reduced motion: one step instead of a spin.
            if (!running && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
              if (state.scene === 'wheel') set({ t: (state.t + state.T / 12) % state.T });
              else set({ angle: (state.angle + 30) % 360 });
              return;
            }
            setRunning(!running);
          }}
          labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
        />
        <p className="text-xs text-text-muted">{t('hint')}</p>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="trig-point">
        <h2 id="trig-point" className="text-sm font-semibold">
          {t('point')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <NumField
            label={t('angle')}
            unit="°"
            value={state.angle}
            min={-TRIG_ANGLE_MAX}
            max={TRIG_ANGLE_MAX}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ angle: v })}
            testId="trig-angle"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="trig-values">
          <Readout label={t('value.rad')} testId="readout-rad">
            {conceal('rad') || conceal('radPi') ? '?' : angleText(state.angle, 'rad')}
          </Readout>
          <Readout label={t('value.sin')} testId="readout-sin">
            {readout('sin')}
          </Readout>
          <Readout label={t('value.cos')} testId="readout-cos">
            {readout('cos')}
          </Readout>
          <Readout label={t('value.tg')} testId="readout-tg">
            {values.tg === undefined && !conceal('tg') ? t('undefined') : readout('tg')}
          </Readout>
          <Readout label={t('value.ctg')} testId="readout-ctg">
            {values.ctg === undefined && !conceal('ctg') ? t('undefined') : readout('ctg')}
          </Readout>
          <Readout label={t('value.quarter')} testId="readout-quarter">
            {conceal('quarter')
              ? '?'
              : values.quarter
                ? t('quarterN', { n: values.quarter })
                : t('onAxis')}
          </Readout>
          <Readout label={t('value.base')} testId="readout-base">
            {readout('base', 'angle')}
          </Readout>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="trig-eq">
        <h2 id="trig-eq" className="text-sm font-semibold">
          {t('equation')}
        </h2>
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label={t('fn')}
            value={state.fn}
            options={TRIG_FNS.map((f) => ({ value: f, label: FN_TEXT[f] }))}
            onChange={(fn) => set({ fn })}
            testId="trig-fn"
          />
          <Select
            label={t('op')}
            value={state.op}
            options={TRIG_OPS.map((o) => ({ value: o, label: OP_TEXT[o] }))}
            onChange={(op) => set({ op })}
            testId="trig-op"
          />
          <NumField
            label={t('a')}
            value={state.a}
            min={-TRIG_A_MAX}
            max={TRIG_A_MAX}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ a: v })}
            testId="trig-a"
          />
          <NumField
            label={t('k')}
            value={state.k}
            min={1}
            max={TRIG_K_MAX}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ k: Math.round(v) })}
            testId="trig-k"
          />
          <NumField
            label={t('from')}
            unit="°"
            value={state.from}
            min={-TRIG_ANGLE_MAX}
            max={TRIG_ANGLE_MAX}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ from: v })}
            testId="trig-from"
          />
          <NumField
            label={t('to')}
            unit="°"
            value={state.to}
            min={-TRIG_ANGLE_MAX}
            max={TRIG_ANGLE_MAX}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ to: v })}
            testId="trig-to"
          />
          <Select
            label={t('ends')}
            value={state.ends}
            options={TRIG_ENDS.map((e) => ({ value: e, label: t(`endsKind.${e}`) }))}
            onChange={(ends) => set({ ends })}
            testId="trig-ends"
          />
        </div>
        <p className="font-num text-base" data-testid="trig-eq-text">
          {`${eqText},  x ∈ ${segText}`}
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="trig-eq-values">
          <Readout
            label={t(`value.arc.${state.fn}`, { a: fmtNum(state.a, 3) })}
            testId="readout-arc"
          >
            {values.arc === undefined && !conceal('arc') ? t('noArc') : readout('arc', 'angle')}
          </Readout>
          {state.op === 'eq' ? (
            <>
              <Readout label={t('value.nRoots')} testId="readout-nRoots">
                {readout('nRoots', 'count')}
              </Readout>
              <Readout label={t('value.sumRoots')} testId="readout-sumRoots">
                {readout('sumRoots', 'angle')}
              </Readout>
              <div className="col-span-2">
                <Readout label={t('value.roots')} testId="readout-roots">
                  {hideEq
                    ? '?'
                    : set_.points.length
                      ? set_.points
                          .slice(0, 16)
                          .map((x) => angleText(x, state.unit))
                          .join('; ') + (set_.points.length > 16 ? '; …' : '')
                      : t('noRoots')}
                </Readout>
              </div>
            </>
          ) : (
            <>
              <Readout label={t('value.length')} testId="readout-length">
                {readout('length', 'angle')}
              </Readout>
              <Readout label={t('value.points')} testId="readout-points">
                {readout('points', 'count')}
              </Readout>
              <div className="col-span-2">
                <Readout label={t('value.set')} testId="readout-set">
                  {hideEq
                    ? '?'
                    : set_.intervals.length || set_.points.length
                      ? [
                          ...set_.intervals.map(
                            ([l, r]) =>
                              `[${angleText(l, state.unit)}; ${angleText(r, state.unit)}]`,
                          ),
                          ...set_.points.map((x) => `{${angleText(x, state.unit)}}`),
                        ].join(' ∪ ')
                      : t('noSolutions')}
                </Readout>
              </div>
            </>
          )}
          {state.unit === 'rad' ? (
            <Readout label={t('value.ints')} testId="readout-ints">
              {readout('ints', 'count')}
            </Readout>
          ) : null}
        </div>
      </section>

      {state.scene === 'wheel' ? (
        <section className="flex flex-col gap-3" aria-labelledby="trig-wheel">
          <h2 id="trig-wheel" className="text-sm font-semibold">
            {t('wheel')}
          </h2>
          <div className="flex flex-wrap gap-2">
            <NumField
              label={t('R')}
              unit={u('m')}
              value={state.R}
              min={1}
              max={100}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ R: v })}
              testId="trig-R"
            />
            <NumField
              label={t('H')}
              unit={u('m')}
              value={state.H}
              min={0}
              max={200}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ H: v })}
              testId="trig-H"
            />
            <NumField
              label={t('T')}
              unit={u('s')}
              value={state.T}
              min={5}
              max={3600}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ T: v })}
              testId="trig-T"
            />
            <NumField
              label={t('t')}
              unit={u('s')}
              value={state.t}
              min={0}
              max={36000}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ t: v })}
              testId="trig-t"
            />
            <NumField
              label={t('level')}
              unit={u('m')}
              value={state.level}
              min={0}
              max={300}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ level: v })}
              testId="trig-level"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="trig-wheel-values">
            <Readout label={t('value.h')} testId="readout-h">
              {readout('h', u('m'), 2)}
            </Readout>
            <Readout label={t('value.hMax')} testId="readout-hMax">
              {readout('hMax', u('m'), 2)}
            </Readout>
            <Readout label={t('value.hMin')} testId="readout-hMin">
              {readout('hMin', u('m'), 2)}
            </Readout>
            <Readout label={t('value.v')} testId="readout-v">
              {readout('v', u('mps'), 3)}
            </Readout>
            <Readout
              label={t('value.tAbove', { level: fmtNum(state.level, 2) })}
              testId="readout-tAbove"
            >
              {readout('tAbove', u('s'), 2)}
            </Readout>
          </div>
          {hideWheel ? null : (
            <GameChart
              title={t('chartH')}
              xLabel={`t, ${u('s')}`}
              yLabel={`h, ${u('m')}`}
              series={Array.from({ length: 121 }, (_, i) => {
                const x = (state.T * i) / 120;
                return { x, y: wheelHeight(state, x) };
              })}
              more={[
                {
                  points: [
                    { x: 0, y: state.level },
                    { x: state.T, y: state.level },
                  ],
                  tone: 'muted',
                  label: t('levelLine'),
                },
              ]}
              label="h(t)"
              xMax={state.T}
              yMax={Math.max(state.H + state.R, state.level) * 1.05}
              marker={{ x: state.t % state.T, y: wheelHeight(state, state.t) }}
              description={t('chartHText')}
            />
          )}
        </section>
      ) : null}
    </div>
  );
}

// ---------- the unit circle

function Circle({
  state,
  onAngle,
  hidePoint,
  hideEq,
  t,
}: {
  state: TrigState;
  onAngle: (deg: number) => void;
  hidePoint: boolean;
  hideEq: boolean;
  t: T;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(420);
  const H = 340;
  const r = Math.min(120, (W - 70) / 2.6);
  const cx = Math.max(r * 1.25 + 10, W / 2 - 20);
  const cy = H / 2;
  const X = (x: number) => cx + r * x;
  const Y = (y: number) => cy - r * y;
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState(false);
  const al = state.angle;
  const s = sinDeg(al);
  const c = cosDeg(al);
  const tg = trigAt('tg', al);
  const ctg = trigAt('ctg', al);
  const turns = Math.floor(al / 360);

  const angleFrom = (e: PointerEvent) => {
    const box = svg.current!.getBoundingClientRect();
    const scale = W / box.width;
    const x = (e.clientX - box.left) * scale - cx;
    const y = cy - (e.clientY - box.top) * scale;
    let d = (Math.atan2(y, x) / RAD + 360) % 360;
    const near = SNAP.find((v) => Math.abs(v - d) < 3);
    d = near ?? Math.round(d);
    if (d === 360) d = 0;
    // Keep the number of whole turns the student set.
    return turns * 360 + d;
  };

  // The equation line and its points on the circle.
  const { fn, a, op } = state;
  const reach = 1.35;
  const eqLine =
    fn === 'sin'
      ? Math.abs(a) <= reach
        ? [X(-reach), Y(a), X(reach), Y(a)]
        : null
      : fn === 'cos'
        ? Math.abs(a) <= reach
          ? [X(a), Y(-reach), X(a), Y(reach)]
          : null
        : fn === 'tg'
          ? (() => {
              const n = Math.hypot(1, a);
              return [X(-reach / n), Y((-reach * a) / n), X(reach / n), Y((reach * a) / n)];
            })()
          : (() => {
              const n = Math.hypot(a, 1);
              return [X((-reach * a) / n), Y(-reach / n), X((reach * a) / n), Y(reach / n)];
            })();
  const bases = seriesBases(fn, a);
  // Arcs where the inequality holds (on θ = kx, one turn).
  const arcs =
    op === 'eq' || hideEq
      ? []
      : solveOn({ ...state, k: 1, from: 0, to: 360, ends: 'closed' }).intervals;
  const arcPath = (l: number, rr: number, rad: number) => {
    const large = rr - l > 180 ? 1 : 0;
    return `M ${cx + rad * Math.cos(l * RAD)} ${cy - rad * Math.sin(l * RAD)} A ${rad} ${rad} 0 ${large} 0 ${cx + rad * Math.cos(rr * RAD)} ${cy - rad * Math.sin(rr * RAD)}`;
  };
  const showTg = tg !== undefined && Math.abs(tg) <= 2.2;
  const showCtg = ctg !== undefined && Math.abs(ctg) <= 2.2;
  const angArc = ((al % 360) + 360) % 360;

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-none select-none"
        role="img"
        aria-label={t('circleLabel')}
        data-testid="trig-circle"
        data-center={`${cx} ${cy} ${r} ${W}`}
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          setDrag(true);
          onAngle(angleFrom(e));
        }}
        onPointerMove={(e) => drag && onAngle(angleFrom(e))}
        onPointerUp={() => setDrag(false)}
        onPointerCancel={() => setDrag(false)}
      >
        {/* Axes and the tangent / cotangent lines */}
        <line x1={X(-1.45)} y1={cy} x2={X(1.45)} y2={cy} className="stroke-text-muted" />
        <line x1={cx} y1={Y(-1.35)} x2={cx} y2={Y(1.35)} className="stroke-text-muted" />
        <line
          x1={X(1)}
          y1={Y(-1.35)}
          x2={X(1)}
          y2={Y(1.35)}
          className="stroke-border"
          strokeDasharray="3 4"
        />
        <line
          x1={X(-1.45)}
          y1={Y(1)}
          x2={X(1.45)}
          y2={Y(1)}
          className="stroke-border"
          strokeDasharray="3 4"
        />
        <text x={X(1.45) - 4} y={cy + 16} className="fill-text-muted text-xs" textAnchor="end">
          {'x'}
        </text>
        <text x={cx + 6} y={Y(1.35) + 10} className="fill-text-muted text-xs">
          {'y'}
        </text>
        <text x={X(1) + 4} y={Y(1.35) + 10} className="fill-text-muted text-xs">
          {'tg'}
        </text>
        <text x={X(-1.45)} y={Y(1) - 4} className="fill-text-muted text-xs">
          {'ctg'}
        </text>
        {[1, -1].map((v) => (
          <g key={v}>
            <text
              x={X(v) + (v > 0 ? 4 : -4)}
              y={cy + 14}
              className="fill-text-muted text-xs"
              textAnchor={v > 0 ? 'start' : 'end'}
            >
              {v > 0 ? '1' : '−1'}
            </text>
            <text
              x={cx - 6}
              y={Y(v) + (v > 0 ? -4 : 14)}
              className="fill-text-muted text-xs"
              textAnchor="end"
            >
              {v > 0 ? '1' : '−1'}
            </text>
          </g>
        ))}
        {/* Quarter numbers */}
        {['I', 'II', 'III', 'IV'].map((q, i) => (
          <text
            key={q}
            x={X(i === 0 || i === 3 ? 0.95 : -0.95)}
            y={Y(i < 2 ? 1.2 : -1.2)}
            className="fill-text-muted text-xs"
            textAnchor="middle"
          >
            {q}
          </text>
        ))}
        <circle cx={cx} cy={cy} r={r} fill="none" className="stroke-text" strokeWidth={1.5} />
        {/* Standard angles */}
        {SNAP.slice(0, -1).map((d) => (
          <line
            key={d}
            x1={cx + (r - 5) * Math.cos(d * RAD)}
            y1={cy - (r - 5) * Math.sin(d * RAD)}
            x2={cx + (r + 5) * Math.cos(d * RAD)}
            y2={cy - (r + 5) * Math.sin(d * RAD)}
            className="stroke-text-muted"
          />
        ))}
        {/* Solution arcs of the inequality */}
        {arcs.map(([l, rr], i) => (
          <path
            key={i}
            d={arcPath(l, rr, r)}
            fill="none"
            className="stroke-success"
            strokeWidth={6}
            strokeLinecap="round"
            opacity={0.7}
            data-testid="trig-arc"
          />
        ))}
        {/* The equation line */}
        {eqLine ? (
          <line
            x1={eqLine[0]}
            y1={eqLine[1]}
            x2={eqLine[2]}
            y2={eqLine[3]}
            className="stroke-warning"
            strokeWidth={2}
            strokeDasharray="6 4"
            data-testid="trig-eq-line"
          />
        ) : (
          <text x={12} y={H - 12} className="fill-danger text-xs" data-testid="trig-miss">
            {t('missCircle', { fn: FN_TEXT[fn], a: fmtNum(a, 3) })}
          </text>
        )}
        {hideEq
          ? null
          : bases.map((b) => (
              <circle
                key={b}
                cx={X(cosDeg(b))}
                cy={Y(sinDeg(b))}
                r={5}
                className="fill-warning"
                data-testid="trig-root-point"
              />
            ))}
        {/* Angle arc */}
        {angArc > 0.5 ? (
          <path
            d={arcPath(0, angArc, 24)}
            fill="none"
            className="stroke-accent"
            strokeWidth={1.5}
          />
        ) : null}
        {/* Projections */}
        <line
          x1={X(c)}
          y1={Y(s)}
          x2={X(c)}
          y2={cy}
          className="stroke-text-muted"
          strokeDasharray="3 3"
        />
        <line
          x1={X(c)}
          y1={Y(s)}
          x2={cx}
          y2={Y(s)}
          className="stroke-text-muted"
          strokeDasharray="3 3"
        />
        <line
          x1={cx}
          y1={cy}
          x2={X(c)}
          y2={cy}
          className="stroke-info"
          strokeWidth={4}
          data-testid="trig-cos"
        />
        <line
          x1={cx}
          y1={cy}
          x2={cx}
          y2={Y(s)}
          className="stroke-success"
          strokeWidth={4}
          data-testid="trig-sin"
        />
        {showTg ? (
          <>
            <line
              x1={cx}
              y1={cy}
              x2={X(1)}
              y2={Y(tg!)}
              className="stroke-text-muted"
              strokeDasharray="2 3"
            />
            <line
              x1={X(1)}
              y1={cy}
              x2={X(1)}
              y2={Y(tg!)}
              className="stroke-danger"
              strokeWidth={3}
              data-testid="trig-tg"
            />
          </>
        ) : null}
        {showCtg ? (
          <>
            <line
              x1={cx}
              y1={cy}
              x2={X(ctg!)}
              y2={Y(1)}
              className="stroke-text-muted"
              strokeDasharray="2 3"
            />
            <line
              x1={cx}
              y1={Y(1)}
              x2={X(ctg!)}
              y2={Y(1)}
              className="stroke-accent"
              strokeWidth={3}
            />
          </>
        ) : null}
        <line x1={cx} y1={cy} x2={X(c)} y2={Y(s)} className="stroke-text" strokeWidth={1.5} />
        <circle
          cx={X(c)}
          cy={Y(s)}
          r={drag ? 11 : 9}
          className="fill-accent stroke-surface"
          strokeWidth={2}
          data-testid="trig-point"
        />
        <text
          x={X(c) + (c >= 0 ? 12 : -12)}
          y={Y(s) + (s >= 0 ? -10 : 18)}
          className="fill-text text-xs font-semibold"
          textAnchor={c >= 0 ? 'start' : 'end'}
        >
          {hidePoint ? 'P(?; ?)' : `P(${fmtNum(c, 2)}; ${fmtNum(s, 2)})`}
        </text>
        <text x={cx + 28} y={cy - 8} className="fill-accent text-xs">
          {`α = ${angleText(al, state.unit)}`}
        </text>
      </svg>
      <div className="flex flex-wrap gap-3 px-3 pb-2 text-xs">
        <span className="text-success">{t('legend.sin')}</span>
        <span className="text-info">{t('legend.cos')}</span>
        <span className="text-danger">{t('legend.tg')}</span>
        <span className="text-warning">{t('legend.line')}</span>
      </div>
    </div>
  );
}

// ---------- the graph of f(kx) on the segment

function Graph({ state, hideEq, t }: { state: TrigState; hideEq: boolean; t: T }) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(420);
  const H = 340;
  const pad = { l: 36, r: 12, t: 16, b: 30 };
  const { fn, k, a } = state;
  const lo = Math.min(state.from, state.to, state.angle);
  const hi = Math.max(state.from, state.to, state.angle);
  const span = Math.max(30, hi - lo);
  const x0 = lo - span * 0.03;
  const x1 = hi + span * 0.03;
  const yM = fn === 'sin' || fn === 'cos' ? Math.max(1.5, Math.min(Math.abs(a) + 0.4, 3)) : 3;
  const X = (x: number) => pad.l + ((x - x0) / (x1 - x0)) * (W - pad.l - pad.r);
  const Y = (y: number) => pad.t + ((yM - y) / (2 * yM)) * (H - pad.t - pad.b);
  const N = 480;
  // Path of f(kx), broken at the poles of tg and ctg.
  let d = '';
  let pen = false;
  for (let i = 0; i <= N; i++) {
    const x = x0 + ((x1 - x0) * i) / N;
    const v = trigAt(fn, k * x);
    if (v === undefined || Math.abs(v) > yM * 1.2) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'} ${X(x).toFixed(1)} ${Y(v).toFixed(1)} `;
    pen = true;
  }
  const set = solveOn(state);
  const step = span <= 200 ? 30 : span <= 400 ? 90 : span <= 800 ? 180 : 360;
  const ticksX: number[] = [];
  for (let v = Math.ceil(x0 / step) * step; v <= x1; v += step) ticksX.push(v);
  const yTicks = yM > 2 ? [-3, -2, -1, 1, 2, 3] : [-1, -0.5, 0.5, 1];
  const fa = trigAt(fn, k * state.angle);

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={t('graphLabel', { fn: FN_TEXT[fn] })}
        data-testid="trig-graph"
      >
        {/* The segment */}
        <rect
          x={X(Math.min(state.from, state.to))}
          y={pad.t}
          width={Math.max(0, X(Math.max(state.from, state.to)) - X(Math.min(state.from, state.to)))}
          height={H - pad.t - pad.b}
          className="fill-surface-muted"
        />
        {yTicks
          .filter((v) => Math.abs(v) <= yM)
          .map((v) => (
            <g key={v}>
              <line x1={pad.l} y1={Y(v)} x2={W - pad.r} y2={Y(v)} className="stroke-border" />
              <text x={pad.l - 4} y={Y(v) + 4} className="fill-text-muted text-xs" textAnchor="end">
                {fmtNum(v, 1)}
              </text>
            </g>
          ))}
        {ticksX.map((v) => (
          <g key={v}>
            <line x1={X(v)} y1={pad.t} x2={X(v)} y2={H - pad.b} className="stroke-border" />
            <text x={X(v)} y={H - 10} className="fill-text-muted text-xs" textAnchor="middle">
              {angleText(v, state.unit)}
            </text>
          </g>
        ))}
        <line x1={pad.l} y1={Y(0)} x2={W - pad.r} y2={Y(0)} className="stroke-text-muted" />
        {/* Solution set on the x axis */}
        {hideEq
          ? null
          : set.intervals.map(([l, r], i) => (
              <line
                key={i}
                x1={X(l)}
                y1={Y(0)}
                x2={X(r)}
                y2={Y(0)}
                className="stroke-success"
                strokeWidth={6}
                opacity={0.7}
              />
            ))}
        <path
          d={d}
          fill="none"
          className="stroke-accent"
          strokeWidth={2}
          data-testid="trig-curve"
        />
        {Math.abs(a) <= yM ? (
          <line
            x1={pad.l}
            y1={Y(a)}
            x2={W - pad.r}
            y2={Y(a)}
            className="stroke-warning"
            strokeWidth={1.5}
            strokeDasharray="6 4"
          />
        ) : null}
        {hideEq
          ? null
          : set.points.map((x) => (
              <circle
                key={x}
                cx={X(x)}
                cy={Y(a)}
                r={4.5}
                className="fill-warning"
                data-testid="trig-graph-root"
              />
            ))}
        {fa !== undefined && Math.abs(fa) <= yM ? (
          <>
            <line
              x1={X(state.angle)}
              y1={Y(0)}
              x2={X(state.angle)}
              y2={Y(fa)}
              className="stroke-text-muted"
              strokeDasharray="3 3"
            />
            <circle cx={X(state.angle)} cy={Y(fa)} r={6} className="fill-accent" />
          </>
        ) : null}
        <text x={W - pad.r} y={pad.t + 12} className="fill-accent text-xs" textAnchor="end">
          {`y = ${FN_TEXT[fn]} ${k === 1 ? '' : k}x`}
        </text>
      </svg>
    </div>
  );
}

// ---------- the Ferris wheel (own drawing: the cabin height is the same cosine)

function Wheel({ state, hide, t }: { state: TrigState; hide: boolean; t: T }) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(420);
  const H = 340;
  const top = Math.max(state.H + state.R, state.level) * 1.08;
  const sc = (H - 40) / top;
  const cx = W / 2 - 20;
  const ground = H - 24;
  const hubY = ground - state.H * sc;
  const rr = state.R * sc;
  const phi = (2 * Math.PI * state.t) / state.T;
  const cabins = 12;
  const cab = (i: number): [number, number] => {
    // The marked cabin (i = 0) is at the bottom at t = 0 and turns counter-clockwise.
    const a = -Math.PI / 2 + phi + (2 * Math.PI * i) / cabins;
    return [cx + rr * Math.cos(a), hubY - rr * Math.sin(a)];
  };
  const [mx, my] = cab(0);
  const levelY = ground - state.level * sc;

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={t('wheelLabel')}
        data-testid="trig-wheel-scene"
      >
        <rect x={0} y={ground} width={W} height={H - ground} className="fill-surface-muted" />
        <line x1={0} y1={ground} x2={W} y2={ground} className="stroke-text-muted" strokeWidth={2} />
        {/* Supports */}
        <line
          x1={cx}
          y1={hubY}
          x2={cx - rr * 0.45 - 10}
          y2={ground}
          className="stroke-text-muted"
          strokeWidth={4}
        />
        <line
          x1={cx}
          y1={hubY}
          x2={cx + rr * 0.45 + 10}
          y2={ground}
          className="stroke-text-muted"
          strokeWidth={4}
        />
        <circle cx={cx} cy={hubY} r={rr} fill="none" className="stroke-text" strokeWidth={2} />
        <circle
          cx={cx}
          cy={hubY}
          r={rr * 0.92}
          fill="none"
          className="stroke-border"
          strokeWidth={1}
        />
        {Array.from({ length: cabins }, (_, i) => {
          const [x, y] = cab(i);
          return (
            <g key={i}>
              <line x1={cx} y1={hubY} x2={x} y2={y} className="stroke-border" />
              {i === 0 ? null : (
                <rect
                  x={x - 6}
                  y={y - 2}
                  width={12}
                  height={10}
                  rx={2}
                  className="fill-text-muted"
                />
              )}
            </g>
          );
        })}
        <circle cx={cx} cy={hubY} r={5} className="fill-text" />
        {/* Level line */}
        <line
          x1={10}
          y1={levelY}
          x2={W - 10}
          y2={levelY}
          className="stroke-warning"
          strokeDasharray="6 4"
        />
        <text x={W - 12} y={levelY - 5} className="fill-warning text-xs" textAnchor="end">
          {`${fmtNum(state.level, 2)}`}
        </text>
        {/* The cabin and its height */}
        <line x1={mx} y1={my} x2={mx} y2={ground} className="stroke-accent" strokeDasharray="3 3" />
        <rect
          x={mx - 9}
          y={my - 3}
          width={18}
          height={14}
          rx={3}
          className="fill-accent stroke-surface"
          strokeWidth={1.5}
          data-testid="trig-cabin"
        />
        <text x={mx + 12} y={(my + ground) / 2} className="fill-accent text-xs font-semibold">
          {hide ? 'h = ?' : `h = ${fmtNum(wheelHeight(state, state.t), 2)}`}
        </text>
        <text x={cx + 8} y={hubY - 8} className="fill-text-muted text-xs">
          {`H = ${fmtNum(state.H, 2)}, R = ${fmtNum(state.R, 2)}`}
        </text>
        <text x={12} y={20} className="fill-text text-xs">
          {`t = ${fmtNum(state.t, 2)}`}
        </text>
      </svg>
    </div>
  );
}
