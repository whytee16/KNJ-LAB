'use client';

import {
  ENERGY_PATHS,
  ENERGY_SCENES,
  energy,
  solveEnergy,
  type EnergyPoint,
  type EnergyScene,
  type EnergyState,
} from '@knj/physics';
import { fmtNum, LabSpeed, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useModelTime } from '../use-model-time';
import { Readout, ToolButton } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.energy'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;
type Vals = Record<string, number>;
type Sub = Record<string, unknown>;

const PLAY = 3;
const EP = '#2563a8';
const EK = '#c2410c';
const EQ = '#94a3b8';

const PRESETS: Record<EnergyScene, Record<string, Partial<EnergyState>>> = {
  work: {
    pull: {
      g: 10,
      work: { mode: 'force', F: 50, alpha: 0, s: 10, t: 5, m: 50, h: 10, a: 0, eta: 100 },
    },
    angle: {
      g: 10,
      work: { mode: 'force', F: 100, alpha: 60, s: 10, t: 5, m: 50, h: 10, a: 0, eta: 100 },
    },
    friction: {
      g: 10,
      work: { mode: 'force', F: 20, alpha: 180, s: 5, m: 50, h: 10, a: 0, eta: 100 },
    },
    stairs: {
      g: 10,
      work: { mode: 'lift', F: 50, alpha: 0, s: 10, m: 50, h: 9, a: 0, t: 15, eta: 100 },
    },
    crane: {
      g: 10,
      work: { mode: 'lift', F: 50, alpha: 0, s: 10, m: 1000, h: 20, a: 0, P: 10000, eta: 80 },
    },
  },
  energy: {
    fall: { g: 10, energy: defaults({ path: 'throw', m: 2, h0: 20, v0: 0, h1: 0 }) },
    throwUp: { g: 10, energy: defaults({ path: 'throw', m: 0.5, h0: 0, v0: 20, h1: 0 }) },
    air: { g: 10, energy: defaults({ path: 'throw', m: 2, h0: 5, v0: 0, h1: 0, vReal: 8 }) },
    slope: { g: 10, energy: defaults({ path: 'slope', m: 1, h: 3, l: 5, mu: 0.25, muFlat: 0.2 }) },
    pendulum: { g: 10, energy: defaults({ path: 'pendulum', m: 0.5, L: 2, angle: 90 }) },
    spring: { g: 10, energy: defaults({ path: 'spring', k: 400, x: 0.05, m: 0.01, up: true }) },
  },
  brake: {
    car: { g: 10, brake: { m: 1000, v1: 20, v2: 0, F: 5000 } },
    bullet: { g: 10, brake: { m: 0.01, v1: 500, v2: 300, s: 0.05 } },
    speedUp: { g: 10, brake: { m: 2, v1: 3, v2: 5, s: 4 } },
  },
};

function defaults(p: Sub): EnergyState['energy'] {
  return { ...energy.defaultState().energy, ...p } as EnergyState['energy'];
}

function resultKeys(s: EnergyState): string[] {
  if (s.scene === 'work')
    return s.work.mode === 'force' ? ['A', 'P'] : ['A', 'Fpull', 'P', 't', 'vLift', 'Pin'];
  if (s.scene === 'brake') return ['A', 'v2', 's', 'F', 'mu'];
  const p = s.energy.path;
  if (p === 'throw')
    return [
      'Ep0',
      'Ek0',
      'E',
      'v1',
      'Ek1',
      'hmax',
      'hEqual',
      ...(s.energy.vReal !== undefined ? ['loss'] : []),
    ];
  if (p === 'slope')
    return ['E', 'Afr', 'v1', 'Ek1', ...(s.energy.muFlat !== undefined ? ['sStop'] : [])];
  if (p === 'pendulum') return ['hmax', 'E', 'v1', 'T'];
  return s.energy.up ? ['Espring', 'hUp'] : ['Espring', 'v1'];
}

export default function EnergyLab(props: KitViewProps<EnergyState>) {
  const t = useTranslations('labs.kit.energy');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={energy}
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
  state: EnergyState;
  setState: (s: EnergyState) => void;
  values: Vals;
  blocked: boolean;
  hidden: string | null;
  t: T;
  k: K;
}) {
  const free = hidden === null;
  const tk = (x: string) => x as Parameters<T>[0];
  const sub = state[state.scene] as Sub;
  const setSub = (p: Sub) => setState({ ...state, [state.scene]: { ...sub, ...p } } as EnergyState);
  const presetOf = Object.entries(PRESETS[state.scene]).find(
    ([, p]) => JSON.stringify(p[state.scene]) === JSON.stringify(sub) && p.g === state.g,
  )?.[0];
  const show = (x: string) => (!free ? '?' : values[x] === undefined ? '—' : fmtNum(values[x]!, 3));

  const [speed, setSpeed] = useState(1);
  const time = useModelTime(PLAY, 'end', speed);
  const key = JSON.stringify(state);
  useEffect(() => time.restart(PLAY), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const path = state.scene === 'energy' && !blocked ? solveEnergy(state).path : [];
  const idx = Math.round((time.tau / PLAY) * Math.max(0, path.length - 1));

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3" data-testid="energy-lab">
          {state.scene === 'energy' ? (
            <>
              <PathPicture state={state} path={path} idx={idx} values={values} free={free} t={t} />
              <LabSpeed
                speed={speed}
                onSpeed={setSpeed}
                running={time.running}
                onToggle={() => (time.running ? time.stop() : time.run())}
                labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
              />
              <EnergyBar point={path[idx]} free={free} t={t} />
            </>
          ) : state.scene === 'work' ? (
            <WorkPicture state={state} values={values} free={free} t={t} />
          ) : (
            <BrakePicture state={state} values={values} free={free} t={t} />
          )}
          <p className="text-sm text-text-muted" data-testid="energy-situation">
            {t(
              tk(
                state.scene === 'energy'
                  ? `about.${state.energy.path}`
                  : state.scene === 'work'
                    ? `about.${state.work.mode}`
                    : 'about.brake',
              ),
            )}
          </p>
        </section>
      }
      panel={
        <div className="flex flex-col gap-5">
          {free ? (
            <>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('sceneLabel')}>
                {ENERGY_SCENES.map((s) => (
                  <ToolButton
                    key={s}
                    active={state.scene === s}
                    testId={`energy-scene-${s}`}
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
                      testId={`energy-preset-${p}`}
                      onClick={() =>
                        setState({
                          ...energy.defaultState(),
                          ...PRESETS[state.scene][p],
                          scene: state.scene,
                        } as EnergyState)
                      }
                    >
                      {t(tk(`preset.${state.scene}.${p}`))}
                    </ToolButton>
                  ))}
                </div>
              </section>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('gLabel')}>
                {([10, 9.8] as const).map((g) => (
                  <ToolButton
                    key={g}
                    active={state.g === g}
                    testId={`energy-g-${g === 10 ? '10' : '98'}`}
                    onClick={() => setState({ ...state, g })}
                  >
                    {t(g === 10 ? 'g.10' : 'g.98')}
                  </ToolButton>
                ))}
              </div>
            </>
          ) : null}
          <Given state={state} set={setSub} free={free} t={t} />
          <section className="flex flex-col gap-2" aria-labelledby="energy-results">
            <h2 id="energy-results" className="text-sm font-semibold">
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
      <Readout label={label} testId={`energy-given-${name}`}>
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
      testId={`energy-${name}`}
    />
  );
}

function Given({
  state,
  set,
  free,
  t,
}: {
  state: EnergyState;
  set: (p: Sub) => void;
  free: boolean;
  t: T;
}) {
  const fl = (x: string) => t(`field.${x}` as Parameters<T>[0]);
  const req = (x: string) => (v: number | undefined) => v !== undefined && set({ [x]: v });
  const optional = (x: string) => (v: number | undefined) => set({ [x]: v });
  // One of several ways to give the same thing: typing one clears the others.
  const oneOf = (x: string, group: string[]) => (v: number | undefined) =>
    set(Object.fromEntries(group.map((g) => [g, g === x ? v : undefined])));
  const F = (
    name: string,
    value: number | undefined,
    onChange: (v: number | undefined) => void,
    o: { min?: number; max?: number; allowEmpty?: boolean } = {},
  ) => (
    <Field
      key={name}
      name={name}
      label={fl(name)}
      value={value}
      free={free}
      onChange={onChange}
      min={o.min ?? 0}
      max={o.max}
      allowEmpty={o.allowEmpty}
    />
  );
  let tabs: React.ReactNode = null;
  let fields: React.ReactNode;
  if (state.scene === 'work') {
    const W = state.work;
    tabs = (['force', 'lift'] as const).map((x) => (
      <ToolButton
        key={x}
        active={W.mode === x}
        testId={`energy-mode-${x}`}
        onClick={() => set({ mode: x })}
      >
        {t(`mode.${x}`)}
      </ToolButton>
    ));
    const tv = ['t', 'v', 'P'];
    fields =
      W.mode === 'force'
        ? [
            F('F', W.F, req('F')),
            F('alpha', W.alpha, req('alpha'), { max: 180 }),
            F('s', W.s, req('s')),
            F('t', W.t, oneOf('t', tv), { min: 1e-6, allowEmpty: true }),
            F('v', W.v, oneOf('v', tv), { allowEmpty: true }),
          ]
        : [
            F('m', W.m, req('m'), { min: 1e-6 }),
            F('h', W.h, req('h')),
            F('a', W.a, req('a'), { min: -1e9 }),
            F('t', W.t, oneOf('t', tv), { min: 1e-6, allowEmpty: true }),
            F('vLift', W.v, oneOf('v', tv), { allowEmpty: true }),
            F('P', W.P, oneOf('P', tv), { min: 1e-6, allowEmpty: true }),
            F('eta', W.eta, req('eta'), { min: 1e-6, max: 100 }),
          ];
  } else if (state.scene === 'energy') {
    const P = state.energy;
    tabs = ENERGY_PATHS.map((x) => (
      <ToolButton
        key={x}
        active={P.path === x}
        testId={`energy-path-${x}`}
        onClick={() => set({ path: x })}
      >
        {t(`path.${x}`)}
      </ToolButton>
    ));
    const mField = F('m', P.m, req('m'), { min: 1e-6 });
    fields =
      P.path === 'throw'
        ? [
            mField,
            F('h0', P.h0, req('h0')),
            F('v0', P.v0, req('v0')),
            F('h1', P.h1, req('h1')),
            F('vReal', P.vReal, optional('vReal'), { allowEmpty: true }),
          ]
        : P.path === 'slope'
          ? [
              mField,
              F('h', P.h, req('h')),
              F('l', P.l, req('l'), { min: 1e-6 }),
              F('mu', P.mu, req('mu')),
              F('v0', P.v0, req('v0')),
              F('muFlat', P.muFlat, optional('muFlat'), { allowEmpty: true }),
            ]
          : P.path === 'pendulum'
            ? [
                mField,
                F('L', P.L, req('L'), { min: 1e-6 }),
                F(
                  'angle',
                  P.hBob === undefined ? P.angle : undefined,
                  (v) => v !== undefined && set({ angle: v, hBob: undefined }),
                  { max: 90, allowEmpty: true },
                ),
                F('hBob', P.hBob, optional('hBob'), { allowEmpty: true }),
              ]
            : [mField, F('k', P.k, req('k'), { min: 1e-6 }), F('x', P.x, req('x'))];
    if (free && P.path === 'spring')
      tabs = (
        <>
          {tabs}
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={P.up}
              onChange={(e) => set({ up: e.target.checked })}
              data-testid="energy-up"
            />
            {t('up')}
          </label>
        </>
      );
  } else {
    const B = state.brake;
    fields = [
      F('m', B.m, req('m'), { min: 1e-6 }),
      F('v1', B.v1, req('v1')),
      F('v2', B.v2, optional('v2'), { allowEmpty: true }),
      F('sDist', B.s, optional('s'), { min: 1e-6, allowEmpty: true }),
      F('Fres', B.F, optional('F'), { min: 1e-6, allowEmpty: true }),
    ];
  }
  return (
    <section className="flex flex-col gap-2" aria-labelledby="energy-given">
      <h2 id="energy-given" className="text-sm font-semibold">
        {t('givenTitle')}
      </h2>
      {free && tabs ? <div className="flex flex-wrap items-center gap-2">{tabs}</div> : null}
      <div className="grid grid-cols-2 gap-2">{fields}</div>
      {free ? (
        <p className="text-xs text-text-muted">
          {t(
            state.scene === 'brake'
              ? 'hint.brake'
              : state.scene === 'work'
                ? 'hint.work'
                : state.energy.path === 'pendulum'
                  ? 'hint.pendulum'
                  : 'hint.energy',
          )}
        </p>
      ) : null}
    </section>
  );
}

/** Ep, Ek and the energy lost so far, as one bar: its length (the total) does not change. */
function EnergyBar({ point, free, t }: { point: EnergyPoint | undefined; free: boolean; t: T }) {
  if (!point) return null;
  const total = Math.max(1e-12, point.Ep + point.Ek + point.Q);
  const part = (x: number) => `${(100 * x) / total}%`;
  const items = [
    ['Ep', point.Ep, EP],
    ['Ek', point.Ek, EK],
    ['Q', point.Q, EQ],
  ] as const;
  return (
    <div className="flex flex-col gap-1.5" data-testid="energy-bar" aria-label={t('barLabel')}>
      <div className="flex h-5 overflow-hidden rounded bg-surface-sunken">
        {free
          ? items.map(([k, x, c]) => (
              <div
                key={k}
                style={{ width: part(x), background: c }}
                data-testid={`energy-bar-${k}`}
              />
            ))
          : null}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {items.map(([k, x, c]) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-sm" style={{ background: c }} />
            {t(`bar.${k}`)}
            <span className="font-num tabular-nums" data-testid={`energy-now-${k}`}>
              {free ? fmtNum(x, 3) : '?'}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

function Frame({
  t,
  label,
  testId,
  H,
  children,
}: {
  t: T;
  label: string;
  testId: string;
  H: number;
  children: (W: number) => React.ReactNode;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(560);
  void t;
  return (
    <div ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full rounded-md border border-border bg-surface"
        role="img"
        aria-label={label}
        data-testid={testId}
      >
        <defs>
          <marker
            id="en-arrow"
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
        {children(W)}
      </svg>
    </div>
  );
}

function PathPicture({
  state,
  path,
  idx,
  values,
  free,
  t,
}: {
  state: EnergyState;
  path: EnergyPoint[];
  idx: number;
  values: Vals;
  free: boolean;
  t: T;
}) {
  const P = state.energy;
  const H = 240;
  if (path.length < 2)
    return (
      <div className="flex h-40 items-center justify-center rounded-md border border-border bg-surface text-sm text-text-muted">
        {t('noPath')}
      </div>
    );
  const q = path[idx]!;
  return (
    <Frame t={t} label={t('pathLabel')} testId="energy-path" H={H}>
      {(W) => {
        const ground = H - 30;
        if (P.path === 'throw') {
          const top = Math.max(P.h0, P.h1, free ? (values.hmax ?? 0) : 0, 1e-9);
          const Y = (y: number) => ground - (y / top) * (ground - 30);
          const x = W / 2;
          return (
            <>
              <line
                x1={10}
                x2={W - 10}
                y1={ground}
                y2={ground}
                className="stroke-text"
                strokeWidth={2}
              />
              {P.h0 > 0 ? (
                <>
                  <line
                    x1={x - 60}
                    x2={x - 60}
                    y1={Y(P.h0)}
                    y2={ground}
                    className="stroke-text-muted"
                    strokeDasharray="4 3"
                  />
                  <text
                    x={x - 66}
                    y={(Y(P.h0) + ground) / 2}
                    textAnchor="end"
                    className="fill-text text-xs"
                  >{`h₀ = ${fmtNum(P.h0, 3)}`}</text>
                </>
              ) : null}
              {free && values.hmax !== undefined && values.hmax > P.h0 + 1e-9 ? (
                <g data-testid="energy-hmax">
                  <line
                    x1={x - 40}
                    x2={x + 40}
                    y1={Y(values.hmax)}
                    y2={Y(values.hmax)}
                    className="stroke-text-muted"
                    strokeDasharray="4 3"
                  />
                  <text
                    x={x + 46}
                    y={Y(values.hmax) + 4}
                    className="fill-text-muted text-xs"
                  >{`h_max = ${fmtNum(values.hmax, 3)}`}</text>
                </g>
              ) : null}
              {P.h1 > 0 ? (
                <line
                  x1={x - 30}
                  x2={x + 30}
                  y1={Y(P.h1)}
                  y2={Y(P.h1)}
                  className="stroke-accent"
                  strokeDasharray="4 3"
                />
              ) : null}
              <circle cx={x} cy={Y(q.y) - 10} r={10} fill={EK} data-testid="energy-ball" />
            </>
          );
        }
        if (P.path === 'slope') {
          const base = Math.sqrt(Math.max(0, P.l * P.l - P.h * P.h));
          const run = free ? (values.sStop ?? 0) : P.muFlat !== undefined ? base : 0;
          const span = Math.max(1e-9, base + run);
          const sx = (W - 60) / span;
          const sy = (ground - 40) / Math.max(P.h, 1e-9);
          const s = Math.min(sx, sy);
          const X = (d: number) => 30 + d * s;
          const Y = (y: number) => ground - y * s;
          const qx = free || q.x <= base ? q.x : base;
          return (
            <>
              <path
                d={`M${X(0)},${ground} L${X(0)},${Y(P.h)} L${X(base)},${ground} Z`}
                fill="#e2e8f0"
                className="stroke-text"
              />
              <line
                x1={10}
                x2={W - 10}
                y1={ground}
                y2={ground}
                className="stroke-text"
                strokeWidth={2}
              />
              {run > 0 ? (
                <line
                  x1={X(base)}
                  x2={X(base + run)}
                  y1={ground + 4}
                  y2={ground + 4}
                  stroke={EQ}
                  strokeWidth={4}
                />
              ) : null}
              <text
                x={X(0) + 6}
                y={Y(P.h / 2)}
                className="fill-text text-xs"
              >{`h = ${fmtNum(P.h, 3)}`}</text>
              <rect
                x={X(qx) - 9}
                y={Y(q.y) - 18}
                width={18}
                height={18}
                rx={3}
                fill={EK}
                data-testid="energy-ball"
              />
            </>
          );
        }
        if (P.path === 'pendulum') {
          const px = W / 2;
          const py = 24;
          const r = ground - py - 10;
          const k = r / P.L;
          const bx = px + q.x * k;
          const by = py + (P.L - q.y) * k;
          const a = path[0]!;
          return (
            <>
              <line
                x1={px - 40}
                x2={px + 40}
                y1={py}
                y2={py}
                className="stroke-text"
                strokeWidth={3}
              />
              <circle
                cx={px + a.x * k}
                cy={py + (P.L - a.y) * k}
                r={4}
                className="fill-text-muted"
              />
              <line x1={px} y1={py} x2={bx} y2={by} className="stroke-text" strokeWidth={1.5} />
              <line
                x1={px + a.x * k - 20}
                x2={px + 30}
                y1={py + (P.L - a.y) * k}
                y2={py + (P.L - a.y) * k}
                className="stroke-text-muted"
                strokeDasharray="4 3"
              />
              <line
                x1={px - 30}
                x2={px + 30}
                y1={py + P.L * k}
                y2={py + P.L * k}
                className="stroke-text-muted"
                strokeDasharray="4 3"
              />
              <circle cx={bx} cy={by} r={11} fill={EK} data-testid="energy-ball" />
            </>
          );
        }
        // Spring: horizontal to the left of the ball, or a vertical launcher.
        const r = idx / Math.max(1, path.length - 1);
        const comp = r < 0.5 ? 1 - 2 * r : 0;
        if (P.up) {
          const x = W / 2;
          const base = ground;
          const len = 70 - 35 * comp;
          const coils = Array.from(
            { length: 9 },
            (_, i) => `${i % 2 ? x - 12 : x + 12},${base - (len * (i + 1)) / 10}`,
          ).join(' ');
          const flyTop = 30;
          const yBall =
            r < 0.5 ? base - len - 10 : base - 70 - 10 - (base - 80 - flyTop) * (2 * r - 1);
          return (
            <>
              <line
                x1={10}
                x2={W - 10}
                y1={ground}
                y2={ground}
                className="stroke-text"
                strokeWidth={2}
              />
              <polyline
                points={`${x},${base} ${coils} ${x},${base - len}`}
                fill="none"
                className="stroke-text"
                strokeWidth={2}
              />
              <circle cx={x} cy={yBall} r={10} fill={EK} data-testid="energy-ball" />
            </>
          );
        }
        const wallX = 30;
        const len = 120 - 60 * comp;
        const y = ground - 14;
        const coils = Array.from(
          { length: 9 },
          (_, i) => `${wallX + (len * (i + 1)) / 10},${i % 2 ? y - 10 : y + 10}`,
        ).join(' ');
        const xBall = r < 0.5 ? wallX + len + 12 : wallX + 132 + (W - wallX - 170) * (2 * r - 1);
        return (
          <>
            <line
              x1={10}
              x2={W - 10}
              y1={ground}
              y2={ground}
              className="stroke-text"
              strokeWidth={2}
            />
            <rect x={wallX - 10} y={ground - 60} width={10} height={60} fill="#94a3b8" />
            <polyline
              points={`${wallX},${y} ${coils} ${wallX + len},${y}`}
              fill="none"
              className="stroke-text"
              strokeWidth={2}
            />
            <circle cx={xBall} cy={y} r={11} fill={EK} data-testid="energy-ball" />
          </>
        );
      }}
    </Frame>
  );
}

function WorkPicture({
  state,
  values,
  free,
  t,
}: {
  state: EnergyState;
  values: Vals;
  free: boolean;
  t: T;
}) {
  const W0 = state.work;
  return (
    <Frame t={t} label={t('workLabel')} testId="energy-work" H={220}>
      {(W) => {
        const ground = 180;
        if (W0.mode === 'force') {
          const bx = W * 0.3;
          const a = (W0.alpha * Math.PI) / 180;
          const len = 90;
          const cx = bx + 30;
          const cy = ground - 25;
          return (
            <>
              <line
                x1={10}
                x2={W - 10}
                y1={ground}
                y2={ground}
                className="stroke-text"
                strokeWidth={2}
              />
              <rect x={bx} y={ground - 50} width={60} height={50} rx={4} fill="#64748b" />
              <line
                x1={cx}
                y1={cy}
                x2={cx + len * Math.cos(a)}
                y2={cy - len * Math.sin(a)}
                stroke={EK}
                strokeWidth={3}
                markerEnd="url(#en-arrow)"
                data-testid="energy-force"
              />
              <text
                x={cx + (len + 14) * Math.cos(a)}
                y={cy - (len + 14) * Math.sin(a)}
                textAnchor="middle"
                className="fill-text text-sm"
              >{`F = ${fmtNum(W0.F, 3)}`}</text>
              {W0.alpha > 0 ? (
                <text
                  x={cx + 34}
                  y={cy - 6}
                  className="fill-text text-xs"
                >{`α = ${fmtNum(W0.alpha, 3)}°`}</text>
              ) : null}
              <line
                x1={bx}
                y1={ground + 18}
                x2={Math.min(W - 20, bx + 60 + W * 0.35)}
                y2={ground + 18}
                stroke={EP}
                strokeWidth={2.5}
                markerEnd="url(#en-arrow)"
              />
              <text
                x={bx + 30 + W * 0.17}
                y={ground + 14}
                textAnchor="middle"
                className="fill-text text-xs"
              >{`s = ${fmtNum(W0.s, 3)}`}</text>
              <text
                x={W - 16}
                y={30}
                textAnchor="end"
                className="fill-text text-sm font-semibold"
                data-testid="energy-work-A"
              >
                {`A = ${free ? fmtNum(values.A ?? 0, 3) : '?'}`}
              </text>
            </>
          );
        }
        const x = W / 2;
        const top = 20;
        const hPix = 110;
        return (
          <>
            <line
              x1={10}
              x2={W - 10}
              y1={ground}
              y2={ground}
              className="stroke-text"
              strokeWidth={2}
            />
            <line
              x1={x - 60}
              x2={x + 60}
              y1={top}
              y2={top}
              className="stroke-text"
              strokeWidth={4}
            />
            <line
              x1={x}
              y1={top}
              x2={x}
              y2={ground - hPix - 40}
              className="stroke-text"
              strokeWidth={1.5}
            />
            <rect x={x - 25} y={ground - hPix - 40} width={50} height={40} rx={4} fill="#64748b" />
            <text
              x={x}
              y={ground - hPix - 15}
              textAnchor="middle"
              className="fill-white text-xs font-semibold"
            >{`${fmtNum(W0.m, 3)} ${t('unitKg')}`}</text>
            <line
              x1={x + 50}
              x2={x + 50}
              y1={ground}
              y2={ground - hPix}
              stroke={EP}
              strokeWidth={2}
              markerEnd="url(#en-arrow)"
            />
            <text
              x={x + 58}
              y={ground - hPix / 2}
              className="fill-text text-xs"
            >{`h = ${fmtNum(W0.h, 3)}`}</text>
            <text
              x={W - 16}
              y={30}
              textAnchor="end"
              className="fill-text text-sm font-semibold"
              data-testid="energy-work-A"
            >
              {`A = ${free ? fmtNum(values.A ?? 0, 3) : '?'}`}
            </text>
          </>
        );
      }}
    </Frame>
  );
}

function BrakePicture({
  state,
  values,
  free,
  t,
}: {
  state: EnergyState;
  values: Vals;
  free: boolean;
  t: T;
}) {
  const B = state.brake;
  return (
    <Frame t={t} label={t('brakeLabel')} testId="energy-brake" H={170}>
      {(W) => {
        const ground = 120;
        const x1 = 50;
        const x2 = W - 90;
        const vMax = Math.max(1e-9, B.v1, values.v2 ?? 0);
        const arrow = (x: number, v: number | undefined, label: string) =>
          v === undefined || v < 1e-9 ? null : (
            <>
              <line
                x1={x}
                y1={ground - 55}
                x2={x + 10 + (50 * v) / vMax}
                y2={ground - 55}
                stroke={EK}
                strokeWidth={3}
                markerEnd="url(#en-arrow)"
              />
              <text x={x} y={ground - 62} className="fill-text text-xs">
                {label}
              </text>
            </>
          );
        return (
          <>
            <line
              x1={10}
              x2={W - 10}
              y1={ground}
              y2={ground}
              className="stroke-text"
              strokeWidth={2}
            />
            <rect x={x1 - 20} y={ground - 30} width={40} height={30} rx={4} fill="#64748b" />
            <rect
              x={x2 - 20}
              y={ground - 30}
              width={40}
              height={30}
              rx={4}
              fill="#64748b"
              opacity={0.5}
            />
            {arrow(x1 - 20, B.v1, `v₁ = ${fmtNum(B.v1, 3)}`)}
            {arrow(
              x2 - 20,
              free || B.v2 !== undefined ? values.v2 : undefined,
              `v₂ = ${free || B.v2 !== undefined ? fmtNum(values.v2 ?? 0, 3) : '?'}`,
            )}
            <line
              x1={x1}
              x2={x2}
              y1={ground + 18}
              y2={ground + 18}
              stroke={EP}
              strokeWidth={2}
              markerEnd="url(#en-arrow)"
            />
            <text
              x={(x1 + x2) / 2}
              y={ground + 14}
              textAnchor="middle"
              className="fill-text text-xs"
            >
              {`s = ${free || B.s !== undefined ? fmtNum(values.s ?? B.s ?? 0, 3) : '?'}`}
            </text>
            <text x={W - 16} y={24} textAnchor="end" className="fill-text text-sm font-semibold">
              {`A = ${free ? fmtNum(values.A ?? 0, 3) : '?'}`}
            </text>
          </>
        );
      }}
    </Frame>
  );
}
