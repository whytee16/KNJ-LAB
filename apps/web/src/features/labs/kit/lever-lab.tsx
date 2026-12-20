'use client';

import {
  bestRange,
  G_CHOICES,
  INSTRUMENTS,
  readInstrument,
  type InstrumentSpec,
} from '@knj/lab-kit';
import {
  lever,
  LEVER_DIVISIONS,
  LEVER_FINDS,
  LEVER_STOP_DEG,
  LEVER_WEIGHTS_MAX,
  leverSolve,
  leverTilt,
  type LeverState,
} from '@knj/physics';
import { fmtNum, InstrumentDial, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Readout, Select } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.lever'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

const DYNAMOMETER: InstrumentSpec = {
  ...INSTRUMENTS.dynamometer,
  ranges: [
    ...INSTRUMENTS.dynamometer.ranges,
    { max: 200, division: 2 },
    { max: 1000, division: 10 },
    { max: 10000, division: 100 },
  ],
};

/** What the picture must not give away in task mode. */
interface Hide {
  /** The arm of the last weight (its place is drawn as a stand-in). */
  arm: boolean;
  /** The place of the support. */
  pivot: boolean;
  /** The mass of the last weight. */
  mass: boolean;
  /** The dynamometer reading. */
  force: boolean;
}

const massText = (m: number, u: (x: string) => string) =>
  m < 1 ? `${fmtNum(m * 1000, 3)} ${u('g')}` : `${fmtNum(m, 3)} ${u('kg')}`;

/** Ф-13 «Рычаги и моменты сил» (lab specification, ADR-0017). */
export default function LeverLab(props: KitViewProps<LeverState>) {
  const t = useTranslations('labs.kit.lever');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      lab={lever}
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

function Scene({
  state,
  setState,
  values,
  hidden,
  conceal,
  t,
  k,
}: {
  state: LeverState;
  setState: (s: LeverState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
  k: K;
}) {
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const [range, setRange] = useState<number | null>(null);
  const set = (p: Partial<LeverState>) => {
    setRange(null);
    setState({ ...state, ...p });
  };
  const task = hidden !== null;
  // Only the asked quantity is hidden (a weight in newtons is not the dynamometer force).
  const hide: Hide = {
    arm: task && (hidden === 'arm' || state.find === 'arm'),
    pivot: task && (hidden === 'pivot' || state.find === 'pivot'),
    mass: task && (hidden === 'm' || hidden === 'P' || state.find === 'm'),
    force: task && (hidden === 'F' || (state.dyn.on && state.dyn.F === undefined)),
  };
  const solved = leverSolve(state);
  const ok = !solved.issues.some((i) => i.kind === 'impossible');
  const tilt = ok && !task ? leverTilt(solved.state) : 0;
  const F = values.F ?? 0;
  const rng = range ?? bestRange(DYNAMOMETER, F);
  const dyn = readInstrument(DYNAMOMETER, hide.force ? 0 : F, rng);

  const div = state.division;
  const steps = (x: number) => Math.round(x / div);
  const last = state.weights.length - 1;
  const setWeight = (i: number, p: Partial<LeverState['weights'][number]>) =>
    set({ weights: state.weights.map((w, j) => (j === i ? { ...w, ...p } : w)) });
  // In task mode only the given values are shown; derived ones wait for the answer.
  const shown = (key: string, unit: string, digits = 3) =>
    task || conceal(key)
      ? '?'
      : values[key] === undefined
        ? '—'
        : `${fmtNum(values[key]!, digits)} ${unit}`;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <Drawing
          state={ok ? solved.state : state}
          tilt={tilt}
          hide={hide}
          broken={!ok}
          set={set}
          t={t}
          u={u}
        />
        <p className="text-xs text-text-muted">{t('dragHint')}</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {state.dyn.on ? (
            <InstrumentDial
              name={t('dynamometer')}
              symbol="F"
              unit={u('N')}
              max={DYNAMOMETER.ranges[rng]!.max}
              reading={dyn}
              ranges={DYNAMOMETER.ranges.map((r) => r.max)}
              range={rng}
              onRange={setRange}
              digits={2}
              labels={{
                overflow: k('instrument.overflow'),
                burnt: k('instrument.burnt'),
                reversed: k('instrument.reversed'),
                range: k('instrument.range'),
              }}
            />
          ) : null}
          <Moments values={values} hidden={task} t={t} u={u} />
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="lv-params">
        <h2 id="lv-params" className="text-sm font-semibold">
          {t('params')}
        </h2>
        <div className="flex flex-wrap items-end gap-3">
          <NumField
            label={t('L')}
            unit={u('m')}
            value={state.L}
            min={0.2}
            max={10}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ L: v })}
            testId="lever-L"
          />
          <Select
            label={t('division')}
            value={String(div)}
            options={LEVER_DIVISIONS.map((d) => ({
              value: String(d),
              label: `${fmtNum(d * 100, 1)} ${u('cm')}`,
            }))}
            onChange={(d) => set({ division: Number(d) })}
            testId="lever-division"
          />
          <NumField
            label={t('pivot')}
            value={hide.pivot ? undefined : Number((state.pivot / div).toPrecision(6))}
            min={-1000}
            max={100_000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ pivot: v * div })}
            testId="lever-pivot"
          />
          <NumField
            label={t('beamMass')}
            unit={u('kg')}
            value={state.beamMass}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ beamMass: v })}
            testId="lever-beam-mass"
          />
          <Select
            label="g"
            value={String(state.g)}
            options={G_CHOICES.map((g) => ({
              value: String(g),
              label: `${fmtNum(g, 1)} ${u('mps2')}`,
            }))}
            onChange={(g) => set({ g: Number(g) })}
            testId="lever-g"
          />
          <Select
            label={t('find')}
            value={state.find}
            options={LEVER_FINDS.map((f) => ({ value: f, label: t(`finds.${f}`) }))}
            onChange={(find) => set({ find })}
            testId="lever-find"
          />
        </div>
        <p className="text-xs text-text-muted">{t('divisionHint')}</p>

        <div className="flex flex-col gap-2">
          {state.weights.map((w, i) => {
            const d = w.x - state.pivot;
            const targetArm = i === last && hide.arm;
            const targetMass = i === last && hide.mass;
            return (
              <fieldset
                key={i}
                className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2"
              >
                <legend className="px-1 text-xs text-text-muted">
                  {t('weight', { n: i + 1 })}
                </legend>
                <NumField
                  label={t('mass')}
                  unit={u('kg')}
                  value={targetMass ? undefined : w.m}
                  max={1000}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && setWeight(i, { m: v })}
                  testId={`lever-m${i + 1}`}
                />
                <Select
                  label={t('side')}
                  value={d < 0 ? 'L' : 'R'}
                  options={(['L', 'R'] as const).map((s) => ({ value: s, label: t(`sides.${s}`) }))}
                  onChange={(s) =>
                    setWeight(i, { x: state.pivot + (s === 'L' ? -1 : 1) * Math.abs(d) })
                  }
                  testId={`lever-side${i + 1}`}
                />
                <NumField
                  label={t('armDivs')}
                  value={targetArm || hide.pivot ? undefined : Math.abs(steps(d))}
                  max={100_000}
                  allowEmpty={false}
                  onChange={(v) =>
                    v !== undefined && setWeight(i, { x: state.pivot + (d < 0 ? -1 : 1) * v * div })
                  }
                  testId={`lever-d${i + 1}`}
                />
                <button
                  type="button"
                  className="min-h-11 rounded-md border border-border bg-bg px-3 text-sm hover:bg-surface"
                  onClick={() => set({ weights: state.weights.filter((_, j) => j !== i) })}
                  data-testid={`lever-remove${i + 1}`}
                >
                  {t('remove')}
                </button>
              </fieldset>
            );
          })}
          {state.weights.length < LEVER_WEIGHTS_MAX ? (
            <button
              type="button"
              className="min-h-11 self-start rounded-md border border-border bg-bg px-3 text-sm hover:bg-surface"
              onClick={() =>
                set({
                  weights: [
                    ...state.weights,
                    { x: Math.min(state.L, state.pivot + 4 * div), m: 0.1 },
                  ],
                })
              }
              data-testid="lever-add"
            >
              {t('add')}
            </button>
          ) : null}
        </div>

        <fieldset className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2">
          <legend className="px-1 text-xs text-text-muted">{t('dynamometer')}</legend>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={state.dyn.on}
              onChange={(e) => set({ dyn: { ...state.dyn, on: e.target.checked } })}
              data-testid="lever-dyn"
            />
            {t('dynOn')}
          </label>
          {state.dyn.on ? (
            <>
              <Select
                label={t('side')}
                value={state.dyn.x < state.pivot ? 'L' : 'R'}
                options={(['L', 'R'] as const).map((s) => ({ value: s, label: t(`sides.${s}`) }))}
                onChange={(s) =>
                  set({
                    dyn: {
                      ...state.dyn,
                      x: state.pivot + (s === 'L' ? -1 : 1) * Math.abs(state.dyn.x - state.pivot),
                    },
                  })
                }
                testId="lever-dyn-side"
              />
              <NumField
                label={t('armDivs')}
                value={hide.pivot ? undefined : Math.abs(steps(state.dyn.x - state.pivot))}
                max={100_000}
                allowEmpty={false}
                onChange={(v) =>
                  v !== undefined &&
                  set({
                    dyn: {
                      ...state.dyn,
                      x: state.pivot + (state.dyn.x < state.pivot ? -1 : 1) * v * div,
                    },
                  })
                }
                testId="lever-dyn-d"
              />
              <NumField
                label={t('angle')}
                unit="°"
                value={state.dyn.angle}
                min={1}
                max={179}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ dyn: { ...state.dyn, angle: v } })}
                testId="lever-dyn-angle"
              />
              <Select
                label={t('pull')}
                value={state.dyn.pull}
                options={(['up', 'down'] as const).map((p) => ({
                  value: p,
                  label: t(`pulls.${p}`),
                }))}
                onChange={(pull) => set({ dyn: { ...state.dyn, pull } })}
                testId="lever-dyn-pull"
              />
              <NumField
                label={t('F')}
                unit={u('N')}
                value={hide.force ? undefined : state.dyn.F}
                max={1e6}
                onChange={(F) => set({ dyn: { ...state.dyn, F } })}
                testId="lever-dyn-F"
              />
            </>
          ) : null}
        </fieldset>
        {state.dyn.on ? <p className="text-xs text-text-muted">{t('dynHint')}</p> : null}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t('results')}</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="lever-values">
          {state.dyn.on ? (
            <>
              <Readout label={t('value.F')} testId="readout-F">
                {hide.force ? '?' : shown('F', u('N'))}
              </Readout>
              <Readout label={t('value.armF')} testId="readout-armF">
                {shown('armF', u('m'))}
              </Readout>
            </>
          ) : null}
          {state.find === 'm' ? (
            <Readout label={t('value.m')} testId="readout-m">
              {task ? '?' : values.m === undefined ? '—' : massText(values.m, u)}
            </Readout>
          ) : null}
          {state.find === 'arm' ? (
            <Readout label={t('value.arm')} testId="readout-arm">
              {shown('arm', u('m'))}
            </Readout>
          ) : null}
          {state.find === 'pivot' ? (
            <Readout label={t('value.pivot')} testId="readout-pivot">
              {shown('pivot', u('m'))}
            </Readout>
          ) : null}
          <Readout label={t('value.N')} testId="readout-N">
            {shown('N', u('N'))}
          </Readout>
          <Readout label={t('value.xc')} testId="readout-xc">
            {shown('xc', u('m'))}
          </Readout>
          {values.gain !== undefined ? (
            <Readout label={t('value.gain')} testId="readout-gain">
              {task ? '?' : fmtNum(values.gain, 2)}
            </Readout>
          ) : null}
        </div>
      </section>
    </div>
  );
}

/** Two bars: moments turning counterclockwise and clockwise; equal bars — equilibrium. */
function Moments({
  values,
  hidden,
  t,
  u,
}: {
  values: Record<string, number>;
  hidden: boolean;
  t: T;
  u: (x: string) => string;
}) {
  const M1 = values.M1 ?? 0;
  const M2 = values.M2 ?? 0;
  const top = Math.max(M1, M2, 1e-9);
  const row = (label: string, v: number, id: string, tone: string) => (
    <div className="flex flex-col gap-1" data-testid={id}>
      <div className="flex justify-between text-xs">
        <span>{label}</span>
        <span className="font-semibold">{hidden ? '?' : `${fmtNum(v, 3)} ${u('Nxm')}`}</span>
      </div>
      <div className="h-3 overflow-hidden rounded bg-bg">
        <div
          className={`h-full ${tone}`}
          style={{ width: hidden ? '0%' : `${(100 * v) / top}%` }}
        />
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3 sm:col-span-2">
      <p className="text-xs text-text-muted">{t('momentsTitle')}</p>
      {row(t('M1'), M1, 'lever-M1', 'bg-accent')}
      {row(t('M2'), M2, 'lever-M2', 'bg-info')}
      <p className="text-sm" data-testid="lever-balance">
        {hidden
          ? t('balanceHidden')
          : Math.abs(M1 - M2) <= 1e-9 * top
            ? t('balanced')
            : M1 > M2
              ? t('turnsLeft')
              : t('turnsRight')}
      </p>
    </div>
  );
}

// ---------- drawing

function Drawing({
  state,
  tilt,
  hide,
  broken,
  set,
  t,
  u,
}: {
  state: LeverState;
  tilt: number;
  hide: Hide;
  broken: boolean;
  set: (p: Partial<LeverState>) => void;
  t: T;
  u: (x: string) => string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ kind: 'w' | 'p' | 'd'; i: number } | null>(null);
  const H = 300;
  const pad = 34;
  const PX = (W - 2 * pad) / state.L;
  const by = 130;
  const div = state.division;
  // Stand-ins for hidden positions: the support in the middle, the weight in the middle of its side.
  const pivot = hide.pivot ? state.L / 2 : state.pivot;
  const last = state.weights.length - 1;
  const posOf = (i: number) => {
    const w = state.weights[i]!;
    if (i === last && hide.arm) {
      const side = w.x < state.pivot ? -1 : 1;
      return pivot + side * (side < 0 ? pivot : state.L - pivot) * 0.5;
    }
    return w.x;
  };
  const px = (x: number) => pad + x * PX;
  const phi = (tilt * Math.PI) / 180;
  // A point of the lever after it turned about the support (positive tilt — left end down).
  const at = (x: number) => {
    const dx = (x - pivot) * PX;
    return { x: px(pivot) + dx * Math.cos(phi), y: by - dx * Math.sin(phi) };
  };
  const toModel = (e: RPointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return ((e.clientX - r.left) * (W / r.width) - pad) / PX;
  };
  const onDown =
    (kind: 'w' | 'p' | 'd', i = 0) =>
    (e: RPointerEvent) => {
      (e.target as Element).setPointerCapture?.(e.pointerId);
      drag.current = { kind, i };
    };
  const onMove = (e: RPointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const x = toModel(e);
    const snapFrom = (o: number) =>
      Math.min(state.L, Math.max(0, o + Math.round((x - o) / div) * div));
    if (g.kind === 'p') {
      // The weights stay where they hang; only the support moves.
      set({ pivot: Math.min(state.L, Math.max(0, Math.round(x / div) * div)) });
    } else if (g.kind === 'w') {
      set({
        weights: state.weights.map((w, j) => (j === g.i ? { ...w, x: snapFrom(state.pivot) } : w)),
      });
    } else {
      set({ dyn: { ...state.dyn, x: snapFrom(state.pivot) } });
    }
  };
  const onUp = () => (drag.current = null);

  // Scale: ticks from the support outwards, numbered every 5 (or 10) divisions.
  const ticks: React.ReactNode[] = [];
  const nL = Math.floor(pivot / div + 1e-9);
  const nR = Math.floor((state.L - pivot) / div + 1e-9);
  const every = div * PX >= 9 ? 1 : div * PX * 5 >= 9 ? 5 : 10;
  const label = div * PX * 5 >= 26 ? 5 : 10;
  for (let n = -nL; n <= nR; n++) {
    if (n % every !== 0) continue;
    const p = at(pivot + n * div);
    const major = n % label === 0;
    ticks.push(
      <g key={n}>
        <line
          x1={p.x}
          y1={p.y - 4}
          x2={p.x}
          y2={p.y - (major ? 12 : 8)}
          className="stroke-text"
          strokeWidth={1}
        />
        {major && !hide.pivot && !hide.arm ? (
          <text x={p.x} y={p.y - 15} textAnchor="middle" className="fill-text-muted text-[10px]">
            {Math.abs(n)}
          </text>
        ) : null}
      </g>,
    );
  }
  const L0 = at(0);
  const L1 = at(state.L);

  // Weights hang straight down; weights on one place are stacked.
  const stack = new Map<number, number>();
  const weightEls = state.weights.map((w, i) => {
    const x = posOf(i);
    const key = Math.round(x / (div / 2));
    const level = stack.get(key) ?? 0;
    const s = Math.max(16, Math.min(40, 14 + Math.cbrt(Math.max(w.m, 0.001)) * 20));
    stack.set(key, level + s + 4);
    const p = at(x);
    const y = p.y + 18 + level;
    const target = i === last;
    return (
      <g
        key={i}
        data-testid={`lever-weight-${i + 1}`}
        onPointerDown={onDown('w', i)}
        className="cursor-grab touch-none"
      >
        <line x1={p.x} y1={p.y + 4} x2={p.x} y2={y} className="stroke-text" strokeWidth={1.2} />
        <rect
          x={p.x - s / 2}
          y={y}
          width={s}
          height={s}
          rx={3}
          className={target && (hide.mass || hide.arm) ? 'fill-warning' : 'fill-info'}
        />
        <text
          x={p.x}
          y={y + s + 12}
          textAnchor="middle"
          className="fill-text text-[11px] font-semibold"
        >
          {target && hide.mass
            ? 'm = ?'
            : `${massText(w.m, u)} · ${fmtNum(w.m * state.g, 3)} ${u('N')}`}
        </text>
        {target && hide.arm ? (
          <text x={p.x} y={y + s + 25} textAnchor="middle" className="fill-text text-[11px]">
            {t('armUnknown')}
          </text>
        ) : null}
      </g>
    );
  });

  // Dynamometer: the force along its line of action and its arm (perpendicular from the support).
  let dynEl: React.ReactNode = null;
  if (state.dyn.on) {
    const P = at(state.dyn.x);
    const a = (state.dyn.angle * Math.PI) / 180;
    const sgn = state.dyn.pull === 'up' ? -1 : 1;
    const ux = Math.cos(a);
    const uy = sgn * Math.sin(a);
    const len = 70;
    const E = { x: P.x + ux * len, y: P.y + uy * len };
    const O = at(pivot);
    const proj = (O.x - P.x) * ux + (O.y - P.y) * uy;
    const foot = { x: P.x + ux * proj, y: P.y + uy * proj };
    const vertical = Math.abs(state.dyn.angle - 90) < 1e-6;
    dynEl = (
      <g data-testid="lever-dyn-force" className="pointer-events-none">
        <line
          x1={P.x - ux * 400}
          y1={P.y - uy * 400}
          x2={P.x + ux * 400}
          y2={P.y + uy * 400}
          className="stroke-text-muted"
          strokeDasharray="2 4"
          strokeWidth={1}
        />
        {!hide.pivot ? (
          <g data-testid="lever-dyn-arm">
            <line
              x1={O.x}
              y1={O.y}
              x2={foot.x}
              y2={foot.y}
              className="stroke-warning"
              strokeDasharray="5 3"
              strokeWidth={1.6}
            />
            <text
              x={(O.x + foot.x) / 2 + (vertical ? 0 : 6)}
              y={(O.y + foot.y) / 2 + (vertical ? 16 : -4)}
              textAnchor="middle"
              className="fill-warning text-[11px] font-semibold"
            >
              {t('armLabel')}
            </text>
          </g>
        ) : null}
        <line
          x1={P.x}
          y1={P.y}
          x2={E.x}
          y2={E.y}
          className="stroke-warning"
          strokeWidth={2.5}
          markerEnd="url(#lv-arrow)"
        />
        <g onPointerDown={onDown('d')} className="pointer-events-auto cursor-grab touch-none">
          <rect x={E.x - 7} y={E.y - 7} width={14} height={14} rx={3} className="fill-warning" />
        </g>
        <text x={E.x + 12} y={E.y + 4} className="fill-text text-[11px] font-semibold">
          {hide.force || state.dyn.F === undefined ? 'F = ?' : `F = ${fmtNum(state.dyn.F, 3)}`}
        </text>
      </g>
    );
  }

  const O = at(pivot);
  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className={`block w-full select-none ${broken ? 'opacity-60' : ''}`}
        role="img"
        aria-label={t('sceneLabel')}
        data-testid="lever-scene"
        data-tilt={tilt}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <defs>
          <marker
            id="lv-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" className="fill-warning" />
          </marker>
        </defs>
        <line
          x1={pad / 2}
          y1={H - 18}
          x2={W - pad / 2}
          y2={H - 18}
          className="stroke-text-muted"
          strokeWidth={3}
        />
        {/* Stops under both ends: an unbalanced lever rests on one of them. */}
        {[
          { x: pad, d: px(pivot) - pad },
          { x: W - pad, d: W - pad - px(pivot) },
        ].map(({ x, d }) => {
          const top = Math.min(H - 30, by + d * Math.sin((LEVER_STOP_DEG * Math.PI) / 180) + 4);
          return (
            <rect
              key={x}
              x={x - 5}
              y={top}
              width={10}
              height={H - 18 - top}
              className="fill-border"
            />
          );
        })}
        {/* The support: a prism on a post. */}
        <g
          data-testid="lever-support"
          onPointerDown={onDown('p')}
          className="cursor-grab touch-none"
        >
          <path
            d={`M${O.x} ${O.y + 4} L${O.x - 14} ${O.y + 30} L${O.x + 14} ${O.y + 30} Z`}
            className={hide.pivot ? 'fill-warning' : 'fill-text'}
          />
          <line
            x1={O.x}
            y1={O.y + 30}
            x2={O.x}
            y2={H - 18}
            className="stroke-text"
            strokeWidth={3}
          />
          {hide.pivot ? (
            <text x={O.x + 18} y={O.y + 26} className="fill-text text-[11px] font-semibold">
              ?
            </text>
          ) : null}
        </g>
        <line
          x1={L0.x}
          y1={L0.y}
          x2={L1.x}
          y2={L1.y}
          className={broken ? 'stroke-danger' : 'stroke-accent'}
          strokeWidth={8}
          strokeLinecap="round"
          data-testid="lever-beam"
        />
        {ticks}
        {state.beamMass > 0 ? (
          <g data-testid="lever-beam-weight">
            <line
              x1={at(state.L / 2).x}
              y1={at(state.L / 2).y}
              x2={at(state.L / 2).x}
              y2={at(state.L / 2).y + 40}
              className="stroke-text-muted"
              strokeWidth={2}
              markerEnd="url(#lv-arrow)"
            />
            <text
              x={at(state.L / 2).x + 6}
              y={at(state.L / 2).y + 36}
              className="fill-text-muted text-[11px]"
            >
              {'Mg'}
            </text>
          </g>
        ) : null}
        {weightEls}
        {dynEl}
      </svg>
    </div>
  );
}
