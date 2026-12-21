'use client';

import {
  blurSpot,
  characteristicRays,
  LENS_D_MAX,
  LENS_F_MAX,
  LENS_MAX,
  lenses,
  runLenses,
  type LensRun,
  type LensState,
} from '@knj/physics';
import { fmtNum, LabCard, LabCards, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useMemo, useState, type PointerEvent as RPointerEvent } from 'react';
import { Readout, Select } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.lenses'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

/** Values that give each other away in one step. */
const GROUPS = [
  ['f', 'fd', 'L', 'H', 'G', 'f1'],
  ['F', 'D', 'Fsys', 'Dsum'],
  ['F2', 'D2', 'Fsys', 'Dsum'],
  ['d'],
];
const IMAGE = GROUPS[0]!;
const POWER = ['F', 'D', 'F2', 'D2', 'Fsys', 'Dsum'];

const BTN =
  'min-h-11 rounded-md border border-border bg-bg px-3 text-sm hover:bg-surface disabled:opacity-50';

/** Ready set-ups of the bench (free mode). */
const SETUPS: Record<string, Partial<LensState>> = {
  converging: { d: 0.3, h: 0.03, lenses: [{ F: 0.1, l: 0 }], screen: true, s: 0.2 },
  diverging: { d: 0.3, h: 0.03, lenses: [{ F: -0.15, l: 0 }], screen: false },
  magnifier: { d: 0.07, h: 0.01, lenses: [{ F: 0.1, l: 0 }], screen: false },
  projector: { d: 0.11, h: 0.01, lenses: [{ F: 0.1, l: 0 }], screen: true, s: 1.1 },
  camera: { d: 3, h: 1, lenses: [{ F: 0.05, l: 0 }], screen: true, s: 0.05 },
  telescope: {
    d: 5,
    h: 0.5,
    lenses: [
      { F: 0.5, l: 0 },
      { F: 0.05, l: 0.55 },
    ],
    screen: false,
  },
};

/** Ф-36 «Линзы и оптические приборы» (lab specification, ADR-0017). */
export default function LensesLab(props: KitViewProps<LensState>) {
  const t = useTranslations('labs.kit.lenses');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={lenses}
      {...props}
      render={({ state, setState, solution, hidden, conceal, mode }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
          hidden={hidden}
          conceal={conceal}
          free={mode === 'free'}
          t={t}
          k={k}
        />
      )}
    />
  );
}

const round = (x: number) => Math.round(x * 1e6) / 1e6;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function Scene({
  state,
  setState,
  values,
  hidden,
  conceal,
  free,
  t,
  k,
}: {
  state: LensState;
  setState: (s: LensState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  free: boolean;
  t: T;
  k: K;
}) {
  const run = useMemo(() => runLenses(state), [state]);
  const set = (p: Partial<LensState>) => setState({ ...state, ...p });
  const u = (x: string) => k(`units.${x}` as 'units.m');

  // In task mode the asked value is not shown anywhere: neither its readout, nor one that gives it
  // away in a step; the rays, the image and the ruler stay hidden until the answer is accepted.
  // The given values (F, d, the gaps) are lengths too: the fields and the chain table hide only
  // the asked value and its group, the results also everything of the same kind (conceal).
  const given = (name: string) =>
    !!hidden && (name === hidden || GROUPS.some((g) => g.includes(hidden) && g.includes(name)));
  const hide = (name: string) => given(name) || (!!hidden && conceal(name));
  const hideGeometry = !!hidden;
  const hideImage = !!hidden && (IMAGE.includes(hidden) || POWER.includes(hidden));
  const show = (key: string, scale: number, unit: string, digits = 3) =>
    hide(key)
      ? '?'
      : values[key] === undefined
        ? '—'
        : `${fmtNum(values[key]! * scale, digits)}${unit ? ` ${unit}` : ''}`;

  const setLens = (i: number, p: Partial<LensState['lenses'][number]>) =>
    set({ lenses: state.lenses.map((L, j) => (j === i ? { ...L, ...p } : L)) });
  const last = run.steps[run.steps.length - 1];
  const spot = blurSpot(run);
  const screenText =
    !state.screen || !last
      ? '—'
      : last.f === null
        ? t('screenParallel')
        : last.f < 0
          ? t('screenNothing')
          : values.sharp === 1
            ? t('screenSharp')
            : t('screenBlur', { spot: fmtNum(spot * 1000, 1) });

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <Bench
            state={state}
            setState={setState}
            run={run}
            free={free}
            hideGeometry={hideGeometry}
            hideImage={hideImage}
            hidePower={!!hidden && POWER.includes(hidden)}
            t={t}
            u={u}
          />
          {free ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('setups')}>
              {Object.keys(SETUPS).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={BTN}
                  onClick={() => set({ ...SETUPS[key]! })}
                  data-testid={`lens-setup-${key}`}
                >
                  {t(`setup.${key}` as 'setup.converging')}
                </button>
              ))}
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Readout label={t('value.f')} testId="readout-f">
              {show('f', 100, u('cm'))}
            </Readout>
            <Readout label={t('value.kind')} testId="readout-kind">
              {hide('f') || values.real === undefined
                ? hide('f')
                  ? '?'
                  : '—'
                : values.real === 1
                  ? t('real')
                  : t('virtual')}
            </Readout>
            <Readout label={t('value.G')} testId="readout-G">
              {show('G', 1, '')}
            </Readout>
            <Readout label={t('value.H')} testId="readout-H">
              {show('H', 100, u('cm'))}
            </Readout>
            <Readout label={t('value.D')} testId="readout-D">
              {show('D', 1, u('dpt'))}
            </Readout>
            {values.Dsum !== undefined ? (
              <Readout label={t('value.Dsum')} testId="readout-Dsum">
                {show('Dsum', 1, u('dpt'))}
              </Readout>
            ) : null}
            {state.lenses.length > 1 ? (
              <Readout label={t('value.f1')} testId="readout-f1">
                {show('f1', 100, u('cm'))}
              </Readout>
            ) : null}
            <Readout label={t('value.screen')} testId="readout-screen">
              {hideImage && state.screen ? '?' : screenText}
            </Readout>
          </div>
        </section>
      }
      panel={
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="lens-params">
            <h2 id="lens-params" className="text-sm font-semibold">
              {t('params')}
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              <NumField
                label={t('h')}
                unit={u('cm')}
                value={given('h') ? undefined : round(state.h * 100)}
                min={0.1}
                max={100}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ h: v / 100 })}
                testId="lens-h"
              />
              <Select
                label={t('power')}
                value={state.useD ? 'D' : 'F'}
                options={[
                  { value: 'F', label: t('powerF') },
                  { value: 'D', label: t('powerD') },
                ]}
                onChange={(v) => set({ useD: v === 'D' })}
                testId="lens-power"
              />
            </div>
            {state.lenses.map((L, i) => {
              const name = i === 0 ? '' : String(i + 1);
              const hidePow = given(`F${name}`) || given(`D${name}`);
              return (
                <fieldset
                  key={i}
                  className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2"
                  data-testid={`lens-${i + 1}`}
                >
                  <legend className="px-1 text-xs font-semibold">{t('lens', { n: i + 1 })}</legend>
                  {state.useD ? (
                    <NumField
                      label={t('D')}
                      unit={u('dpt')}
                      value={hidePow ? undefined : round(1 / L.F)}
                      min={-100}
                      max={100}
                      allowEmpty={false}
                      onChange={(v) => v !== undefined && v !== 0 && setLens(i, { F: 1 / v })}
                      testId={`lens-D${i + 1}`}
                    />
                  ) : (
                    <NumField
                      label={t('F')}
                      unit={u('cm')}
                      value={hidePow ? undefined : round(L.F * 100)}
                      min={-LENS_F_MAX * 100}
                      max={LENS_F_MAX * 100}
                      allowEmpty={false}
                      onChange={(v) => v !== undefined && setLens(i, { F: v / 100 })}
                      testId={`lens-F${i + 1}`}
                    />
                  )}
                  {i === 0 ? (
                    <NumField
                      label={t('d')}
                      unit={u('cm')}
                      value={given('d') ? undefined : round(state.d * 100)}
                      min={1}
                      max={LENS_D_MAX * 100}
                      allowEmpty={false}
                      onChange={(v) => v !== undefined && set({ d: v / 100 })}
                      testId="lens-d"
                    />
                  ) : (
                    <NumField
                      label={t('l', { n: i })}
                      unit={u('cm')}
                      value={round(L.l * 100)}
                      min={0}
                      max={LENS_D_MAX * 100}
                      allowEmpty={false}
                      onChange={(v) => v !== undefined && setLens(i, { l: v / 100 })}
                      testId={`lens-l${i + 1}`}
                    />
                  )}
                  {i > 0 ? (
                    <button
                      type="button"
                      className={BTN}
                      onClick={() => set({ lenses: state.lenses.filter((_, j) => j !== i) })}
                      data-testid={`lens-remove-${i + 1}`}
                    >
                      {t('remove')}
                    </button>
                  ) : null}
                </fieldset>
              );
            })}
            <button
              type="button"
              className={BTN}
              disabled={state.lenses.length >= LENS_MAX}
              onClick={() =>
                set({ lenses: [...state.lenses, { F: 0.1, l: Math.max(0.1, state.s) }] })
              }
              data-testid="lens-add"
            >
              {t('add')}
            </button>
            <div className="flex flex-wrap items-end gap-2">
              <Select
                label={t('screen')}
                value={state.screen ? 'on' : 'off'}
                options={[
                  { value: 'on', label: t('screenOn') },
                  { value: 'off', label: t('screenOff') },
                ]}
                onChange={(v) => set({ screen: v === 'on' })}
                testId="lens-screen"
              />
              {state.screen ? (
                <NumField
                  label={t('s')}
                  unit={u('cm')}
                  value={round(state.s * 100)}
                  min={1}
                  max={LENS_D_MAX * 100}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ s: v / 100 })}
                  testId="lens-s"
                />
              ) : null}
            </div>
            <p className="text-xs text-text-muted">{t(free ? 'hintDrag' : 'hintTask')}</p>
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t('chain')}</h2>
              <div className="overflow-x-auto">
                <table className="w-full whitespace-nowrap text-sm" data-testid="lens-table">
                  <thead>
                    <tr className="text-left text-xs text-text-muted">
                      <th className="py-1 pr-3 font-normal">{t('lensCol')}</th>
                      <th className="py-1 pr-3 font-normal">{'F'}</th>
                      <th className="py-1 pr-3 font-normal">{'d'}</th>
                      <th className="py-1 font-normal">{'f'}</th>
                    </tr>
                  </thead>
                  <tbody className="font-num tabular-nums">
                    {run.steps.map((st, i) => {
                      const name = i === 0 ? '' : String(i + 1);
                      const isLast = i === run.steps.length - 1;
                      return (
                        <tr key={i}>
                          <td className="py-1 pr-3">{i + 1}</td>
                          <td className="py-1 pr-3">
                            {hide(`F${name}`) ? '?' : `${fmtNum(st.F * 100, 2)} ${u('cm')}`}
                          </td>
                          <td className="py-1 pr-3">
                            {i === 0 && given('d')
                              ? '?'
                              : Number.isFinite(st.d)
                                ? `${fmtNum(st.d * 100, 2)} ${u('cm')}`
                                : '∞'}
                          </td>
                          <td className="py-1">
                            {(isLast && hide('f')) || (i === 0 && hide('f1')) || hideImage
                              ? '?'
                              : st.f === null
                                ? '∞'
                                : `${fmtNum(st.f * 100, 2)} ${u('cm')}`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-text-muted">{t('signs')}</p>
            </section>
          </LabCard>
        </LabCards>
      }
    />
  );
}

// ---------- the bench

type Drag =
  | { kind: 'obj'; x: number }
  | { kind: 'lens'; i: number; x: number }
  | { kind: 'screen'; x: number };

/** A round span of the bench, m. */
function niceSpan(x: number) {
  for (const s of [0.2, 0.3, 0.5, 0.8, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12]) if (x <= s) return s;
  return 12;
}

function niceTicks(span: number) {
  const raw = span / 6;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
  return step;
}

function Bench({
  state,
  setState,
  run,
  free,
  hideGeometry,
  hideImage,
  hidePower,
  t,
  u,
}: {
  state: LensState;
  setState: (s: LensState) => void;
  run: LensRun;
  free: boolean;
  hideGeometry: boolean;
  hideImage: boolean;
  hidePower: boolean;
  t: T;
  u: (x: string) => string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = 320;
  const AX = H / 2;
  const [drag, setDrag] = useState<Drag | null>(null);
  // The object may be moved along the bench: its place on the picture, m.
  const [origin, setOrigin] = useState(0);
  const [frozen, setFrozen] = useState<{ lo: number; span: number } | null>(null);

  const xs = run.xs;
  const xLast = xs[xs.length - 1]!;
  const last = run.steps[run.steps.length - 1];
  const imgX = last && last.X !== null ? last.X : null;
  // The picture spans the bench from lo to lo + span (bench coordinate = origin + x).
  const want = Math.max(
    xLast + 0.15,
    state.screen ? run.xScreen + 0.05 : 0,
    imgX !== null && imgX > 0 && imgX < xLast + 3 ? imgX + 0.05 : 0,
    ...state.lenses.map((L, i) => xs[i]! + Math.abs(L.F) + 0.02),
  );
  const loNow = Math.min(0, imgX !== null && imgX < 0 && imgX > -3 ? origin + imgX - 0.03 : 0);
  const view = frozen ?? { lo: loNow, span: niceSpan((origin + want - loNow) * 1.05) };
  const { lo, span } = view;
  const left = 28;
  const right = 24;
  const kx = (W - left - right) / span;
  const XB = (b: number) => left + (b - lo) * kx;
  const X = (x: number) => XB(origin + x);
  // Heights: the object is drawn 50 px tall unless the image needs a smaller scale.
  const Himg = last && last.X !== null ? Math.abs(last.H) : 0;
  const ky = Math.max(
    8 / Math.max(state.h, 1e-6),
    Math.min(50 / Math.max(state.h, 1e-6), (AX - 40) / Math.max(Himg, 1e-9)),
  );
  const Y = (y: number) => AX - clamp(y * ky, -AX + 6, AX - 6);
  const lensHalf = AX - 22;

  // The rays end at the screen (it stops the light) or at the right edge.
  const xEnd = state.screen ? run.xScreen : lo + span - origin + 0.1;
  const rays = useMemo(
    () => (run.steps.length ? characteristicRays(state, run, xEnd) : []),
    [state, run, xEnd],
  );
  const step = niceTicks(span);
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= lo + span + 1e-9; v += step)
    ticks.push(Math.round(v * 1e6) / 1e6);

  const toModel = (e: RPointerEvent) => {
    // The pointer is captured by a group inside the bench picture.
    const svg = (e.currentTarget as SVGGraphicsElement).ownerSVGElement;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    return (px - left) / kx + lo - origin;
  };
  const mm = (x: number) => Math.round(x * 1000) / 1000;
  const apply = (dr: Drag, x: number) => {
    if (dr.kind === 'screen') {
      setState({ ...state, s: clamp(mm(x - xLast), 0.01, LENS_D_MAX) });
    } else if (dr.kind === 'obj') {
      // The object moves, the lenses stay where they are on the bench.
      const nx = Math.min(x, xs[0]! - 0.01);
      const d = clamp(mm(xs[0]! - nx), 0.01, LENS_D_MAX);
      setOrigin(origin + (xs[0]! - d));
      setState({ ...state, d });
    } else {
      const i = dr.i;
      const prev = i === 0 ? 0.01 : xs[i - 1]!;
      const next = i + 1 < xs.length ? xs[i + 1]! : Infinity;
      const nx = clamp(mm(x), prev, Math.min(next, prev + LENS_D_MAX));
      const list = state.lenses.map((L) => ({ ...L }));
      if (i === 0) {
        if (list[1]) list[1].l = mm(next - nx);
        setState({ ...state, d: clamp(nx, 0.01, LENS_D_MAX), lenses: list });
        return;
      }
      list[i]!.l = mm(nx - prev);
      if (list[i + 1]) list[i + 1]!.l = mm(next - nx);
      setState({ ...state, lenses: list });
    }
  };
  const handlers = (dr: Drag) =>
    free
      ? {
          className: 'cursor-grab touch-none',
          onPointerDown: (e: RPointerEvent) => {
            (e.target as Element).setPointerCapture?.(e.pointerId);
            setFrozen(view);
            setDrag(dr);
          },
          onPointerMove: (e: RPointerEvent) => {
            if (!drag) return;
            const x = toModel(e);
            if (x !== null) apply(drag, x);
          },
          onPointerUp: () => {
            setDrag(null);
            setFrozen(null);
          },
        }
      : {};

  const arrow = (x: number, h: number, cls: string, dashed = false, testId?: string) => {
    const tip = Y(h);
    const dir = h >= 0 ? 1 : -1;
    return (
      <g className={cls} data-testid={testId}>
        <line
          x1={x}
          y1={AX}
          x2={x}
          y2={tip}
          strokeWidth={3}
          className="stroke-current"
          strokeDasharray={dashed ? '6 4' : undefined}
        />
        <path
          d={`M ${x - 6} ${tip + dir * 10} L ${x} ${tip} L ${x + 6} ${tip + dir * 10}`}
          fill="none"
          strokeWidth={3}
          className="stroke-current"
        />
      </g>
    );
  };

  const showImage = !hideImage && last && last.X !== null && !hideGeometry;
  const screenX = X(run.xScreen);
  let spotEl = null;
  if (state.screen && last && !hideImage) {
    if (last.f !== null && last.f > 0 && last.X !== null) {
      const spot = blurSpot(run);
      // Where the ray through the centre of the last lens meets the screen.
      const yc = (last.H * (run.xScreen - xLast)) / (last.X - xLast);
      const half = Math.max(2, Math.min(lensHalf, (spot / 2) * kx));
      spotEl =
        spot <= 0.0005 ? (
          arrow(screenX - 4, last.H, 'text-accent', false, 'lens-on-screen')
        ) : (
          <rect
            x={screenX - 8}
            y={Y(yc) - half}
            width={6}
            height={2 * half}
            rx={3}
            className="fill-accent/40"
            data-testid="lens-spot"
          />
        );
    }
  }

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full select-none"
        role="img"
        aria-label={t('sceneLabel')}
        data-testid="lens-scene"
        data-image={last ? (last.f === null ? 'none' : last.f > 0 ? 'real' : 'virtual') : 'error'}
      >
        {/* Optical axis and the ruler */}
        <line x1={0} y1={AX} x2={W} y2={AX} className="stroke-text-muted" strokeDasharray="8 5" />
        <line x1={0} y1={H - 26} x2={W} y2={H - 26} className="stroke-border" strokeWidth={6} />
        {hideGeometry
          ? null
          : ticks.map((v) => (
              <g key={v}>
                <line x1={XB(v)} y1={H - 30} x2={XB(v)} y2={H - 22} className="stroke-text-muted" />
                <text
                  x={XB(v)}
                  y={H - 6}
                  textAnchor="middle"
                  className="fill-text-muted text-[10px]"
                >
                  {span <= 1.5 ? fmtNum(v * 100, 0) : fmtNum(v, 2)}
                </text>
              </g>
            ))}
        {hideGeometry ? null : (
          <text x={W - 4} y={H - 32} textAnchor="end" className="fill-text-muted text-[10px]">
            {span <= 1.5 ? u('cm') : u('m')}
          </text>
        )}
        {/* Rays */}
        {hideGeometry
          ? null
          : rays.map((ray, r) => (
              <g key={r} data-testid="lens-ray">
                <polyline
                  points={ray.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ')}
                  fill="none"
                  className={['stroke-warning', 'stroke-info', 'stroke-success'][r]}
                  strokeWidth={1.6}
                />
                {last && last.f !== null && last.f < 0 && last.X !== null
                  ? (() => {
                      // The virtual image: the outgoing rays extended back (dashed).
                      const [a, b] = ray.slice(-2) as [
                        { x: number; y: number },
                        { x: number; y: number },
                      ];
                      const y = a.y + ((b.y - a.y) / (b.x - a.x)) * (last.X - a.x);
                      return (
                        <line
                          x1={X(a.x)}
                          y1={Y(a.y)}
                          x2={X(last.X)}
                          y2={Y(y)}
                          className={['stroke-warning', 'stroke-info', 'stroke-success'][r]}
                          strokeWidth={1.2}
                          strokeDasharray="4 4"
                        />
                      );
                    })()
                  : null}
              </g>
            ))}
        {/* Foci */}
        {hideGeometry || hidePower
          ? null
          : (() => {
              // Labels that would run into each other on the same side are left out.
              const placed: { x: number; up: boolean }[] = [];
              return state.lenses.flatMap((L, i) =>
                [-1, 1].map((sgn) => {
                  const x = X(xs[i]! + sgn * L.F);
                  const up = i % 2 === 1;
                  const free = placed.every((p) => p.up !== up || Math.abs(p.x - x) > 18);
                  if (free) placed.push({ x, up });
                  return (
                    <g key={`${i}${sgn}`}>
                      <circle cx={x} cy={AX} r={3} className="fill-text" />
                      {free ? (
                        <text
                          x={x}
                          y={up ? AX - 8 : AX + 16}
                          textAnchor="middle"
                          className="fill-text-muted text-[10px]"
                        >
                          {state.lenses.length > 1 ? `F${i + 1}` : 'F'}
                        </text>
                      ) : null}
                    </g>
                  );
                }),
              );
            })()}
        {/* The object */}
        <g {...handlers({ kind: 'obj', x: 0 })} data-testid="lens-object">
          <rect x={X(0) - 14} y={Y(state.h) - 6} width={28} height={56} fill="transparent" />
          {arrow(X(0), state.h, 'text-accent')}
        </g>
        {/* The image */}
        {showImage
          ? arrow(
              X(last!.X!),
              last!.H,
              last!.f! > 0 ? 'text-danger' : 'text-danger/70',
              last!.f! < 0,
              'lens-image',
            )
          : null}
        {/* Lenses */}
        {state.lenses.map((L, i) => {
          const x = X(xs[i]!);
          const conv = L.F > 0;
          const head = (y: number, s: number) =>
            conv
              ? `M ${x - 7} ${y + s * 9} L ${x} ${y} L ${x + 7} ${y + s * 9}`
              : `M ${x - 7} ${y - s * 9} L ${x} ${y} L ${x + 7} ${y - s * 9}`;
          return (
            <g
              key={i}
              {...handlers({ kind: 'lens', i, x: xs[i]! })}
              data-testid={`lens-glass-${i + 1}`}
            >
              <rect
                x={x - 12}
                y={AX - lensHalf}
                width={24}
                height={2 * lensHalf}
                fill="transparent"
              />
              <ellipse cx={x} cy={AX} rx={conv ? 7 : 4} ry={lensHalf} className="fill-info/15" />
              <line
                x1={x}
                y1={AX - lensHalf}
                x2={x}
                y2={AX + lensHalf}
                className="stroke-info"
                strokeWidth={2.5}
              />
              <path
                d={head(AX - lensHalf, 1)}
                fill="none"
                className="stroke-info"
                strokeWidth={2.5}
              />
              <path
                d={head(AX + lensHalf, -1)}
                fill="none"
                className="stroke-info"
                strokeWidth={2.5}
              />
              <text x={x} y={12} textAnchor="middle" className="fill-text-muted text-[10px]">
                {state.lenses.length > 1 ? `${i + 1}` : ''}
              </text>
            </g>
          );
        })}
        {/* Screen */}
        {state.screen ? (
          <g {...handlers({ kind: 'screen', x: run.xScreen })} data-testid="lens-screen-bar">
            <rect x={screenX - 12} y={18} width={24} height={H - 60} fill="transparent" />
            <rect x={screenX - 3} y={22} width={6} height={H - 70} className="fill-text-muted" />
            {spotEl}
            <text x={screenX} y={14} textAnchor="middle" className="fill-text-muted text-[10px]">
              {t('screenLabel')}
            </text>
          </g>
        ) : null}
        {showImage && last!.f! < 0 ? (
          <text
            x={X(last!.X!)}
            y={Y(last!.H) + (last!.H >= 0 ? -8 : 16)}
            textAnchor="middle"
            className="fill-text-muted text-[10px]"
          >
            {t('virtual')}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
