'use client';

import {
  bestRange,
  G_CHOICES,
  INSTRUMENTS,
  readInstrument,
  type InstrumentSpec,
} from '@knj/lab-kit';
import {
  ARCH_BODIES_MAX,
  ARCH_RHO_MAX,
  ARCH_SUPPORTS,
  archFill,
  archimedes,
  archSolveState,
  type ArchFill,
  type ArchState,
  type ArchSupport,
} from '@knj/physics';
import { fmtNum, InstrumentDial, LabCard, LabCards, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
  type ReactNode,
} from 'react';
import { Readout, Select } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.archimedes'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

/** The kit dynamometer plus ranges for heavy bodies. */
const DYNAMOMETER: InstrumentSpec = {
  ...INSTRUMENTS.dynamometer,
  ranges: [
    ...INSTRUMENTS.dynamometer.ranges,
    { max: 200, division: 2 },
    { max: 1000, division: 10 },
  ],
};

/** Liquids of the school tables, kg/m³. */
const LIQUIDS = [
  ['water', 1000],
  ['sea', 1030],
  ['oil', 900],
  ['kerosene', 800],
  ['petrol', 710],
  ['mercury', 13600],
] as const;
const LAYER_LIQUIDS = LIQUIDS.filter(([id]) => ['oil', 'kerosene', 'petrol'].includes(id));
/** Materials of the bodies, kg/m³. */
const MATERIALS = [
  ['cork', 240],
  ['wood4', 400],
  ['wood6', 600],
  ['wood8', 800],
  ['ice', 900],
  ['aluminium', 2700],
  ['iron', 7800],
  ['lead', 11300],
] as const;
/** Salt makes water denser up to a saturated brine. */
const SALT_STEP = 20;
const BRINE = 1200;
const LOAD_STEP = 0.1;

const presetOf = (list: readonly (readonly [string, number])[], rho: number) =>
  list.find(([, r]) => Math.abs(r - rho) < 1e-9)?.[0] ?? 'custom';

/** ArchSupport → i18n key. */
const supportKey = (s: ArchSupport) => `supports.${s}` as const;

/** Ф-15 «Закон Архимеда и плавание тел» (lab specification, ADR-0017). */
export default function ArchimedesLab(props: KitViewProps<ArchState>) {
  const t = useTranslations('labs.kit.archimedes');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={archimedes}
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

/** Groups of values that give each other away (one from the other in a step). */
const GROUPS = [
  ['FA', 'mL'],
  ['Pw', 'T'],
  ['h', 'dh'],
  ['d', 'above', 'share'],
  ['V', 'Vsub'],
];

function Scene({
  state,
  setState,
  values,
  blocked,
  hidden,
  t,
  k,
}: {
  state: ArchState;
  setState: (s: ArchState) => void;
  values: Record<string, number>;
  blocked: boolean;
  hidden: string | null;
  t: T;
  k: K;
}) {
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const answer = hidden ? values[hidden] : undefined;
  // In task mode the asked value is not shown anywhere: neither its readout, nor a readout that
  // equals it, nor a value it follows from in one step (F_A from the mass of the displaced liquid).
  const hide = (name: string) => {
    if (!hidden) return false;
    if (name === hidden) return true;
    if (GROUPS.some((g) => g.includes(hidden) && g.includes(name))) return true;
    const v = values[name];
    return (
      answer !== undefined &&
      v !== undefined &&
      Math.abs(Math.abs(v) - Math.abs(answer)) <= 1e-6 * Math.max(1, Math.abs(answer))
    );
  };
  const set = (p: Partial<ArchState>) => {
    setRange(null);
    setState({ ...state, ...p });
  };
  const result = blocked ? null : archSolveState(state);
  const [range, setRange] = useState<number | null>(null);
  const T = values.T ?? 0;
  const dynHidden = hide('T') || hide('Pw') || hide('P');
  const rng = range ?? bestRange(DYNAMOMETER, Math.max(values.P ?? 0, T));
  const dyn = readInstrument(DYNAMOMETER, dynHidden ? 0 : T, rng);

  const cm = (x: number | undefined, d = 1) =>
    x === undefined ? '—' : `${fmtNum(x * 100, d)} ${u('cm')}`;
  const cm3 = (x: number | undefined) =>
    x === undefined ? '—' : `${fmtNum(x * 1e6, 1)} ${u('cm3')}`;
  const show = (key: string, text: string) =>
    hide(key) ? '?' : values[key] === undefined ? '—' : text;
  const num = (key: string, unit: string, d = 2) =>
    show(key, `${fmtNum(values[key] ?? 0, d)} ${unit}`);

  const liquid = presetOf(LIQUIDS, state.rhoL);
  const salty =
    state.rhoL >= 1000 &&
    state.rhoL < BRINE &&
    (liquid === 'water' || liquid === 'custom' || liquid === 'sea');
  const material = presetOf(MATERIALS, state.rho);
  const rhoHidden = hidden === 'rho';
  const rhoLHidden = hidden === 'rhoL';
  const sizeHidden = hidden === 'V';

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <Drawing
            state={state}
            result={result}
            hide={hide}
            setDip={(dip) => set({ dip })}
            dynShare={dynHidden ? 0 : Math.min(1, T / DYNAMOMETER.ranges[rng]!.max)}
            t={t}
            u={u}
          />
          <p className="text-xs text-text-muted">{t(`hint.${state.support}`)}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {state.support === 'thread' ? (
              <InstrumentDial
                name={t('dynamometer')}
                symbol="P"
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
            <div className="flex flex-col gap-3">
              <Readout label={t('scales')} testId="arch-scales-readout">
                {show('scale', `${fmtNum((values.scale ?? 0) * 1000, 0)} ${u('g')}`)}
              </Readout>
              <Readout label={t('ruler')} testId="arch-level-readout">
                {show('h', cm(values.h))}
              </Readout>
              <Readout label={t('spill')} testId="arch-spill-readout">
                {hide('spilled') ? '?' : values.spilled ? cm3(values.spilled) : `0 ${u('cm3')}`}
              </Readout>
            </div>
          </div>
        </section>
      }
      panelTitle={t('params')}
      panel={
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-3" aria-labelledby="arch-liquid-h">
            <h2 id="arch-liquid-h" className="text-sm font-semibold">
              {t('liquidTitle')}
            </h2>
            <div className="flex flex-wrap items-end gap-3">
              {rhoLHidden ? (
                <Readout label={t('liquid')} testId="arch-liquid-hidden">
                  ?
                </Readout>
              ) : (
                <>
                  <Select
                    label={t('liquid')}
                    value={liquid}
                    options={[
                      ...LIQUIDS.map(([id, r]) => ({
                        value: id as string,
                        label: `${t(`liquids.${id}`)}, ${fmtNum(r, 0)} ${u('kgm3')}`,
                      })),
                      { value: 'custom', label: t('custom') },
                    ]}
                    onChange={(id) => {
                      const r = LIQUIDS.find(([x]) => x === id)?.[1];
                      if (r !== undefined) set({ rhoL: r });
                    }}
                    testId="arch-liquid"
                  />
                  <NumField
                    label={t('rhoL')}
                    unit={u('kgm3')}
                    value={state.rhoL}
                    min={50}
                    max={ARCH_RHO_MAX}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ rhoL: v })}
                    testId="arch-rhoL"
                  />
                </>
              )}
              {salty && !rhoLHidden ? (
                <button
                  type="button"
                  className="min-h-11 rounded-md border border-border px-3 text-sm hover:bg-surface"
                  onClick={() => set({ rhoL: Math.min(BRINE, state.rhoL + SALT_STEP) })}
                  data-testid="arch-salt"
                >
                  {t('salt')}
                </button>
              ) : null}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={state.layer.on}
                onChange={(e) => set({ layer: { ...state.layer, on: e.target.checked } })}
                data-testid="arch-layer-on"
              />
              {t('layerOn')}
            </label>
            {state.layer.on ? (
              <div className="flex flex-wrap items-end gap-3">
                <Select
                  label={t('layerLiquid')}
                  value={presetOf(LAYER_LIQUIDS, state.layer.rho)}
                  options={[
                    ...LAYER_LIQUIDS.map(([id, r]) => ({
                      value: id as string,
                      label: `${t(`liquids.${id}`)}, ${fmtNum(r, 0)} ${u('kgm3')}`,
                    })),
                    { value: 'custom', label: t('custom') },
                  ]}
                  onChange={(id) => {
                    const r = LAYER_LIQUIDS.find(([x]) => x === id)?.[1];
                    if (r !== undefined) set({ layer: { ...state.layer, rho: r } });
                  }}
                  testId="arch-layer-liquid"
                />
                <NumField
                  label={t('layerH')}
                  unit={u('cm')}
                  value={state.layer.h * 100}
                  max={1000}
                  allowEmpty={false}
                  onChange={(v) =>
                    v !== undefined && set({ layer: { ...state.layer, h: v / 100 } })
                  }
                  testId="arch-layer-h"
                />
              </div>
            ) : null}
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="arch-body-h">
            <h2 id="arch-body-h" className="text-sm font-semibold">
              {t('bodyTitle')}
            </h2>
            <div className="flex flex-wrap items-end gap-3">
              {rhoHidden ? (
                <Readout label={t('material')} testId="arch-material-hidden">
                  ?
                </Readout>
              ) : (
                <>
                  <Select
                    label={t('material')}
                    value={material}
                    options={[
                      ...MATERIALS.map(([id, r]) => ({
                        value: id as string,
                        label: `${t(`materials.${id}`)}, ${fmtNum(r, 0)} ${u('kgm3')}`,
                      })),
                      { value: 'custom', label: t('custom') },
                    ]}
                    onChange={(id) => {
                      const r = MATERIALS.find(([x]) => x === id)?.[1];
                      if (r !== undefined) set({ rho: r });
                    }}
                    testId="arch-material"
                  />
                  <NumField
                    label={t('rho')}
                    unit={u('kgm3')}
                    value={state.rho}
                    min={50}
                    max={ARCH_RHO_MAX}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ rho: v })}
                    testId="arch-rho"
                  />
                </>
              )}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              {sizeHidden ? (
                <Readout label={t('size')} testId="arch-size-hidden">
                  ?
                </Readout>
              ) : (
                <>
                  <NumField
                    label={t('a')}
                    unit={u('cm')}
                    value={state.a * 100}
                    min={0.1}
                    max={5000}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ a: v / 100 })}
                    testId="arch-a"
                  />
                  <NumField
                    label={t('hb')}
                    unit={u('cm')}
                    value={state.hb * 100}
                    min={0.1}
                    max={5000}
                    allowEmpty={false}
                    onChange={(v) => v !== undefined && set({ hb: v / 100 })}
                    testId="arch-hb"
                  />
                </>
              )}
              <NumField
                label={t('cavity')}
                unit={u('cm3')}
                value={state.cavity * 1e6}
                max={1e12}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ cavity: v / 1e6 })}
                testId="arch-cavity"
              />
              <NumField
                label={t('n')}
                value={state.n}
                min={1}
                max={ARCH_BODIES_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ n: Math.round(v) })}
                testId="arch-n"
              />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <NumField
                label={t('load')}
                unit={u('kg')}
                value={state.load}
                max={1e6}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ load: v })}
                testId="arch-load"
              />
              <button
                type="button"
                className="min-h-11 rounded-md border border-border px-3 text-sm hover:bg-surface"
                onClick={() => set({ load: Number((state.load + LOAD_STEP).toFixed(6)) })}
                data-testid="arch-load-plus"
              >
                {t('loadPlus')}
              </button>
              <button
                type="button"
                className="min-h-11 rounded-md border border-border px-3 text-sm hover:bg-surface disabled:opacity-50"
                disabled={state.load <= 0}
                onClick={() =>
                  set({ load: Math.max(0, Number((state.load - LOAD_STEP).toFixed(6))) })
                }
                data-testid="arch-load-minus"
              >
                {t('loadMinus')}
              </button>
            </div>
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="arch-setup-h">
            <h2 id="arch-setup-h" className="text-sm font-semibold">
              {t('setupTitle')}
            </h2>
            <div className="flex flex-wrap items-end gap-3">
              <Select
                label={t('support')}
                value={state.support}
                options={ARCH_SUPPORTS.map((s) => ({ value: s, label: t(supportKey(s)) }))}
                onChange={(support) => set({ support })}
                testId="arch-support"
              />
              <Select
                label="g"
                value={String(state.g)}
                options={[...new Set([...G_CHOICES, state.g])].map((g) => ({
                  value: String(g),
                  label: `${fmtNum(g, 1)} ${u('mps2')}`,
                }))}
                onChange={(g) => set({ g: Number(g) })}
                testId="arch-g"
              />
            </div>
            {state.support === 'thread' ? (
              <label className="flex flex-col gap-1 text-xs text-text-muted">
                {t('dip', { p: fmtNum(state.dip * 100, 0) })}
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(state.dip * 100)}
                  onChange={(e) => set({ dip: Number(e.target.value) / 100 })}
                  className="min-h-11 accent-accent"
                  data-testid="arch-dip"
                />
              </label>
            ) : null}
            <div className="flex flex-wrap items-end gap-3">
              <NumField
                label={t('S')}
                unit={u('cm2')}
                value={state.S * 1e4}
                min={1}
                max={1e8}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ S: v / 1e4 })}
                testId="arch-S"
              />
              <NumField
                label={t('H')}
                unit={u('cm')}
                value={state.H * 100}
                min={1}
                max={10000}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ H: v / 100 })}
                testId="arch-H"
              />
              <NumField
                label={t('h0')}
                unit={u('cm')}
                value={state.h0 * 100}
                max={10000}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ h0: v / 100 })}
                testId="arch-h0"
              />
            </div>
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t('results')}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="arch-values">
                <Readout label={t('value.FA')} testId="readout-FA">
                  {num('FA', u('N'))}
                </Readout>
                <Readout label={t('value.P')} testId="readout-P">
                  {num('P', u('N'))}
                </Readout>
                {values.Pw !== undefined ? (
                  <Readout label={t('value.Pw')} testId="readout-Pw">
                    {num('Pw', u('N'))}
                  </Readout>
                ) : null}
                {values.F !== undefined ? (
                  <Readout label={t('value.F')} testId="readout-F">
                    {num('F', u('N'))}
                  </Readout>
                ) : null}
                {values.N !== undefined ? (
                  <Readout label={t('value.N')} testId="readout-N">
                    {num('N', u('N'))}
                  </Readout>
                ) : null}
                <Readout label={t('value.V')} testId="readout-V">
                  {show('V', cm3(values.V))}
                </Readout>
                <Readout label={t('value.Vsub')} testId="readout-Vsub">
                  {show('Vsub', cm3(values.Vsub))}
                </Readout>
                <Readout label={t('value.mL')} testId="readout-mL">
                  {show('mL', `${fmtNum((values.mL ?? 0) * 1000, 1)} ${u('g')}`)}
                </Readout>
                <Readout label={t('value.share')} testId="readout-share">
                  {num('share', '%', 1)}
                </Readout>
                <Readout label={t('value.rho')} testId="readout-rho">
                  {num('rho', u('kgm3'), 0)}
                </Readout>
                <Readout label={t('value.dh')} testId="readout-dh">
                  {show('dh', cm(values.dh, 2))}
                </Readout>
                <Readout label={t('value.above')} testId="readout-above">
                  {show('above', cm(values.above, 2))}
                </Readout>
                <Readout label={t('value.mMax')} testId="readout-mMax">
                  {num('mMax', u('kg'), 3)}
                </Readout>
              </div>
            </section>
          </LabCard>
        </LabCards>
      }
    />
  );
}

// ---------- motion

/** A damped approach to the target: the body bobs and settles at the exact position. */
function useSettling(target: number, scale: number) {
  const [v, setV] = useState(target);
  const st = useRef({ x: target, vel: 0 });
  useEffect(() => {
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const s = st.current;
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;
      if (reduce) {
        s.x = target;
        s.vel = 0;
      } else {
        const w = 8;
        const acc = -w * w * (s.x - target) - 2 * 0.25 * w * s.vel;
        s.vel += acc * dt;
        s.x += s.vel * dt;
      }
      const done = Math.abs(s.x - target) < 2e-4 * scale && Math.abs(s.vel) < 2e-3 * scale;
      if (done) {
        s.x = target;
        s.vel = 0;
      }
      setV(s.x);
      if (!done) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, scale]);
  return v;
}

// ---------- drawing

const tone = (rho: number) =>
  rho < 300
    ? 'fill-warning/30 stroke-warning'
    : rho < 850
      ? 'fill-warning/50 stroke-warning'
      : rho < 1000
        ? 'fill-info/15 stroke-info'
        : rho < 5000
          ? 'fill-text/20 stroke-text'
          : rho < 10000
            ? 'fill-text/45 stroke-text'
            : 'fill-text/65 stroke-text';
const liquidTone = (rho: number) =>
  rho > 5000 ? 'fill-text-muted/50' : rho < 950 ? 'fill-warning/25' : 'fill-info/30';

function Drawing({
  state,
  result,
  hide,
  setDip,
  dynShare,
  t,
  u,
}: {
  state: ArchState;
  result: ReturnType<typeof archSolveState> | null;
  hide: (name: string) => boolean;
  setDip: (dip: number) => void;
  /** Dynamometer reading as a share of its range (0 when hidden). */
  dynShare: number;
  t: T;
  u: (x: string) => string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef(false);
  const HS = 440;
  const y0 = HS - 46;
  const w = Math.sqrt(state.S);
  const thread = state.support === 'thread';
  // Room above the vessel: the dynamometer, the rod, or just the floating part and the load.
  const top = thread ? 112 : state.support === 'push' ? 56 : 40;
  const extent = state.H + (thread ? state.hb : 0.4 * state.hb);
  const PX = Math.max(1e-6, Math.min((y0 - top) / extent, (W * 0.5) / w));
  const cx = Math.min(W * 0.45, W - 90 - (w * PX) / 2);
  const vx0 = cx - (w * PX) / 2;
  const vx1 = cx + (w * PX) / 2;
  const Y = (h: number) => y0 - h * PX;
  const zTarget = result ? result.fill.z : state.H + 0.2 * state.hb;
  const z = useSettling(zTarget, extent);
  const fill: ArchFill | null = result ? archFill(state, Math.max(0, z)) : null;
  const h1 = fill ? fill.h1 : Math.min(state.H, state.h0);
  const h2 = fill ? fill.h2 : Math.min(state.H, state.h0 + (state.layer.on ? state.layer.h : 0));
  const h00 = state.h0 + (state.layer.on ? state.layer.h : 0);
  const bodyW = state.n * state.a * PX;
  const bx0 = cx - bodyW / 2;
  const bTop = Y(z + state.hb);
  const bBot = Y(z);
  const hookY = 100;

  const toDip = (e: RPointerEvent) => {
    if (!result || !fill) return;
    const r = svg.current!.getBoundingClientRect();
    const y = (e.clientY - r.top) * (HS / r.height);
    // The pointer holds the middle of the body: its bottom is half a body lower.
    const bottom = (y0 - y) / PX - state.hb / 2;
    setDip(Math.min(1, Math.max(0, Math.round(((fill.h2 - bottom) / state.hb) * 100) / 100)));
  };

  // Ruler on the left wall: a tick every centimetre (or 5, 10 cm when small).
  const step = [0.01, 0.05, 0.1, 0.5, 1, 5].find((s) => s * PX >= 5) ?? 10;
  const ticks: ReactNode[] = [];
  for (let i = 0; i * step <= state.H + 1e-9; i++) {
    const y = Y(i * step);
    const big = i % 5 === 0;
    ticks.push(
      <g key={i}>
        <line x1={vx0 - (big ? 10 : 6)} x2={vx0} y1={y} y2={y} className="stroke-text-muted" />
        {big ? (
          <text x={vx0 - 13} y={y + 3} textAnchor="end" className="fill-text-muted text-[10px]">
            {fmtNum(i * step * 100, 0)}
          </text>
        ) : null}
      </g>,
    );
  }

  const W_ = result ? result.M * state.g : 0;
  const FA = fill ? fill.FA : 0;
  const fMax = Math.max(W_, FA, 1e-9);
  const bcx = cx;
  const bcy = (bTop + bBot) / 2;
  const upLen = Math.max(14, Math.min(18 + 52 * (FA / fMax), bcy - 26));
  const downLen = Math.max(14, Math.min(18 + 52 * (W_ / fMax), y0 - 2 - bcy));
  const spilled = result?.fill.spilled ?? 0;
  const catchX = Math.min(W - 60, vx1 + 26);
  const catchH = spilled > 0 ? Math.min(34, 6 + 28 * Math.min(1, spilled / (state.S * 0.02))) : 0;

  return (
    <div ref={ref} className="w-full">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${HS}`}
        width="100%"
        height={HS}
        role="img"
        aria-label={t('sceneLabel')}
        data-testid="arch-scene"
        data-pose={result?.pose ?? 'none'}
        data-z={result ? result.fill.z.toFixed(6) : ''}
        data-level={result ? result.fill.h2.toFixed(6) : ''}
        onPointerMove={(e) => drag.current && toDip(e)}
        onPointerUp={() => (drag.current = false)}
        onPointerLeave={() => (drag.current = false)}
        className="touch-none select-none"
      >
        {/* Stand with the dynamometer or the rod. */}
        {state.support !== 'free' ? (
          <g>
            <line
              x1={cx - 70}
              x2={cx + 70}
              y1={12}
              y2={12}
              className="stroke-text"
              strokeWidth={4}
            />
            {state.support === 'thread' ? (
              <g data-testid="arch-dyn">
                <rect
                  x={cx - 10}
                  y={16}
                  width={20}
                  height={hookY - 26}
                  rx={4}
                  className="fill-surface stroke-border"
                />
                <line x1={cx} x2={cx} y1={12} y2={16} className="stroke-text" strokeWidth={2} />
                {Array.from({ length: 6 }, (_, i) => (
                  <line
                    key={i}
                    x1={cx - 6}
                    x2={cx + 6}
                    y1={22 + ((hookY - 40) * i) / 5}
                    y2={22 + ((hookY - 40) * i) / 5}
                    className="stroke-border"
                  />
                ))}
                <rect
                  x={cx - 8}
                  y={20 + (hookY - 40) * dynShare - 1.5}
                  width={16}
                  height={3}
                  className="fill-danger"
                  data-testid="arch-dyn-pointer"
                />
                <line
                  x1={cx}
                  x2={cx}
                  y1={hookY - 10}
                  y2={Math.min(bTop, y0)}
                  className="stroke-text"
                  strokeWidth={1.2}
                />
                <circle cx={cx} cy={hookY - 10} r={3} className="fill-none stroke-text" />
              </g>
            ) : (
              <g data-testid="arch-rod">
                <rect
                  x={cx - 3}
                  y={12}
                  width={6}
                  height={Math.max(0, bTop - 12)}
                  className="fill-text-muted"
                />
                <text
                  x={cx + 8}
                  y={Math.max(30, bTop - 20)}
                  className="fill-text text-xs font-semibold"
                >
                  F
                </text>
              </g>
            )}
          </g>
        ) : null}

        {/* Vessel, liquids, initial level. */}
        <rect
          x={vx0}
          y={Y(h1)}
          width={vx1 - vx0}
          height={Math.max(0, y0 - Y(h1))}
          className={liquidTone(state.rhoL)}
          data-testid="arch-liquid-fill"
        />
        {state.layer.on ? (
          <rect
            x={vx0}
            y={Y(h2)}
            width={vx1 - vx0}
            height={Math.max(0, Y(h1) - Y(h2))}
            className={liquidTone(state.layer.rho)}
            data-testid="arch-layer-fill"
          />
        ) : null}
        <line
          x1={vx0}
          x2={vx1}
          y1={Y(h00)}
          y2={Y(h00)}
          strokeDasharray="4 4"
          className="stroke-text-muted"
        />
        <text x={vx0 + 4} y={Y(h00) - 3} className="fill-text-muted text-[10px]">
          {t('levelBefore')}
        </text>

        {/* Bodies and the load. */}
        <g
          data-testid="arch-body"
          onPointerDown={(e) => {
            if (state.support !== 'thread') return;
            (e.target as Element).setPointerCapture?.(e.pointerId);
            drag.current = true;
          }}
          className={state.support === 'thread' ? 'cursor-grab' : undefined}
        >
          {Array.from({ length: state.n }, (_, i) => (
            <g key={i}>
              <rect
                x={bx0 + i * state.a * PX}
                y={bTop}
                width={state.a * PX}
                height={state.hb * PX}
                className={tone(state.rho)}
                strokeWidth={1.2}
              />
              {state.cavity > 0 ? (
                <rect
                  x={bx0 + i * state.a * PX + state.a * PX * 0.25}
                  y={bTop + state.hb * PX * 0.25}
                  width={state.a * PX * 0.5}
                  height={state.hb * PX * 0.5}
                  strokeDasharray="3 2"
                  className="fill-bg stroke-text-muted"
                />
              ) : null}
            </g>
          ))}
          {state.load > 0 ? (
            <g data-testid="arch-load-box">
              <rect
                x={cx - Math.min(bodyW, 40) / 2}
                y={bTop - 16}
                width={Math.min(bodyW, 40)}
                height={16}
                rx={2}
                className="fill-danger/70 stroke-danger"
              />
              <text
                x={cx + Math.min(bodyW, 40) / 2 + 4}
                y={bTop - 4}
                className="fill-text text-[10px]"
              >
                {fmtNum(state.load * 1000, 0)} {u('g')}
              </text>
            </g>
          ) : null}
        </g>

        {/* Liquid in front: the part of the body under the surface looks tinted. */}
        <rect
          x={vx0}
          y={Y(h2)}
          width={vx1 - vx0}
          height={Math.max(0, y0 - Y(h2))}
          className="pointer-events-none fill-info/10"
        />
        <line
          x1={vx0}
          x2={vx1}
          y1={Y(h2)}
          y2={Y(h2)}
          className="stroke-info"
          strokeWidth={1.5}
          data-testid="arch-surface"
        />

        {/* Forces on the body. */}
        {result ? (
          <g className="pointer-events-none">
            <line
              x1={bcx - 8}
              x2={bcx - 8}
              y1={bcy}
              y2={bcy - upLen}
              className="stroke-info"
              strokeWidth={2.5}
              markerEnd="url(#arch-up)"
            />
            <text
              x={bcx - 14}
              y={bcy - upLen - 4}
              textAnchor="end"
              className="fill-info text-xs font-semibold"
            >
              {'F'}
              <tspan baselineShift="sub" className="text-[9px]">
                {'A'}
              </tspan>
            </text>
            <line
              x1={bcx + 8}
              x2={bcx + 8}
              y1={bcy}
              y2={bcy + downLen}
              className="stroke-danger"
              strokeWidth={2.5}
              markerEnd="url(#arch-down)"
            />
            <text x={bcx + 14} y={bcy + downLen + 10} className="fill-danger text-xs font-semibold">
              {'mg'}
            </text>
          </g>
        ) : null}
        <defs>
          <marker
            id="arch-up"
            viewBox="0 0 10 10"
            refX="5"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" className="fill-info" />
          </marker>
          <marker
            id="arch-down"
            viewBox="0 0 10 10"
            refX="5"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" className="fill-danger" />
          </marker>
        </defs>

        {/* Walls, spout, ruler. */}
        <path
          d={`M${vx0},${Y(state.H)} L${vx0},${y0} L${vx1},${y0} L${vx1},${Y(state.H)}`}
          className="fill-none stroke-text"
          strokeWidth={2}
        />
        <path d={`M${vx1},${Y(state.H)} l14,8`} className="fill-none stroke-text" strokeWidth={2} />
        {ticks}
        <text
          x={vx0 - 13}
          y={Y(state.H) - 8}
          textAnchor="end"
          className="fill-text-muted text-[10px]"
        >
          {u('cm')}
        </text>

        {/* Catch beaker for the overflow. */}
        <g data-testid="arch-spill">
          {spilled > 0 ? (
            <path
              d={`M${vx1 + 14},${Y(state.H) + 8} Q${catchX + 12},${Y(state.H) + 30} ${catchX + 18},${y0 - 30}`}
              className="fill-none stroke-info"
              strokeWidth={2}
              strokeDasharray="2 3"
            />
          ) : null}
          <rect x={catchX} y={y0 - catchH} width={36} height={catchH} className="fill-info/40" />
          <path
            d={`M${catchX},${y0 - 34} L${catchX},${y0} L${catchX + 36},${y0} L${catchX + 36},${y0 - 34}`}
            className="fill-none stroke-text"
            strokeWidth={1.5}
          />
          <text
            x={catchX + 18}
            y={y0 + 14}
            textAnchor="middle"
            className="fill-text-muted text-[10px]"
          >
            {t('catch')}
          </text>
        </g>

        {/* Scales under the vessel. */}
        <g data-testid="arch-scales">
          <rect x={vx0 - 8} y={y0} width={vx1 - vx0 + 16} height={8} className="fill-text-muted" />
          <rect
            x={cx - 34}
            y={y0 + 10}
            width={68}
            height={22}
            rx={3}
            className="fill-surface stroke-border"
          />
          <text x={cx} y={y0 + 25} textAnchor="middle" className="fill-text text-xs font-semibold">
            {result && !hide('scale')
              ? `${fmtNum((result.fill.V1 * state.rhoL + result.fill.V2 * (state.layer.on ? state.layer.rho : state.rhoL) + (result.M * state.g - result.up) / state.g) * 1000, 0)} ${u('g')}`
              : '?'}
          </text>
        </g>
      </svg>
    </div>
  );
}
