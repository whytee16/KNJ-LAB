'use client';

import {
  COLLISION_KINDS,
  COLLISION_SCENES,
  collisions,
  type CollisionScene,
  type CollisionsState,
} from '@knj/physics';
import { fmtNum, LabSpeed, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useModelTime } from '../use-model-time';
import { Readout, ToolButton } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.collisions'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;
type Vals = Record<string, number>;

/** Animation: the bodies meet (or the body splits) halfway, at τ = PLAY / 2. */
const PLAY = 3;
const HALF = PLAY / 2;
const C1 = '#2563a8';
const C2 = '#c2410c';

const PRESETS: Record<CollisionScene, Record<string, Partial<CollisionsState>>> = {
  collide: {
    couple: { collide: { kind: 'inelastic', wall: false, m1: 2, v1: 3, m2: 1, v2: 0, e: 0.5 } },
    headOn: { collide: { kind: 'inelastic', wall: false, m1: 2, v1: 3, m2: 1, v2: -4, e: 0.5 } },
    elastic: { collide: { kind: 'elastic', wall: false, m1: 1, v1: 6, m2: 2, v2: 0, e: 0.5 } },
    equal: { collide: { kind: 'elastic', wall: false, m1: 1, v1: 5, m2: 1, v2: 0, e: 0.5 } },
    wall: {
      collide: { kind: 'elastic', wall: true, m1: 0.2, v1: 10, m2: 1, v2: 0, e: 0.5, dt: 0.01 },
    },
  },
  split: {
    rifle: { split: { m1: 0.01, m2: 4, v: 0, u1: 600 } },
    boat: { split: { m1: 60, m2: 240, v: 2, u1: -3 } },
    shell: { split: { m1: 5, m2: 5, v: 200, u1: 500 } },
    rocket: { split: { m1: 100, m2: 900, v: 0, u1: -1000 } },
  },
  push: {
    push: { push: { ramp: false, m: 2, v0: 3, F: 4, t: 5 } },
    ramp: { push: { ramp: true, m: 2, v0: 0, F: 10, t: 4 } },
    stop: { push: { ramp: false, m: 0.5, v0: 20, v: 0, t: 0.1 } },
    back: { push: { ramp: false, m: 1, v0: 2, F: -3, t: 2 } },
  },
};

function resultKeys(s: CollisionsState): string[] {
  if (s.scene === 'collide') {
    const c = s.collide;
    const base = c.wall ? ['p1', 'u1', 'dp1'] : ['p', 'u1', 'u2', 'dp1'];
    if (c.kind === 'inelastic' && !c.wall) base.splice(1, 2, 'u');
    return [...base, 'Ek', 'EkAfter', 'Q', 'lossShare', ...(c.dt !== undefined ? ['F1'] : [])];
  }
  if (s.scene === 'split') return ['p', 'u2', 'p1', 'p2', 'dp1', 'energy'];
  return ['v', 'F', 't', 'dp', 'Ek', 'EkAfter'];
}

export default function CollisionsLab(props: KitViewProps<CollisionsState>) {
  const t = useTranslations('labs.kit.collisions');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={collisions}
      {...props}
      render={({ state, setState, solution, hidden }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
          blocked={solution.issues.some((i) => i.kind === 'impossible')}
          hidden={hidden}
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
  blocked,
  hidden,
  t,
  k,
}: {
  state: CollisionsState;
  setState: (s: CollisionsState) => void;
  values: Vals;
  blocked: boolean;
  hidden: string | null;
  t: T;
  k: K;
}) {
  const free = hidden === null;
  const tk = (x: string) => x as Parameters<T>[0];
  const sub = state[state.scene] as Record<string, unknown>;
  const setSub = (p: Record<string, unknown>) =>
    setState({ ...state, [state.scene]: { ...sub, ...p } } as CollisionsState);
  const presetOf = Object.entries(PRESETS[state.scene]).find(
    ([, p]) => JSON.stringify(p[state.scene]) === JSON.stringify(sub),
  )?.[0];
  const show = (x: string) => (!free ? '?' : values[x] === undefined ? '—' : fmtNum(values[x]!, 3));

  // A task stops at the moment of impact: what happens after it is the answer.
  const duration = free ? PLAY : HALF;
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(duration, 'end', speed);
  const key = JSON.stringify(state) + String(free);
  useEffect(() => time.restart(duration), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3" data-testid="collisions-lab">
          {state.scene === 'push' ? (
            <ForceChart state={state} values={values} free={free} blocked={blocked} t={t} />
          ) : (
            <>
              <Track state={state} values={values} tau={blocked ? 0 : time.tau} free={free} t={t} />
              <LabSpeed
                speed={speed}
                onSpeed={setSpeed}
                running={time.running}
                onToggle={() => (time.running ? time.stop() : time.run())}
                labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
              />
              <MomentumBars state={state} values={values} free={free && !blocked} t={t} />
            </>
          )}
          <p className="text-sm text-text-muted" data-testid="collisions-situation">
            {state.scene === 'collide'
              ? t(state.collide.wall ? 'about.wall' : `about.${state.collide.kind}`)
              : t(`about.${state.scene}`)}
          </p>
        </section>
      }
      panel={
        <div className="flex flex-col gap-5">
          {free ? (
            <>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('sceneLabel')}>
                {COLLISION_SCENES.map((s) => (
                  <ToolButton
                    key={s}
                    active={state.scene === s}
                    testId={`collisions-scene-${s}`}
                    onClick={() => setState({ ...state, scene: s })}
                  >
                    {t(`scene.${s}`)}
                  </ToolButton>
                ))}
              </div>
              <section className="flex flex-col gap-2" aria-label={t('presetsLabel')}>
                <h3 className="text-sm font-semibold">{t('presetsLabel')}</h3>
                <div className="flex flex-wrap gap-2">
                  {Object.keys(PRESETS[state.scene]).map((p) => (
                    <ToolButton
                      key={p}
                      active={presetOf === p}
                      testId={`collisions-preset-${p}`}
                      onClick={() =>
                        setState({
                          ...collisions.defaultState(),
                          ...PRESETS[state.scene][p],
                          scene: state.scene,
                        } as CollisionsState)
                      }
                    >
                      {t(tk(`preset.${state.scene}.${p}`))}
                    </ToolButton>
                  ))}
                </div>
              </section>
            </>
          ) : null}
          <Given state={state} set={setSub} free={free} t={t} />
          <section className="flex flex-col gap-2" aria-labelledby="collisions-results">
            <h2 id="collisions-results" className="text-sm font-semibold">
              {t('resultsTitle')}
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {resultKeys(state).map((x) => (
                <Readout key={x} label={t(tk(`value.${x}`))} testId={`readout-${x}`}>
                  {show(x)}
                </Readout>
              ))}
            </div>
          </section>
        </div>
      }
    />
  );
}

/** One input of the scene in free mode, a readout of the given in a task. */
function Field({
  name,
  label,
  value,
  free,
  onChange,
  min = -1e9,
  max = 1e9,
  allowEmpty = false,
}: {
  name: string;
  label: string;
  value: number | undefined;
  free: boolean;
  onChange: (v: number | undefined) => void;
  min?: number;
  max?: number;
  allowEmpty?: boolean;
}) {
  if (!free)
    return value === undefined ? null : (
      <Readout label={label} testId={`collisions-given-${name}`}>
        {fmtNum(value, 4)}
      </Readout>
    );
  return (
    <NumField
      label={label}
      value={value}
      allowEmpty={allowEmpty}
      placeholder="—"
      min={min}
      max={max}
      onChange={onChange}
      testId={`collisions-${name}`}
    />
  );
}

function Given({
  state,
  set,
  free,
  t,
}: {
  state: CollisionsState;
  set: (p: Record<string, unknown>) => void;
  free: boolean;
  t: T;
}) {
  const req = (v: number | undefined, x: string) => v !== undefined && set({ [x]: v });
  let body;
  if (state.scene === 'collide') {
    const c = state.collide;
    body = (
      <>
        {free ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('kindLabel')}>
              {COLLISION_KINDS.map((x) => (
                <ToolButton
                  key={x}
                  active={c.kind === x}
                  testId={`collisions-kind-${x}`}
                  onClick={() => set({ kind: x })}
                >
                  {t(`kind.${x}`)}
                </ToolButton>
              ))}
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-5"
                checked={c.wall}
                onChange={(e) => set({ wall: e.target.checked })}
                data-testid="collisions-wall"
              />
              {t('wall')}
            </label>
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Field
            name="m1"
            label={t('field.m1')}
            value={c.m1}
            free={free}
            min={1e-6}
            onChange={(v) => req(v, 'm1')}
          />
          <Field
            name="v1"
            label={t('field.v1')}
            value={c.v1}
            free={free}
            onChange={(v) => req(v, 'v1')}
          />
          {c.wall ? null : (
            <>
              <Field
                name="m2"
                label={t('field.m2')}
                value={c.m2}
                free={free}
                min={1e-6}
                onChange={(v) => req(v, 'm2')}
              />
              <Field
                name="v2"
                label={t('field.v2')}
                value={c.v2}
                free={free}
                onChange={(v) => req(v, 'v2')}
              />
            </>
          )}
          {c.kind === 'partial' ? (
            <Field
              name="e"
              label={t('field.e')}
              value={c.e}
              free={free}
              min={0}
              max={1}
              onChange={(v) => req(v, 'e')}
            />
          ) : null}
          <Field
            name="dt"
            label={t('field.dt')}
            value={c.dt}
            free={free}
            min={1e-6}
            allowEmpty
            onChange={(v) => set({ dt: v })}
          />
        </div>
      </>
    );
  } else if (state.scene === 'split') {
    const p = state.split;
    body = (
      <div className="grid grid-cols-2 gap-2">
        <Field
          name="m1"
          label={t('field.piece1')}
          value={p.m1}
          free={free}
          min={1e-6}
          onChange={(v) => req(v, 'm1')}
        />
        <Field
          name="m2"
          label={t('field.piece2')}
          value={p.m2}
          free={free}
          min={1e-6}
          onChange={(v) => req(v, 'm2')}
        />
        <Field
          name="v"
          label={t('field.vWhole')}
          value={p.v}
          free={free}
          onChange={(v) => req(v, 'v')}
        />
        <Field
          name="u1"
          label={t('field.u1')}
          value={p.u1}
          free={free}
          onChange={(v) => req(v, 'u1')}
        />
      </div>
    );
  } else {
    const p = state.push;
    body = (
      <>
        {free ? (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={p.ramp}
              onChange={(e) => set({ ramp: e.target.checked })}
              data-testid="collisions-ramp"
            />
            {t('ramp')}
          </label>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Field
            name="m"
            label={t('field.m')}
            value={p.m}
            free={free}
            min={1e-6}
            onChange={(v) => req(v, 'm')}
          />
          <Field
            name="v0"
            label={t('field.v0')}
            value={p.v0}
            free={free}
            onChange={(v) => req(v, 'v0')}
          />
          <Field
            name="F"
            label={t(p.ramp ? 'field.Fmax' : 'field.F')}
            value={p.F}
            free={free}
            allowEmpty
            onChange={(v) => set({ F: v })}
          />
          <Field
            name="t"
            label={t('field.t')}
            value={p.t}
            free={free}
            min={1e-6}
            allowEmpty
            onChange={(v) => set({ t: v })}
          />
          <Field
            name="v"
            label={t('field.v')}
            value={p.v}
            free={free}
            allowEmpty
            onChange={(v) => set({ v })}
          />
        </div>
        {free ? <p className="text-xs text-text-muted">{t('twoHint')}</p> : null}
      </>
    );
  }
  return (
    <section className="flex flex-col gap-2" aria-labelledby="collisions-given">
      <h2 id="collisions-given" className="text-sm font-semibold">
        {t('givenTitle')}
      </h2>
      {body}
      {free && state.scene !== 'push' ? (
        <p className="text-xs text-text-muted">{t('signHint')}</p>
      ) : null}
    </section>
  );
}

interface Body {
  m: number;
  /** Position at the moment of impact (track units) and the velocities before and after. */
  x0: number;
  v: number;
  u: number;
  color: string;
  label: string;
}

/** The track: bodies move with their velocities before τ = HALF and after it. */
function Track({
  state,
  values,
  tau,
  free,
  t,
}: {
  state: CollisionsState;
  values: Vals;
  tau: number;
  free: boolean;
  t: T;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(560);
  const H = 170;
  const ground = 120;
  let bodies: Body[];
  let wall = false;
  let whole: { m: number; v: number } | null = null;
  if (state.scene === 'collide') {
    const c = state.collide;
    wall = c.wall;
    bodies = [{ m: c.m1, x0: 0, v: c.v1, u: values.u1 ?? c.v1, color: C1, label: '1' }];
    if (!c.wall)
      bodies.push({ m: c.m2, x0: 0, v: c.v2, u: values.u2 ?? c.v2, color: C2, label: '2' });
  } else {
    const p = state.split;
    whole = { m: p.m1 + p.m2, v: p.v };
    bodies = [
      { m: p.m1, x0: 0, v: p.v, u: p.u1, color: C1, label: '1' },
      { m: p.m2, x0: 0, v: p.v, u: values.u2 ?? p.v, color: C2, label: '2' },
    ];
  }
  // Sizes: the side grows as the cube root of the mass, between 26 and 60 px.
  const mMax = Math.max(...bodies.map((b) => b.m));
  const side = (m: number) => 26 + 34 * Math.cbrt(m / mMax);
  // Speeds to pixels: the fastest body crosses a third of the track in half the animation.
  const vMax = Math.max(1e-9, ...bodies.flatMap((b) => [Math.abs(b.v), Math.abs(b.u)]));
  const k = (W * 0.26) / (vMax * HALF);
  const cx = W / 2;
  const dtau = tau - HALF;
  const after = dtau > 0;
  const xOf = (b: Body) => cx + k * (after ? b.u : b.v) * dtau;
  const arrow = (
    x: number,
    y: number,
    vel: number,
    color: string,
    text: string,
    testId?: string,
  ) => {
    if (Math.abs(vel) < 1e-9) return null;
    const len = 10 + (60 * Math.abs(vel)) / vMax;
    const x2 = x + Math.sign(vel) * len;
    return (
      <g data-testid={testId}>
        <line
          x1={x}
          y1={y}
          x2={x2}
          y2={y}
          stroke={color}
          strokeWidth={3}
          markerEnd="url(#coll-arrow)"
        />
        <text
          x={Math.min(Math.max((x + x2) / 2, 34), W - 34)}
          y={y - 8}
          textAnchor="middle"
          className="fill-text text-xs"
        >
          {text}
        </text>
      </g>
    );
  };
  const speedText = (vel: number, known: boolean) =>
    `${known || free ? fmtNum(vel, 3) : '?'} ${t('unitV')}`;
  const draw: React.ReactNode[] = [];
  if (whole && !after) {
    const s = side(whole.m) * 1.2;
    const x = cx + k * whole.v * dtau;
    draw.push(
      <g key="whole">
        <rect x={x - s / 2} y={ground - s} width={s} height={s} rx={5} fill="#64748b" />
        {arrow(x, ground - s - 12, whole.v, '#475569', speedText(whole.v, true))}
      </g>,
    );
  } else {
    // Before the impact the two bodies touch at the centre; after a split they start there too.
    bodies.forEach((b, i) => {
      const s = side(b.m);
      const touch = whole ? 0 : i === 0 ? -s / 2 : side(b.m) / 2;
      const x = xOf(b) + touch;
      const vel = after ? b.u : b.v;
      const known = !after || (whole !== null && i === 0);
      // Coupled bodies move as one: one arrow over the pair.
      const coupled =
        after && state.scene === 'collide' && state.collide.kind === 'inelastic' && !wall;
      draw.push(
        <g key={b.label} data-testid={`collisions-body-${b.label}`}>
          <rect x={x - s / 2} y={ground - s} width={s} height={s} rx={5} fill={b.color} />
          <text
            x={x}
            y={ground - s / 2 + 5}
            textAnchor="middle"
            className="fill-white text-sm font-semibold"
          >
            {b.label}
          </text>
          {coupled && i === 0
            ? null
            : arrow(
                coupled ? x - s / 2 : x,
                ground - s - 12,
                vel,
                coupled ? '#334155' : b.color,
                speedText(vel, known),
              )}
        </g>,
      );
    });
  }
  return (
    <div ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full rounded-md border border-border bg-surface"
        role="img"
        aria-label={t('trackLabel')}
        data-testid="collisions-track"
      >
        <defs>
          <marker
            id="coll-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M0,0 L10,5 L0,10 z" className="fill-text" />
          </marker>
        </defs>
        <line x1={8} x2={W - 8} y1={ground} y2={ground} className="stroke-text" strokeWidth={2} />
        {wall ? (
          <rect
            x={cx}
            y={ground - 90}
            width={12}
            height={90}
            fill="#94a3b8"
            data-testid="collisions-wall-block"
          />
        ) : null}
        {draw}
        <text x={W - 10} y={H - 12} textAnchor="end" className="fill-text-muted text-xs">
          {t('axisPlus')}
        </text>
        <text x={10} y={H - 12} className="fill-text-muted text-xs" data-testid="collisions-phase">
          {t(after ? 'phase.after' : tau >= HALF - 1e-9 ? 'phase.impact' : 'phase.before')}
        </text>
      </svg>
    </div>
  );
}

/** Momenta before and after: signed bars from the centre; the totals are equal. */
function MomentumBars({
  state,
  values,
  free,
  t,
}: {
  state: CollisionsState;
  values: Vals;
  free: boolean;
  t: T;
}) {
  let before: [number, number];
  let after: [number, number];
  if (state.scene === 'collide') {
    const c = state.collide;
    before = [c.m1 * c.v1, c.wall ? 0 : c.m2 * c.v2];
    after = [c.m1 * (values.u1 ?? 0), c.wall ? 0 : c.m2 * (values.u2 ?? 0)];
  } else {
    const p = state.split;
    before = [p.m1 * p.v, p.m2 * p.v];
    after = [values.p1 ?? 0, values.p2 ?? 0];
  }
  const wall = state.scene === 'collide' && state.collide.wall;
  const top = Math.max(
    1e-9,
    ...[...before, ...after].map(Math.abs),
    Math.abs(before[0] + before[1]),
  );
  const bar = (x: number, color: string, testId: string, offset = 0) => {
    const w = (48 * Math.abs(x)) / top;
    return (
      <div
        data-testid={testId}
        className="absolute h-2.5 rounded"
        style={{
          background: color,
          width: `${w}%`,
          left: x < 0 ? `${50 - w}%` : '50%',
          top: offset,
        }}
      />
    );
  };
  const row = (name: string, pair: [number, number], testId: string) => (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)_5rem] items-center gap-2 text-sm">
      <span>{t(`bars.${name}` as Parameters<T>[0])}</span>
      <div className="relative h-9 rounded bg-surface-sunken">
        <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
        {free ? (
          <>
            {bar(pair[0], C1, `${testId}-1`, 4)}
            {wall ? null : bar(pair[1], C2, `${testId}-2`, 14)}
            {bar(pair[0] + pair[1], '#334155', `${testId}-sum`, 24)}
          </>
        ) : null}
      </div>
      <span className="text-right font-num tabular-nums" data-testid={testId}>
        {free ? fmtNum(pair[0] + pair[1], 3) : '?'}
      </span>
    </div>
  );
  return (
    <div
      className="flex flex-col gap-1.5"
      aria-label={t('barsLabel')}
      data-testid="collisions-bars"
    >
      {row('before', before, 'collisions-p-before')}
      {row('after', after, 'collisions-p-after')}
      <p className="text-xs text-text-muted">{t(wall ? 'barsWall' : 'barsHint')}</p>
    </div>
  );
}

/** F(t): a rectangle or a triangle; its area is the impulse Δp. */
function ForceChart({
  state,
  values,
  free,
  blocked,
  t,
}: {
  state: CollisionsState;
  values: Vals;
  free: boolean;
  blocked: boolean;
  t: T;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(560);
  const H = 220;
  const P = state.push;
  const F = values.F ?? P.F;
  const tt = values.t ?? P.t;
  if (blocked || F === undefined || tt === undefined)
    return (
      <div
        ref={ref}
        className="flex h-40 items-center justify-center rounded-md border border-border bg-surface text-sm text-text-muted"
      >
        {t('noChart')}
      </div>
    );
  const L = 50;
  const top = 20;
  const mid = F >= 0 ? H - 40 : top + 20;
  const span = H - 60 - top;
  const X = (x: number) => L + (x / (tt * 1.25)) * (W - L - 20);
  const yF = F >= 0 ? mid - span : mid + span;
  const shape = P.ramp
    ? `M${X(0)},${mid} L${X(tt)},${yF} L${X(tt)},${mid} Z`
    : `M${X(0)},${mid} L${X(0)},${yF} L${X(tt)},${yF} L${X(tt)},${mid} Z`;
  return (
    <div ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full rounded-md border border-border bg-surface"
        role="img"
        aria-label={t('chartLabel')}
        data-testid="collisions-chart"
      >
        <line x1={L} x2={W - 12} y1={mid} y2={mid} className="stroke-text" />
        <line x1={L} x2={L} y1={8} y2={H - 8} className="stroke-text" />
        <path
          d={shape}
          fill={C1}
          opacity={0.2}
          stroke={C1}
          strokeWidth={2.5}
          data-testid="collisions-impulse"
        />
        <text x={L - 6} y={yF + 4} textAnchor="end" className="fill-text text-xs">
          {free || P.F !== undefined ? fmtNum(F, 3) : '?'}
        </text>
        <text
          x={X(tt)}
          y={mid + (F >= 0 ? 16 : -8)}
          textAnchor="middle"
          className="fill-text text-xs"
        >
          {free || P.t !== undefined ? fmtNum(tt, 3) : '?'}
        </text>
        <text
          x={(X(0) + X(tt)) / 2 + (P.ramp ? 20 : 0)}
          y={(mid + yF) / 2 + 5}
          textAnchor="middle"
          className="fill-text text-sm font-semibold"
        >
          {`Δp = ${free ? fmtNum(values.dp ?? 0, 3) : '?'}`}
        </text>
        <text x={W - 14} y={mid - 6} textAnchor="end" className="fill-text text-xs">
          {t('axisT')}
        </text>
        <text x={L + 6} y={16} className="fill-text text-xs">
          {t('axisF')}
        </text>
      </svg>
    </div>
  );
}
