'use client';

import {
  NEWTON_A_MAX,
  NEWTON_DYN,
  NEWTON_F_MAX,
  NEWTON_M_MAX,
  NEWTON_SURFACES,
  NEWTON_T_MAX,
  blockAt,
  newton,
  tableRun,
  type NewtonState,
} from '@knj/physics';
import { fmtNum, GameChart, LabSpeed, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { useModelTime } from '../use-model-time';
import { Readout, Select } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.newton'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;
type Scene = NewtonState['scene'];

const G_OPTIONS = [9.8, 10];

/** Ф-06 «Законы Ньютона и трение» (lab specification, ADR-0017). */
export default function NewtonLab(props: KitViewProps<NewtonState>) {
  const t = useTranslations('labs.kit.newton');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      lab={newton}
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

/** A force arrow from (x, y) at the angle `deg` (0 — to the right, 90 — up). */
function Arrow({
  x,
  y,
  len,
  deg,
  label,
  tone,
  testId,
}: {
  x: number;
  y: number;
  len: number;
  deg: number;
  label: string;
  tone: 'text' | 'accent' | 'danger' | 'info' | 'success';
  testId?: string;
}) {
  if (len < 1) return null;
  const r = (deg * Math.PI) / 180;
  const x2 = x + len * Math.cos(r);
  const y2 = y - len * Math.sin(r);
  const STROKE = {
    text: 'stroke-text',
    accent: 'stroke-accent',
    danger: 'stroke-danger',
    info: 'stroke-info',
    success: 'stroke-success',
  } as const;
  const FILL = {
    text: 'fill-text',
    accent: 'fill-accent',
    danger: 'fill-danger',
    info: 'fill-info',
    success: 'fill-success',
  } as const;
  return (
    <g data-testid={testId}>
      <line
        x1={x}
        y1={y}
        x2={x2}
        y2={y2}
        className={STROKE[tone]}
        strokeWidth={2}
        markerEnd={`url(#newton-arrow-${tone})`}
      />
      <text
        x={x2 + 6 * Math.cos(r)}
        y={y2 - 6 * Math.sin(r) + 4}
        textAnchor={Math.cos(r) < -0.3 ? 'end' : Math.cos(r) > 0.3 ? 'start' : 'middle'}
        className={`${FILL[tone]} text-[11px]`}
      >
        {label}
      </text>
    </g>
  );
}

function Markers() {
  const tones = ['text', 'accent', 'danger', 'info', 'success'] as const;
  const FILL = {
    text: 'fill-text',
    accent: 'fill-accent',
    danger: 'fill-danger',
    info: 'fill-info',
    success: 'fill-success',
  } as const;
  return (
    <defs>
      {tones.map((tone) => (
        <marker
          key={tone}
          id={`newton-arrow-${tone}`}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M0 0 L10 5 L0 10 z" className={FILL[tone]} />
        </marker>
      ))}
    </defs>
  );
}

/** A spring dynamometer drawn along a line: body, spring, pointer; `shown` is its reading. */
function Dynamometer({
  x,
  y,
  deg,
  fill,
  shown,
  testId,
}: {
  x: number;
  y: number;
  deg: number;
  /** Pointer position on the scale, 0…1 (over 1 — «зашкал»). */
  fill: number;
  shown: string;
  testId: string;
}) {
  const L = 92;
  const p = Math.min(1, Math.max(0, fill));
  return (
    <g transform={`translate(${x} ${y}) rotate(${-deg})`} data-testid={testId}>
      <rect x={0} y={-9} width={L} height={18} rx={4} className="fill-surface stroke-text-muted" />
      {Array.from({ length: 11 }, (_, i) => (
        <line
          key={i}
          x1={10 + (i * (L - 20)) / 10}
          x2={10 + (i * (L - 20)) / 10}
          y1={-9}
          y2={i % 5 === 0 ? -3 : -6}
          className="stroke-text-muted"
          strokeWidth={0.8}
        />
      ))}
      <line
        x1={10 + p * (L - 20)}
        x2={10 + p * (L - 20)}
        y1={-9}
        y2={9}
        className={fill > 1 ? 'stroke-danger' : 'stroke-accent'}
        strokeWidth={2.5}
      />
      <text
        x={L / 2}
        y={22}
        textAnchor="middle"
        className={`${fill > 1 ? 'fill-danger' : 'fill-text'} font-num text-[11px]`}
        transform={Math.abs(deg) > 60 ? `rotate(${deg} ${L / 2} 22)` : undefined}
      >
        {shown}
      </text>
    </g>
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
  state: NewtonState;
  setState: (s: NewtonState) => void;
  values: Record<string, number>;
  blocked: boolean;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
  k: K;
}) {
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const set = (p: Partial<NewtonState>) => setState({ ...state, ...p });
  const task = hidden !== null;
  const show = (name: string, unit: string, digits = 3) =>
    conceal(name)
      ? '?'
      : values[name] === undefined
        ? '—'
        : `${fmtNum(values[name]!, digits)} ${unit}`;

  const run = useMemo(() => tableRun(state), [state]);
  const T = state.T;
  const play = Math.min(8, Math.max(2, T));
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(play, 'end', speed);
  const key = JSON.stringify(state);
  useEffect(() => time.restart(play), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const tau = blocked || state.scene !== 'table' ? 0 : (time.tau * T) / play;
  const now = blockAt(state, run, tau);
  const end = blockAt(state, run, T);

  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = 240;
  const N = (name: string) => k(`units.${name}` as 'units.N');

  const dynShown = (F: number, hide: boolean) =>
    hide ? '?' : F > state.dyn + 1e-9 ? k('instrument.overflow') : `${fmtNum(F, 3)} ${N('N')}`;

  // Table scene: the block slides along the table; the drawing is in its own scale, no ticks.
  const table = () => {
    const top = 160;
    const bw = 76;
    const bh = 40;
    const L = Math.max(0.5, Math.abs(end.x), Math.abs(state.v0 * T));
    // Room on the left for the friction arrow and its label, on the right for the dynamometer.
    const x0 = Math.min(150, W * 0.3);
    const span = W - x0 - bw - 130;
    const bx = x0 + Math.min(1, Math.abs(now.x) / L) * Math.max(10, span);
    const kLen = W < 500 ? 0.6 : 1;
    const cx = bx + bw / 2;
    const cy = top - bh / 2;
    const forces = {
      F: state.F,
      Fg: state.m * state.g,
      N: run.N,
      fr: run.moves || (state.v0 > 0 && run.tStop === null) ? run.fKinetic : run.friction,
      F2: state.F2,
    };
    const fMax = Math.max(1e-9, ...Object.values(forces));
    const len = (f: number) => (f <= 1e-9 ? 0 : (task ? 42 : 14 + (f / fMax) * 56) * kLen);
    const lab = (sym: string, f: number) => (task ? sym : `${sym} = ${fmtNum(f, 3)} ${N('N')}`);
    const driveDir = run.drive >= 0 ? 1 : -1;
    const sliding = state.v0 > 0 && (run.tStop === null || tau < run.tStop);
    const frDir = sliding ? -1 : run.moves ? -Math.sign(run.a || driveDir) : -driveDir;
    const r = (state.beta * Math.PI) / 180;
    const hx = bx + bw;
    const hy = cy;
    return (
      <>
        <rect
          x={0}
          y={top}
          width={W}
          height={10}
          className="fill-surface-muted stroke-text-muted"
        />
        <rect
          x={bx}
          y={top - bh}
          width={bw}
          height={bh}
          rx={3}
          className="fill-accent/25 stroke-accent"
          data-testid="newton-block"
        />
        <text x={bx + 6} y={top - bh / 2 + 4} textAnchor="start" className="fill-text text-[11px]">
          {task && hidden === 'm' ? '?' : `${fmtNum(state.m, 3)} ${u('kg')}`}
        </text>
        {state.F > 0 ? (
          <>
            <line
              x1={hx}
              y1={hy}
              x2={hx + 18 * Math.cos(r)}
              y2={hy - 18 * Math.sin(r)}
              className="stroke-text-muted"
              strokeWidth={1.5}
            />
            <Dynamometer
              x={hx + 18 * Math.cos(r)}
              y={hy - 18 * Math.sin(r)}
              deg={state.beta}
              fill={state.F / state.dyn}
              shown={dynShown(state.F, hidden === 'F')}
              testId="newton-dyn"
            />
          </>
        ) : null}
        <Arrow
          x={cx}
          y={cy}
          len={len(forces.Fg)}
          deg={-90}
          label={lab(t('sym.mg'), forces.Fg)}
          tone="text"
        />
        <Arrow
          x={cx}
          y={top - bh}
          len={len(forces.N)}
          deg={90}
          label={lab(t('sym.N'), forces.N)}
          tone="success"
        />
        <Arrow
          x={frDir < 0 ? bx : bx + bw}
          y={top - 4}
          len={len(forces.fr)}
          deg={frDir < 0 ? 180 : 0}
          label={lab(t('sym.fr'), forces.fr)}
          tone="danger"
          testId="newton-friction-arrow"
        />
        <Arrow
          x={bx}
          y={cy - 8}
          len={len(forces.F2)}
          deg={180}
          label={lab(t('sym.F2'), forces.F2)}
          tone="info"
        />
      </>
    );
  };

  const elevator = () => {
    const sx = W / 2 - 80;
    const cabTop = 40;
    const cabH = 150;
    const P = values.P ?? 0;
    const down = state.aLift < 0;
    return (
      <>
        <rect x={sx - 20} y={4} width={200} height={H - 8} className="fill-none stroke-border" />
        <line
          x1={sx + 80}
          y1={4}
          x2={sx + 80}
          y2={cabTop}
          className="stroke-text-muted"
          strokeWidth={2}
        />
        <rect
          x={sx}
          y={cabTop}
          width={160}
          height={cabH}
          rx={4}
          className="fill-surface-muted stroke-text-muted"
          data-testid="newton-cabin"
        />
        <circle cx={sx + 80} cy={cabTop + 44} r={12} className="fill-accent/40 stroke-accent" />
        <rect
          x={sx + 66}
          y={cabTop + 58}
          width={28}
          height={58}
          rx={6}
          className="fill-accent/40 stroke-accent"
        />
        <rect
          x={sx + 50}
          y={cabTop + 116}
          width={60}
          height={14}
          rx={3}
          className="fill-surface stroke-text"
        />
        <text
          x={sx + 80}
          y={cabTop + 127}
          textAnchor="middle"
          className="font-num fill-text text-[10px]"
          data-testid="newton-scales"
        >
          {conceal('P') ? '?' : `${fmtNum(P, 3)} ${N('N')}`}
        </text>
        {Math.abs(state.aLift) > 1e-9 ? (
          <Arrow
            x={sx + 190}
            y={cabTop + cabH / 2 + (down ? -30 : 30)}
            len={60}
            deg={down ? -90 : 90}
            label={
              hidden === 'a'
                ? `${t('sym.a')} = ?`
                : `${t('sym.a')} = ${fmtNum(Math.abs(state.aLift), 3)} ${u('mps2')}`
            }
            tone="info"
            testId="newton-lift-a"
          />
        ) : null}
      </>
    );
  };

  const pair = () => {
    const y = H / 2;
    const mid = W / 2;
    const hide = conceal('F1');
    return (
      <>
        <Dynamometer
          x={mid + 4}
          y={y}
          deg={0}
          fill={state.F / state.dyn}
          shown={dynShown(state.F, hide)}
          testId="newton-dyn-1"
        />
        <Dynamometer
          x={mid - 4}
          y={y}
          deg={180}
          fill={state.F / state.dyn}
          shown={dynShown(state.F, hide)}
          testId="newton-dyn-2"
        />
        <line x1={mid - 6} y1={y} x2={mid + 6} y2={y} className="stroke-text" strokeWidth={2} />
        <Arrow x={mid + 100} y={y - 30} len={50} deg={0} label={t('sym.F12')} tone="accent" />
        <Arrow x={mid - 100} y={y - 30} len={50} deg={180} label={t('sym.F21')} tone="info" />
      </>
    );
  };

  // Charts (free mode): v(t) and the friction against the pull with the static plateau.
  const NPTS = 160;
  const vLine = Array.from({ length: NPTS + 1 }, (_, i) => {
    const x = (T * i) / NPTS;
    return { x, y: Math.abs(blockAt(state, run, x).v) };
  });
  const pullMax = Math.max(1, 1.6 * state.F, 2 * (values.Fmin ?? 0));
  const frLine = Array.from({ length: NPTS + 1 }, (_, i) => {
    const x = (pullMax * i) / NPTS;
    const r = tableRun({ ...state, F: x, v0: 0 });
    return { x, y: r.detached ? 0 : r.moves ? r.fKinetic : r.friction };
  });

  const surface =
    NEWTON_SURFACES.find(
      (s) => Math.abs(s.mu - state.muS) < 1e-9 && Math.abs(s.mu - state.muK) < 1e-9,
    )?.key ?? 'custom';
  const dynOptions = [...NEWTON_DYN] as number[];
  if (!dynOptions.includes(state.dyn)) dynOptions.push(state.dyn);
  const gOptions = [...G_OPTIONS];
  if (!gOptions.includes(state.g)) gOptions.push(state.g);

  const hiddenField = (label: string, testId: string) => (
    <Readout label={label} testId={testId}>
      ?
    </Readout>
  );

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div ref={ref}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={t('fieldLabel')}
            className="w-full"
            data-testid="newton-field"
          >
            <Markers />
            {blocked
              ? null
              : state.scene === 'table'
                ? table()
                : state.scene === 'elevator'
                  ? elevator()
                  : pair()}
          </svg>
        </div>
        {state.scene === 'table' ? (
          <>
            <LabSpeed
              speed={speed}
              onSpeed={setSpeed}
              running={time.running}
              onToggle={() => (time.running ? time.stop() : time.run())}
              labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
            />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Readout label={t('stopwatch')} testId="newton-stopwatch">
                {task ? '?' : `${fmtNum(tau, 2)} ${u('s')}`}
              </Readout>
              <Readout label={t('dynamometer')} testId="newton-dyn-readout">
                {dynShown(state.F, hidden === 'F')}
              </Readout>
              <Readout label={t('speedometer')} testId="newton-speedometer">
                {task || blocked ? '?' : `${fmtNum(Math.abs(now.v), 2)} ${u('mps')}`}
              </Readout>
              <Readout label={t('tape')} testId="newton-tape">
                {task || blocked ? '?' : `${fmtNum(Math.abs(now.x), 2)} ${u('m')}`}
              </Readout>
            </div>
          </>
        ) : null}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="newton-setup">
        <h2 id="newton-setup" className="text-sm font-semibold">
          {t('setup')}
        </h2>
        <div className="flex flex-wrap items-end gap-2">
          <Select<Scene>
            label={t('scene')}
            value={state.scene}
            options={(['table', 'elevator', 'pair'] as const).map((s) => ({
              value: s,
              label: t(`scenes.${s}`),
            }))}
            onChange={(v) => set({ scene: v })}
            testId="newton-scene"
          />
          {state.scene !== 'pair' ? (
            <Select
              label={t('g')}
              value={String(state.g)}
              options={gOptions.map((g) => ({
                value: String(g),
                label: `${fmtNum(g, 3)} ${u('mps2')}`,
              }))}
              onChange={(v) => set({ g: Number(v) })}
              testId="newton-g"
            />
          ) : null}
          <Select
            label={t('dyn')}
            value={String(state.dyn)}
            options={dynOptions.map((d) => ({
              value: String(d),
              label: `${fmtNum(d, 5)} ${N('N')}`,
            }))}
            onChange={(v) => set({ dyn: Number(v) })}
            testId="newton-dyn-range"
          />
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {state.scene === 'pair' ? null : hidden === 'm' ? (
            hiddenField(t('m'), 'newton-m-hidden')
          ) : (
            <NumField
              label={t('m')}
              unit={u('kg')}
              value={state.m}
              min={0.1}
              max={NEWTON_M_MAX}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ m: v })}
              testId="newton-m"
            />
          )}
          {state.scene === 'elevator' ? (
            hidden === 'a' ? (
              hiddenField(t('aLift'), 'newton-a-hidden')
            ) : (
              <NumField
                label={t('aLift')}
                unit={u('mps2')}
                value={state.aLift}
                min={-NEWTON_A_MAX}
                max={NEWTON_A_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ aLift: v })}
                testId="newton-a-lift"
              />
            )
          ) : hidden === 'F' ? (
            hiddenField(t('F'), 'newton-F-hidden')
          ) : (
            <NumField
              label={state.scene === 'pair' ? t('Fpair') : t('F')}
              unit={N('N')}
              value={state.F}
              min={0}
              max={NEWTON_F_MAX}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ F: v })}
              testId="newton-F"
            />
          )}
          {state.scene === 'table' ? (
            <>
              <NumField
                label={t('beta')}
                unit={u('deg')}
                value={state.beta}
                min={-90}
                max={90}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ beta: v })}
                testId="newton-beta"
              />
              <NumField
                label={t('F2')}
                unit={N('N')}
                value={state.F2}
                min={0}
                max={NEWTON_F_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ F2: v })}
                testId="newton-F2"
              />
            </>
          ) : null}
        </div>
        {state.scene === 'table' ? (
          <div className="flex flex-wrap items-end gap-2">
            {hidden === 'mu' ? (
              hiddenField(t('muS'), 'newton-mu-hidden')
            ) : (
              <>
                <Select
                  label={t('surface')}
                  value={surface}
                  options={[
                    { value: 'custom', label: t('surfaces.custom') },
                    ...NEWTON_SURFACES.map((s) => ({
                      value: s.key,
                      label: `${t(`surfaces.${s.key}`)}: ${fmtNum(s.mu, 3)}`,
                    })),
                  ]}
                  onChange={(v) => {
                    const s = NEWTON_SURFACES.find((x) => x.key === v);
                    if (s) set({ muS: s.mu, muK: s.mu });
                  }}
                  testId="newton-surface"
                />
                <NumField
                  label={t('muS')}
                  unit=""
                  value={state.muS}
                  min={-1}
                  max={1}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ muS: v })}
                  testId="newton-muS"
                />
                <NumField
                  label={t('muK')}
                  unit=""
                  value={state.muK}
                  min={-1}
                  max={1}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ muK: v })}
                  testId="newton-muK"
                />
              </>
            )}
            <NumField
              label={t('v0')}
              unit={u('mps')}
              value={state.v0}
              min={0}
              max={100}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ v0: v })}
              testId="newton-v0"
            />
            <NumField
              label={t('T')}
              unit={u('s')}
              value={state.T}
              min={0.1}
              max={NEWTON_T_MAX}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ T: v })}
              testId="newton-T"
            />
          </div>
        ) : null}
        <p className="text-xs text-text-muted">{t(`hint.${state.scene}`)}</p>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t('results')}</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="newton-values">
          {state.scene === 'table' ? (
            <>
              <Readout label={t('value.N')} testId="readout-N">
                {show('N', N('N'))}
              </Readout>
              <Readout label={t('value.frictionMax')} testId="readout-frictionMax">
                {show('frictionMax', N('N'))}
              </Readout>
              <Readout label={t('value.friction')} testId="readout-friction">
                {show('friction', N('N'))}
              </Readout>
              <Readout label={t('value.a')} testId="readout-a">
                {show('a', u('mps2'))}
              </Readout>
              <Readout label={t('value.Fmin')} testId="readout-Fmin">
                {show('Fmin', N('N'))}
              </Readout>
              <Readout label={t('value.v', { t: fmtNum(T, 3) })} testId="readout-v">
                {show('v', u('mps'))}
              </Readout>
              <Readout label={t('value.s', { t: fmtNum(T, 3) })} testId="readout-s">
                {show('s', u('m'))}
              </Readout>
              {values.tStop !== undefined ? (
                <Readout label={t('value.stop')} testId="readout-stop">
                  {conceal('tStop') || conceal('sStop')
                    ? '?'
                    : `${show('tStop', u('s'))} · ${show('sStop', u('m'))}`}
                </Readout>
              ) : null}
            </>
          ) : state.scene === 'elevator' ? (
            <>
              <Readout label={t('value.P')} testId="readout-P">
                {show('P', N('N'))}
              </Readout>
              <Readout label={t('value.Fg')} testId="readout-Fg">
                {show('Fg', N('N'))}
              </Readout>
              <Readout label={t('value.overload')} testId="readout-overload">
                {show('overload', '')}
              </Readout>
            </>
          ) : (
            <Readout label={t('value.F12')} testId="readout-F12">
              {conceal('F1') ? '?' : `${show('F1', N('N'))} · ${show('F2', N('N'))}`}
            </Readout>
          )}
        </div>
      </section>

      {task || blocked || state.scene !== 'table' ? null : (
        <section className="grid gap-6 lg:grid-cols-2">
          <GameChart
            title={t('chartV')}
            xLabel={`t, ${u('s')}`}
            yLabel={`v, ${u('mps')}`}
            series={vLine}
            xMax={T}
            yMax={Math.max(1e-9, ...vLine.map((p) => p.y))}
            marker={{ x: tau, y: Math.abs(now.v) }}
            description={t('chartVText')}
          />
          <GameChart
            title={t('chartFr')}
            xLabel={`F, ${N('N')}`}
            yLabel={`${t('sym.fr')}, ${N('N')}`}
            series={frLine}
            xMax={pullMax}
            yMax={Math.max(1e-9, ...frLine.map((p) => p.y)) * 1.15}
            marker={{ x: state.F, y: values.friction ?? 0 }}
            description={t('chartFrText')}
          />
        </section>
      )}
    </div>
  );
}
