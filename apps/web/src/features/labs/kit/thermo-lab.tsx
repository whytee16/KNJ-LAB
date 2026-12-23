'use client';

import {
  MACHINES,
  solveThermo,
  thermo,
  THERMO_PROCESSES,
  THERMO_SCENES,
  type ThermoPoint,
  type ThermoProcess,
  type ThermoScene,
  type ThermoState,
} from '@knj/physics';
import { fmtNum, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { Readout, ToolButton } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.thermo'>>;
type Proc = ThermoState['process'];
type Eng = ThermoState['engine'];

const HOT = '#c2410c';
const COLD = '#2563a8';

/** Ready-made situations of each scene (free mode). */
const PRESETS: Record<ThermoScene, Record<string, Partial<ThermoState>>> = {
  process: {
    isobaric: {
      i: 3,
      process: { kind: 'isobaric', by: 'pV', p1: 200, V1: 1, T1: 300, nu: 1, V2: 3 },
    },
    isochoric: {
      i: 3,
      process: { kind: 'isochoric', by: 'pV', p1: 100, V1: 5, T1: 300, nu: 1, p2: 150 },
    },
    isothermal: {
      i: 3,
      process: { kind: 'isothermal', by: 'pV', p1: 100, V1: 4, T1: 300, nu: 1, Aon: 250 },
    },
    adiabatic: {
      i: 3,
      process: { kind: 'adiabatic', by: 'nuT', p1: 100, V1: 2, T1: 300, nu: 1, Aon: 1000 },
    },
    linear: {
      i: 3,
      process: { kind: 'linear', by: 'pV', p1: 300, V1: 1, T1: 300, nu: 1, p2: 100, V2: 5 },
    },
  },
  cycle: {
    rect: { i: 3, cycle: { p1: 100, p2: 200, V1: 1, V2: 2, T1: 300 } },
    tall: { i: 3, cycle: { p1: 100, p2: 400, V1: 1, V2: 3, T1: 300 } },
    diatomic: { i: 5, cycle: { p1: 100, p2: 200, V1: 1, V2: 2, T1: 300 } },
  },
  engine: {
    engine: { engine: { machine: 'engine', ideal: false, Q1: 1000, Q2: 600, Th: 500, Tc: 300 } },
    carnot: { engine: { machine: 'engine', ideal: true, Q1: 200, Th: 500, Tc: 300 } },
    impossible: { engine: { machine: 'engine', ideal: false, Q1: 100, Q2: 30, Th: 400, Tc: 300 } },
    fridge: { engine: { machine: 'fridge', ideal: false, Q2: 2000, A: 500, Th: 295, Tc: 268 } },
    pump: { engine: { machine: 'pump', ideal: true, A: 100, Th: 300, Tc: 270 } },
  },
};

/** End-of-process fields each process can take (the first one given wins). */
const TARGETS: Record<ThermoProcess, (keyof Proc)[]> = {
  isobaric: ['V2', 'T2', 'dT'],
  isochoric: ['p2', 'T2', 'dT'],
  isothermal: ['V2', 'p2', 'Aon'],
  adiabatic: ['V2', 'T2', 'dT', 'Aon'],
  linear: ['p2', 'V2'],
};
const ALL_TARGETS = ['V2', 'p2', 'T2', 'dT', 'Aon'] as const;

function resultKeys(s: ThermoState): string[] {
  if (s.scene === 'process') return ['A', 'dU', 'Q', 'p2', 'V2', 'T2', 'dT', 'nu', 'U1', 'U2'];
  if (s.scene === 'cycle') return ['Acycle', 'Qin', 'Qout', 'etaCycle', 'etaCarnot'];
  return s.engine.machine === 'engine'
    ? ['Q1', 'W', 'Q2', 'eta', 'etaMax']
    : ['Q1', 'W', 'Q2', 'cop', 'copMax'];
}

/** М-14-style hiding: in a task every result stays «?» until the answer is accepted. */
export default function ThermoLab(props: KitViewProps<ThermoState>) {
  const t = useTranslations('labs.kit.thermo');
  return (
    <KitFrame
      lab={thermo}
      {...props}
      render={({ state, setState, solution, hidden }) => (
        <Scene state={state} setState={setState} values={solution.values} hidden={hidden} t={t} />
      )}
    />
  );
}

function Scene({
  state,
  setState,
  values,
  hidden,
  t,
}: {
  state: ThermoState;
  setState: (s: ThermoState) => void;
  values: Record<string, number>;
  hidden: string | null;
  t: T;
}) {
  const sol = solveThermo(state);
  const free = hidden === null;
  const show = (k: string, digits = 4) =>
    !free ? '?' : values[k] === undefined ? '—' : fmtNum(values[k]!, digits);
  const sub = state[state.scene] as Record<string, unknown>;
  const setSub = (p: Record<string, unknown>) =>
    setState({ ...state, [state.scene]: { ...sub, ...p } } as ThermoState);
  const presetOf = Object.entries(PRESETS[state.scene]).find(
    ([, p]) =>
      JSON.stringify(p[state.scene]) === JSON.stringify(sub) && (p.i ?? state.i) === state.i,
  )?.[0];
  const tk = (k: string) => k as Parameters<T>[0];

  return (
    <div className="flex flex-col gap-5" data-testid="thermo-lab">
      {free ? (
        <>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('sceneLabel')}>
            {THERMO_SCENES.map((s) => (
              <ToolButton
                key={s}
                active={state.scene === s}
                testId={`thermo-scene-${s}`}
                onClick={() => setState({ ...state, scene: s })}
              >
                {t(`scene.${s}`)}
              </ToolButton>
            ))}
          </div>
          <section className="flex flex-col gap-2" aria-label={t('presetsLabel')}>
            <h3 className="text-sm font-semibold">{t('presetsLabel')}</h3>
            <div className="flex flex-wrap gap-2">
              {Object.keys(PRESETS[state.scene]).map((k) => (
                <ToolButton
                  key={k}
                  active={presetOf === k}
                  testId={`thermo-preset-${k}`}
                  onClick={() =>
                    setState({
                      ...thermo.defaultState(),
                      ...PRESETS[state.scene][k],
                      scene: state.scene,
                    } as ThermoState)
                  }
                >
                  {t(tk(`preset.${state.scene}.${k}`))}
                </ToolButton>
              ))}
            </div>
          </section>
          {state.scene !== 'engine' ? (
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('gasLabel')}>
              {([3, 5] as const).map((i) => (
                <ToolButton
                  key={i}
                  active={state.i === i}
                  testId={`thermo-i-${i}`}
                  onClick={() => setState({ ...state, i })}
                >
                  {t(`gas.${i}`)}
                </ToolButton>
              ))}
            </div>
          ) : null}
        </>
      ) : null}

      {state.scene === 'process' ? (
        <ProcessScene
          p={state.process}
          set={setSub}
          path={sol.path}
          values={values}
          free={free}
          t={t}
        />
      ) : state.scene === 'cycle' ? (
        <CycleScene
          c={state.cycle}
          set={setSub}
          path={sol.path}
          values={values}
          free={free}
          show={show}
          t={t}
        />
      ) : (
        <EngineScene e={state.engine} set={setSub} values={values} free={free} t={t} />
      )}

      <section className="flex flex-col gap-2" aria-labelledby="thermo-results">
        <h2 id="thermo-results" className="text-sm font-semibold">
          {t('resultsTitle')}
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {resultKeys(state).map((k) => (
            <Readout key={k} label={t(tk(`value.${k}`))} testId={`readout-${k}`}>
              {show(k)}
            </Readout>
          ))}
        </div>
      </section>
    </div>
  );
}

/** A number field of the scene in free mode, a readout in a task. */
function Field({
  k,
  label,
  value,
  free,
  onChange,
  min = 0,
  allowEmpty = false,
}: {
  k: string;
  label: string;
  value: number | undefined;
  free: boolean;
  onChange: (v: number | undefined) => void;
  min?: number;
  allowEmpty?: boolean;
}) {
  if (!free)
    return value === undefined ? null : (
      <Readout label={label} testId={`thermo-given-${k}`}>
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
      max={1e9}
      onChange={onChange}
      testId={`thermo-${k}`}
    />
  );
}

function ProcessScene({
  p,
  set,
  path,
  values,
  free,
  t,
}: {
  p: Proc;
  set: (x: Record<string, unknown>) => void;
  path: ThermoPoint[];
  values: Record<string, number>;
  free: boolean;
  t: T;
}) {
  const targets = TARGETS[p.kind];
  // Typing one end of the process clears the others: the first given would win silently.
  const setTarget = (k: (typeof ALL_TARGETS)[number], v: number | undefined) =>
    set(Object.fromEntries(ALL_TARGETS.map((x) => [x, x === k ? v : undefined])));
  return (
    <>
      {free ? (
        <div
          className="flex flex-wrap items-center gap-2"
          role="radiogroup"
          aria-label={t('kindLabel')}
        >
          {THERMO_PROCESSES.map((k) => (
            <ToolButton
              key={k}
              active={p.kind === k}
              testId={`thermo-kind-${k}`}
              onClick={() => set({ kind: k })}
            >
              {t(`kind.${k}`)}
            </ToolButton>
          ))}
        </div>
      ) : null}
      <p className="text-sm text-text-muted" data-testid="thermo-situation">
        {t(`about.${p.kind}`)}
      </p>
      <PV path={path} closed={false} free={free} t={t} fillWork />
      <EnergyBars values={values} free={free} t={t} />
      <section className="flex flex-col gap-2" aria-labelledby="thermo-given">
        <h2 id="thermo-given" className="text-sm font-semibold">
          {t('givenTitle')}
        </h2>
        {free ? (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('byLabel')}>
            {(['pV', 'nuT'] as const).map((b) => (
              <ToolButton
                key={b}
                active={p.by === b}
                testId={`thermo-by-${b}`}
                onClick={() => set({ by: b })}
              >
                {t(`by.${b}`)}
              </ToolButton>
            ))}
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(p.by === 'nuT' ? (['nu', 'T1', 'p1'] as const) : (['p1', 'V1', 'T1'] as const)).map(
            (k) => (
              <Field
                key={k}
                k={k}
                label={t(`field.${String(k)}` as Parameters<T>[0])}
                value={p[k]}
                free={free}
                min={1e-6}
                onChange={(v) => v !== undefined && set({ [k]: v })}
              />
            ),
          )}
          {targets.map((k) => (
            <Field
              key={k}
              k={k}
              label={t(`field.${String(k)}` as Parameters<T>[0])}
              value={p[k] as number | undefined}
              free={free}
              min={k === 'dT' || k === 'Aon' ? -1e9 : 1e-6}
              allowEmpty
              onChange={(v) =>
                p.kind === 'linear'
                  ? set({ [k]: v })
                  : setTarget(k as (typeof ALL_TARGETS)[number], v)
              }
            />
          ))}
        </div>
        {free ? <p className="text-xs text-text-muted">{t('targetHint')}</p> : null}
      </section>
    </>
  );
}

function EnergyBars({ values, free, t }: { values: Record<string, number>; free: boolean; t: T }) {
  const items = [
    ['Q', HOT],
    ['dU', '#7c3aed'],
    ['A', COLD],
  ] as const;
  const top = Math.max(1e-9, ...items.map(([k]) => Math.abs(values[k] ?? 0)));
  return (
    <div className="flex flex-col gap-1.5" data-testid="thermo-bars" aria-label={t('barsLabel')}>
      {items.map(([k, color]) => {
        const x = values[k];
        const w = free && x !== undefined ? (50 * Math.abs(x)) / top : 0;
        return (
          <div
            key={k}
            className="grid grid-cols-[5rem_minmax(0,1fr)_5rem] items-center gap-2 text-sm"
          >
            <span>{t(`bar.${k}`)}</span>
            <div className="relative h-4 rounded bg-surface-sunken">
              <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
              <div
                className="absolute inset-y-0 rounded"
                style={{
                  background: color,
                  width: `${w}%`,
                  left: x !== undefined && x < 0 ? `${50 - w}%` : '50%',
                }}
              />
            </div>
            <span className="text-right font-num tabular-nums" data-testid={`thermo-bar-${k}`}>
              {!free ? '?' : x === undefined ? '—' : fmtNum(x, 4)}
            </span>
          </div>
        );
      })}
      <p className="text-xs text-text-muted">{t('barsHint')}</p>
    </div>
  );
}

/** The p–V diagram: kPa up, litres to the right; the work is the area under the path. */
function PV({
  path,
  closed,
  free,
  t,
  fillWork,
  heat,
}: {
  path: ThermoPoint[];
  closed: boolean;
  free: boolean;
  t: T;
  fillWork?: boolean;
  /** Colours of the cycle's four sides (heat in — hot, out — cold). */
  heat?: string[];
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(560);
  const H = Math.round(Math.min(340, Math.max(220, W * 0.55)));
  if (path.length < 2)
    return (
      <div
        ref={ref}
        className="flex h-40 items-center justify-center rounded-md border border-border bg-surface text-sm text-text-muted"
        data-testid="thermo-pv-empty"
      >
        {t('noPath')}
      </div>
    );
  const ps = path.map((q) => q.p);
  const vs = path.map((q) => q.V);
  const pMax = Math.max(...ps) * 1.15;
  const vMax = Math.max(...vs) * 1.15;
  const L = 52;
  const B = 34;
  const X = (V: number) => L + (V / vMax) * (W - L - 16);
  const Y = (p: number) => H - B - (p / pMax) * (H - B - 14);
  const d = path.map((q, k) => `${k ? 'L' : 'M'}${X(q.V)},${Y(q.p)}`).join('');
  const under = `${d}L${X(path.at(-1)!.V)},${Y(0)}L${X(path[0]!.V)},${Y(0)}Z`;
  const first = path[0]!;
  const last = path.at(-1)!;
  const ticks = (max: number) => {
    const step = 10 ** Math.floor(Math.log10(max / 4));
    const s = [1, 2, 5, 10].map((m) => m * step).find((x) => max / x <= 6) ?? step * 10;
    return Array.from({ length: Math.floor(max / s) }, (_, k) => (k + 1) * s);
  };
  const corners = closed ? path.slice(0, 4) : [first, last];
  return (
    <div ref={ref}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full rounded-md border border-border bg-surface"
        role="img"
        aria-label={t('pvLabel')}
        data-testid="thermo-pv"
      >
        {ticks(vMax).map((x) => (
          <g key={`v${x}`}>
            <line
              x1={X(x)}
              x2={X(x)}
              y1={14}
              y2={H - B}
              className="stroke-border"
              strokeWidth={0.6}
            />
            <text x={X(x)} y={H - B + 16} textAnchor="middle" className="fill-text-muted text-xs">
              {fmtNum(x, 3)}
            </text>
          </g>
        ))}
        {ticks(pMax).map((y) => (
          <g key={`p${y}`}>
            <line
              x1={L}
              x2={W - 16}
              y1={Y(y)}
              y2={Y(y)}
              className="stroke-border"
              strokeWidth={0.6}
            />
            <text x={L - 6} y={Y(y) + 4} textAnchor="end" className="fill-text-muted text-xs">
              {fmtNum(y, 3)}
            </text>
          </g>
        ))}
        <line x1={L} x2={W - 12} y1={Y(0)} y2={Y(0)} className="stroke-text" />
        <line x1={L} x2={L} y1={10} y2={Y(0)} className="stroke-text" />
        <text x={W - 14} y={H - 6} textAnchor="end" className="fill-text text-xs">
          {t('axisV')}
        </text>
        <text x={L - 6} y={12} textAnchor="end" className="fill-text text-xs">
          {t('axisP')}
        </text>
        {fillWork ? (
          <path d={under} fill={COLD} opacity={0.15} data-testid="thermo-work-area" />
        ) : (
          <path d={`${d}Z`} fill={COLD} opacity={0.15} data-testid="thermo-work-area" />
        )}
        {heat
          ? path.slice(0, 4).map((q, k) => {
              const r = path[k + 1]!;
              return (
                <line
                  key={k}
                  x1={X(q.V)}
                  y1={Y(q.p)}
                  x2={X(r.V)}
                  y2={Y(r.p)}
                  stroke={heat[k]}
                  strokeWidth={3}
                  markerEnd="url(#thermo-arrow)"
                  data-testid={`thermo-side-${k + 1}`}
                />
              );
            })
          : null}
        {!heat ? (
          <path
            d={d}
            fill="none"
            className="stroke-accent"
            strokeWidth={3}
            markerEnd="url(#thermo-arrow)"
          />
        ) : null}
        <defs>
          <marker
            id="thermo-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M0,0 L10,5 L0,10 z" className="fill-text" />
          </marker>
        </defs>
        {corners.map((q, k) => (
          <g key={k}>
            <circle cx={X(q.V)} cy={Y(q.p)} r={4} className="fill-text" />
            <text x={X(q.V) + 6} y={Y(q.p) - 6} className="fill-text text-sm font-semibold">
              {k + 1}
            </text>
          </g>
        ))}
        {free ? null : (
          <text x={W / 2} y={28} textAnchor="middle" className="fill-text-muted text-xs">
            {t('pvTask')}
          </text>
        )}
      </svg>
    </div>
  );
}

function CycleScene({
  c,
  set,
  path,
  values,
  free,
  show,
  t,
}: {
  c: ThermoState['cycle'];
  set: (x: Record<string, unknown>) => void;
  path: ThermoPoint[];
  values: Record<string, number>;
  free: boolean;
  show: (k: string) => string;
  t: T;
}) {
  const steps = [
    ['Q12', 'isochoric'],
    ['Q23', 'isobaric'],
    ['Q34', 'isochoric'],
    ['Q41', 'isobaric'],
  ] as const;
  const heat = steps.map(([k]) => ((values[k] ?? 0) >= 0 ? HOT : COLD));
  return (
    <>
      <p className="text-sm text-text-muted" data-testid="thermo-situation">
        {t('about.cycle')}
      </p>
      <PV path={path} closed free={free} t={t} heat={heat} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-72 text-sm" data-testid="thermo-steps">
          <thead>
            <tr className="text-xs text-text-muted">
              <th className="py-1 text-left font-normal">{t('step')}</th>
              <th className="py-1 text-left font-normal">{t('stepKind')}</th>
              <th className="py-1 text-right font-normal">{t('bar.Q')}</th>
            </tr>
          </thead>
          <tbody>
            {steps.map(([k, kind], n) => (
              <tr key={k} className="border-t border-border">
                <td className="py-1.5">{`${n + 1}–${((n + 1) % 4) + 1}`}</td>
                <td className="py-1.5">{t(`kind.${kind}`)}</td>
                <td
                  className="py-1.5 text-right font-num tabular-nums"
                  data-testid={`readout-${k}`}
                >
                  {show(k)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="flex flex-col gap-2" aria-labelledby="thermo-given">
        <h2 id="thermo-given" className="text-sm font-semibold">
          {t('givenTitle')}
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(['p1', 'p2', 'V1', 'V2'] as const).map((k) => (
            <Field
              key={k}
              k={k}
              label={t(`cycleField.${k}`)}
              value={c[k]}
              free={free}
              min={1e-6}
              onChange={(v) => v !== undefined && set({ [k]: v })}
            />
          ))}
        </div>
      </section>
    </>
  );
}

function EngineScene({
  e,
  set,
  values,
  free,
  t,
}: {
  e: Eng;
  set: (x: Record<string, unknown>) => void;
  values: Record<string, number>;
  free: boolean;
  t: T;
}) {
  const fields: (keyof Eng)[] =
    e.machine === 'engine' && !e.ideal
      ? ['Th', 'Tc', 'Q1', 'Q2', 'A', 'eta']
      : ['Th', 'Tc', 'Q1', 'Q2', 'A'];
  return (
    <>
      {free ? (
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('machineLabel')}>
            {MACHINES.map((m) => (
              <ToolButton
                key={m}
                active={e.machine === m}
                testId={`thermo-machine-${m}`}
                onClick={() => set({ machine: m })}
              >
                {t(`machine.${m}`)}
              </ToolButton>
            ))}
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={e.ideal}
              onChange={(x) => set({ ideal: x.target.checked })}
              data-testid="thermo-ideal"
            />
            {t('ideal')}
          </label>
        </div>
      ) : null}
      <p className="text-sm text-text-muted" data-testid="thermo-situation">
        {t(`about.${e.machine}`)}
      </p>
      <Flows e={e} values={values} free={free} t={t} />
      <section className="flex flex-col gap-2" aria-labelledby="thermo-given">
        <h2 id="thermo-given" className="text-sm font-semibold">
          {t('givenTitle')}
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {fields.map((k) => (
            <Field
              key={k}
              k={k}
              label={t(`engineField.${String(k)}` as Parameters<T>[0])}
              value={e[k] as number | undefined}
              free={free}
              allowEmpty
              onChange={(v) => set({ [k]: v })}
            />
          ))}
        </div>
        {free ? <p className="text-xs text-text-muted">{t('twoHint')}</p> : null}
      </section>
    </>
  );
}

/** Energy flows: the hot reservoir above, the cold one below, the work to the side. */
function Flows({
  e,
  values,
  free,
  t,
}: {
  e: Eng;
  values: Record<string, number>;
  free: boolean;
  t: T;
}) {
  const Q1 = values.Q1;
  const Q2 = values.Q2;
  const A = values.W;
  const top = Math.max(1e-9, Math.abs(Q1 ?? 0), Math.abs(Q2 ?? 0), Math.abs(A ?? 0));
  const w = (x: number | undefined) => (x === undefined ? 4 : 4 + (22 * Math.abs(x)) / top);
  const down = e.machine === 'engine';
  const num = (x: number | undefined) => (!free ? '?' : x === undefined ? '—' : fmtNum(x, 4));
  const temp = (x: number | undefined) => (x === undefined ? '' : ` · ${fmtNum(x, 4)} K`);
  return (
    <svg
      viewBox="0 0 320 250"
      className="mx-auto w-full max-w-md rounded-md border border-border bg-surface"
      role="img"
      aria-label={t('flowsLabel')}
      data-testid="thermo-flows"
    >
      <defs>
        <marker
          id="thermo-flow-arrow"
          viewBox="0 0 10 10"
          refX="5"
          refY="5"
          markerWidth="3"
          markerHeight="3"
          orient="auto"
        >
          <path d="M0,0 L10,5 L0,10 z" className="fill-text" />
        </marker>
      </defs>
      <rect x={40} y={10} width={240} height={36} rx={6} fill={HOT} opacity={0.85} />
      <text x={160} y={33} textAnchor="middle" className="fill-white text-sm font-semibold">
        {`${t('hot')}${temp(e.Th)}`}
      </text>
      <rect x={40} y={204} width={240} height={36} rx={6} fill={COLD} opacity={0.85} />
      <text x={160} y={227} textAnchor="middle" className="fill-white text-sm font-semibold">
        {`${t('cold')}${temp(e.Tc)}`}
      </text>
      <circle
        cx={160}
        cy={125}
        r={30}
        className="fill-surface-sunken stroke-text"
        strokeWidth={2}
      />
      <text x={160} y={130} textAnchor="middle" className="fill-text text-xs font-semibold">
        {t(`machineShort.${e.machine}`)}
      </text>
      <line
        x1={160}
        x2={160}
        y1={down ? 48 : 93}
        y2={down ? 93 : 48}
        stroke={HOT}
        strokeWidth={w(Q1)}
        markerEnd="url(#thermo-flow-arrow)"
        data-testid="thermo-flow-Q1"
      />
      <text x={170} y={72} className="fill-text text-xs">{`Q₁ = ${num(Q1)}`}</text>
      <line
        x1={160}
        x2={160}
        y1={down ? 157 : 202}
        y2={down ? 202 : 157}
        stroke={COLD}
        strokeWidth={w(Q2)}
        markerEnd="url(#thermo-flow-arrow)"
      />
      <text x={170} y={184} className="fill-text text-xs">{`Q₂ = ${num(Q2)}`}</text>
      <line
        x1={down ? 192 : 300}
        x2={down ? 300 : 192}
        y1={125}
        y2={125}
        className="stroke-accent"
        strokeWidth={w(A)}
        markerEnd="url(#thermo-flow-arrow)"
      />
      <text
        x={246}
        y={113}
        textAnchor="middle"
        className="fill-text text-xs"
      >{`A = ${num(A)}`}</text>
    </svg>
  );
}
