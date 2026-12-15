'use client';

import {
  GRAPH_ASK_GROUPS,
  GRAPH_FAMS,
  GRAPH_MAX_CURVES,
  GRAPH_MODS,
  curveFn,
  curveProblem,
  curveSchema,
  curveTex,
  exprPlain,
  domainOf,
  extremaOf,
  graphs,
  intersectionsOf,
  inverseIntersections,
  levelOf,
  monotonyOf,
  parityOf,
  polesOf,
  tryParseFormula,
  zerosOf,
  type Curve,
  type GraphFam,
  type GraphsState,
} from '@knj/algebra';
import { exactForm } from '@knj/geometry';
import { fmtNum, useMeasuredWidth } from '@knj/ui/game';
import katex from 'katex';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Readout, Select } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.graphs'>>;

/** Five curves, five colours of the design system (stroke and fill classes). */
const COLORS = ['accent', 'info', 'success', 'warning', 'danger'] as const;
const STROKE = {
  accent: 'stroke-accent',
  info: 'stroke-info',
  success: 'stroke-success',
  warning: 'stroke-warning',
  danger: 'stroke-danger',
};
const BG = {
  accent: 'bg-accent',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
};

const groupOf = (ask: string | null) =>
  ask === null
    ? null
    : (Object.entries(GRAPH_ASK_GROUPS).find(([, keys]) => keys.includes(ask))?.[0] ?? null);

/** «1,732 = √3» when the exact form is short. */
function valueText(x: number): string {
  const e = exactForm(x);
  const shown = fmtNum(x, 3);
  return e && /[√/]/.test(e.text) && !e.text.includes('π') ? `${shown} = ${e.text}` : shown;
}

function Tex({ tex, className }: { tex: string; className?: string }) {
  return (
    <span
      className={className}
      // KaTeX output of a formula built by the model from numbers (not user HTML).
      dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { throwOnError: false }) }}
    />
  );
}

/** М-01 «Графики функций и преобразования» (lab specification, ADR-0017, ADR-0019). */
/** y = 2(x − 1)² + 3 in KaTeX; an own formula as typed, or y = f(x − 1) − 2, where f(x) = …. */
function CurveFormula({ c, t }: { c: Curve; t: T }) {
  if (c.fam !== 'expr') return <Tex tex={`y = ${curveTex(c)}`} />;
  if (exprPlain(c)) return <>{`y = ${c.expr || '…'}`}</>;
  return (
    <>
      <Tex tex={`y = ${curveTex(c)}`} />
      {`, ${t('exprWhere', { expr: c.expr || '…' })}`}
    </>
  );
}

export default function GraphsLab(props: KitViewProps<GraphsState>) {
  const t = useTranslations('labs.kit.graphs');
  return (
    <KitFrame
      lab={graphs}
      {...props}
      render={({ state, setState, solution, hidden, conceal }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
          hidden={hidden}
          conceal={conceal}
          t={t}
        />
      )}
    />
  );
}

interface View {
  cx: number;
  cy: number;
  /** Pixels per unit (the same on both axes: angles and shapes are true). */
  s: number;
}

const NICE = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
const tickStep = (s: number) => NICE.find((v) => v * s >= 36) ?? 1000;
const snapTo = (x: number, step: number) => Number((Math.round(x / step) * step).toFixed(6));

function Scene({
  state,
  setState,
  values,
  hidden,
  conceal,
  t,
}: {
  state: GraphsState;
  setState: (s: GraphsState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
}) {
  const set = (p: Partial<GraphsState>) => setState({ ...state, ...p });
  const setCurve = (i: number, p: Partial<Curve>) =>
    set({ curves: state.curves.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  const group = groupOf(hidden);
  const hideFormula = hidden !== null && state.hideFormula;
  const [draw, setDraw] = useState(false);
  const [drawn, setDrawn] = useState<[number, number][][]>([]);
  const [overlay, setOverlay] = useState(false);

  const c1 = state.curves[0]!;
  const f = useMemo(() => curveFn(c1), [c1]);
  const { from, to } = state;
  const ok = from < to;
  const lists = useMemo(() => {
    if (!ok || curveProblem(c1)) return null;
    const second = state.curves[1];
    return {
      zeros: zerosOf(f, from, to),
      extrema: extremaOf(f, from, to),
      level: levelOf(f, state.c, from, to),
      inter:
        second && second.on && !curveProblem(second)
          ? intersectionsOf(f, curveFn(second), from, to)
          : state.inverse
            ? inverseIntersections(f, from, to)
            : [],
      monotony: monotonyOf(f, from, to),
      parity: parityOf(f, from, to),
      domain: domainOf(f, from, to),
      poles: polesOf(f, from, to),
    };
  }, [f, c1, from, to, ok, state.c, state.curves, state.inverse]);

  const readout = (key: string) =>
    conceal(key) ? '?' : values[key] === undefined ? '—' : valueText(values[key]!);
  const count = (key: string) =>
    conceal(key) ? '?' : values[key] === undefined ? '—' : String(values[key]);
  const listText = (xs: number[] | undefined, g: string) =>
    group === g
      ? '?'
      : xs && xs.length
        ? xs
            .slice(0, 10)
            .map((x) => fmtNum(x, 3))
            .join('; ')
        : t('none');
  const interval = (l: number, r: number) => `[${fmtNum(l, 3)}; ${fmtNum(r, 3)}]`;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <Plane
          state={state}
          onX0={(x0) => set({ x0 })}
          group={group}
          hideFormula={hideFormula}
          draw={draw}
          drawn={drawn}
          onDrawn={setDrawn}
          overlay={overlay}
          lists={lists}
          t={t}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="min-h-11 rounded-md border border-border px-3 text-sm"
            aria-pressed={draw}
            onClick={() => {
              setDraw(!draw);
              setOverlay(false);
              if (!draw) setDrawn([]);
            }}
            data-testid="graphs-draw"
          >
            {draw ? t('draw.stop') : t('draw.start')}
          </button>
          {draw ? (
            <>
              <button
                type="button"
                className="min-h-11 rounded-md border border-border px-3 text-sm"
                onClick={() => setDrawn([])}
                disabled={!drawn.length}
              >
                {t('draw.clear')}
              </button>
              <button
                type="button"
                className="min-h-11 rounded-md bg-accent px-3 text-sm font-semibold text-accent-contrast disabled:opacity-50"
                onClick={() => setOverlay(true)}
                disabled={!drawn.length}
                data-testid="graphs-overlay"
              >
                {t('draw.overlay')}
              </button>
            </>
          ) : null}
        </div>
        {draw ? (
          <DrawScore f={f} drawn={drawn} overlay={overlay} t={t} />
        ) : (
          <p className="text-xs text-text-muted">{t('hint')}</p>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="graphs-curves">
        <h2 id="graphs-curves" className="text-sm font-semibold">
          {t('curves')}
        </h2>
        <ul className="flex flex-col gap-3">
          {state.curves.map((c, i) => (
            <CurveRow
              key={i}
              i={i}
              curve={c}
              hideFormula={hideFormula && i === 0}
              onChange={(p) => setCurve(i, p)}
              onRemove={
                state.curves.length > 1 && !(hidden !== null && i < 2)
                  ? () => set({ curves: state.curves.filter((_, j) => j !== i) })
                  : undefined
              }
              t={t}
            />
          ))}
        </ul>
        <div>
          <button
            type="button"
            className="min-h-11 rounded-md border border-border px-3 text-sm disabled:opacity-50"
            disabled={state.curves.length >= GRAPH_MAX_CURVES}
            onClick={() =>
              set({
                curves: [
                  ...state.curves,
                  curveSchema.parse({
                    fam: (['lin', 'abs', 'sqrt', 'hyper'] as const)[state.curves.length % 4],
                  }),
                ],
              })
            }
            data-testid="graphs-add"
          >
            {state.curves.length >= GRAPH_MAX_CURVES ? t('maxCurves') : t('addCurve')}
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="graphs-read">
        <h2 id="graphs-read" className="text-sm font-semibold">
          {t('read')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <NumField
            label={t('from')}
            value={state.from}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ from: v })}
            testId="graphs-from"
          />
          <NumField
            label={t('to')}
            value={state.to}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ to: v })}
            testId="graphs-to"
          />
          <NumField
            label={t('x0')}
            value={state.x0}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ x0: v })}
            testId="graphs-x0"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="graphs-values">
          <Readout label={t('value.y', { x: fmtNum(state.x0, 3) })} testId="readout-y">
            {values.y === undefined && !conceal('y') ? t('undefinedAt') : readout('y')}
          </Readout>
          <Readout label={t('value.y0')} testId="readout-y0">
            {readout('y0')}
          </Readout>
          <Readout label={t('value.nZeros')} testId="readout-nZeros">
            {count('nZeros')}
          </Readout>
          <Readout label={t('value.zeros')} testId="readout-zeros">
            {listText(lists?.zeros, 'zeros')}
          </Readout>
          <Readout label={t('value.vertex')} testId="readout-vertex">
            {conceal('xv') || conceal('yv') || group === 'vertex'
              ? '?'
              : values.xv === undefined
                ? t('none')
                : `(${fmtNum(values.xv, 3)}; ${fmtNum(values.yv!, 3)})`}
          </Readout>
          <Readout label={t('value.yMin')} testId="readout-yMin">
            {values.yMin === undefined && !conceal('yMin') ? t('unbounded') : readout('yMin')}
          </Readout>
          <Readout label={t('value.yMax')} testId="readout-yMax">
            {values.yMax === undefined && !conceal('yMax') ? t('unbounded') : readout('yMax')}
          </Readout>
          <Readout label={t('value.parity')} testId="readout-parity">
            {lists ? t(`parity.${lists.parity}`) : '—'}
          </Readout>
          <div className="col-span-2">
            <Readout label={t('value.domain')} testId="readout-domain">
              {group === 'domain'
                ? '?'
                : lists?.domain.length
                  ? lists.domain.map(([l, r]) => interval(l, r)).join(' ∪ ') +
                    (lists.poles.length
                      ? `, x ≠ ${lists.poles.map((p) => fmtNum(p, 3)).join('; ')}`
                      : '')
                  : t('none')}
            </Readout>
          </div>
          <Readout label={t('value.domInts')} testId="readout-domInts">
            {count('domInts')}
          </Readout>
          <div className="col-span-2 sm:col-span-4">
            <Readout label={t('value.monotony')} testId="readout-monotony">
              {group === 'vertex' || group === 'zeros'
                ? '?'
                : lists?.monotony.length
                  ? lists.monotony
                      .map((m) => `${t(`dir.${m.dir}`)} ${interval(m.from, m.to)}`)
                      .join(', ')
                  : '—'}
            </Readout>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="graphs-level">
        <h2 id="graphs-level" className="text-sm font-semibold">
          {t('levelTitle')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <NumField
            label={t('c')}
            value={state.c}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ c: v })}
            testId="graphs-c"
          />
          <NumField
            label={t('yq')}
            value={state.yq}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ yq: v })}
            testId="graphs-yq"
          />
          <label className="flex min-h-11 items-center gap-2 self-end text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={state.inverse}
              onChange={(e) => set({ inverse: e.target.checked })}
              data-testid="graphs-inverse"
            />
            {t('inverse')}
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="graphs-level-values">
          <Readout label={t('value.nLevel', { c: fmtNum(state.c, 3) })} testId="readout-nLevel">
            {count('nLevel')}
          </Readout>
          <Readout label={t('value.level')} testId="readout-level">
            {listText(lists?.level, 'level')}
          </Readout>
          <Readout label={t('value.inv', { y: fmtNum(state.yq, 3) })} testId="readout-inv">
            {values.inv === undefined && !conceal('inv') ? t('noInverse') : readout('inv')}
          </Readout>
          <Readout label={t('value.nInter')} testId="readout-nInter">
            {count('nInter')}
          </Readout>
          <div className="col-span-2 sm:col-span-4">
            <Readout label={t('value.inter')} testId="readout-inter">
              {group === 'inter'
                ? '?'
                : lists?.inter.length
                  ? lists.inter
                      .slice(0, 8)
                      .map((p) => `(${fmtNum(p.x, 3)}; ${fmtNum(p.y, 3)})`)
                      .join(', ')
                  : state.curves[1]?.on || state.inverse
                    ? t('none')
                    : t('interHint')}
            </Readout>
          </div>
        </div>
      </section>
    </div>
  );
}

/** One curve: family, parameters of y = k·f(m(x − a)) + b, modulus, own formula. */
function CurveRow({
  i,
  curve: c,
  hideFormula,
  onChange,
  onRemove,
  t,
}: {
  i: number;
  curve: Curve;
  hideFormula: boolean;
  onChange: (p: Partial<Curve>) => void;
  onRemove?: () => void;
  t: T;
}) {
  const color = COLORS[i % COLORS.length]!;
  const parsed = c.fam === 'expr' ? tryParseFormula(c.expr) : null;
  const num = (
    key: 'k' | 'm' | 'a' | 'b' | 'base' | 'c0' | 'c1' | 'c2' | 'c3',
    min = -100,
    max = 100,
  ) => (
    <NumField
      label={t(`param.${key}`)}
      value={c[key]}
      min={min}
      max={max}
      allowEmpty={false}
      onChange={(v) => v !== undefined && onChange({ [key]: v })}
      testId={`graphs-${key}-${i}`}
    />
  );
  return (
    <li
      className="flex flex-col gap-2 rounded-md border border-border p-3"
      data-testid={`graphs-row-${i}`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={c.on}
            onChange={(e) => onChange({ on: e.target.checked })}
            aria-label={t('show', { n: i + 1 })}
          />
          <span className={`inline-block h-1 w-6 rounded ${BG[color]}`} aria-hidden />
          <span className="font-semibold">{t('curveN', { n: i + 1 })}</span>
        </label>
        <span className="text-base" data-testid={`graphs-formula-${i}`}>
          {hideFormula ? 'y = ?' : <CurveFormula c={c} t={t} />}
        </span>
        {onRemove ? (
          <button
            type="button"
            className="ml-auto min-h-11 rounded-md px-3 text-sm text-text-muted underline"
            onClick={onRemove}
          >
            {t('remove')}
          </button>
        ) : null}
      </div>
      {hideFormula ? null : (
        <div className="flex flex-wrap items-end gap-2">
          <Select
            label={t('fam')}
            value={c.fam}
            options={GRAPH_FAMS.map((fam) => ({ value: fam, label: t(`fams.${fam}`) }))}
            onChange={(fam: GraphFam) => onChange({ fam })}
            testId={`graphs-fam-${i}`}
          />
          {c.fam === 'expr' ? (
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-text-muted">
              <span>{t('formula')}</span>
              <input
                className="min-h-11 rounded-md border border-border bg-bg px-2 font-num text-base text-text"
                value={c.expr}
                placeholder="x^2 - 2x - 3"
                maxLength={120}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => onChange({ expr: e.target.value })}
                aria-invalid={parsed !== null && 'error' in parsed}
                data-testid={`graphs-expr-${i}`}
              />
              {parsed && 'error' in parsed && c.expr ? (
                <span className="text-danger">{t('formulaError', { at: parsed.at + 1 })}</span>
              ) : (
                <span>{t('formulaHint')}</span>
              )}
            </label>
          ) : null}
          {c.fam === 'poly' ? (
            <>
              {num('c3', -1000, 1000)}
              {num('c2', -1000, 1000)}
              {num('c1', -1000, 1000)}
              {num('c0', -1000, 1000)}
            </>
          ) : null}
          {c.fam === 'exp' || c.fam === 'log' ? num('base', 0.05, 20) : null}
          {num('k')}
          {num('m')}
          {num('a')}
          {num('b')}
          <Select
            label={t('mod')}
            value={c.mod}
            options={GRAPH_MODS.map((m) => ({ value: m, label: t(`mods.${m}`) }))}
            onChange={(mod) => onChange({ mod })}
            testId={`graphs-mod-${i}`}
          />
        </div>
      )}
    </li>
  );
}

type Lists = {
  zeros: number[];
  extrema: { x: number; y: number; kind: 'min' | 'max' }[];
  level: number[];
  inter: { x: number; y: number }[];
  domain: [number, number][];
  poles: number[];
} | null;

/** The coordinate plane: pan with a finger or the mouse, zoom with two fingers or the wheel. */
function Plane({
  state,
  onX0,
  group,
  hideFormula,
  draw,
  drawn,
  onDrawn,
  overlay,
  lists,
  t,
}: {
  state: GraphsState;
  onX0: (x: number) => void;
  group: string | null;
  hideFormula: boolean;
  draw: boolean;
  drawn: [number, number][][];
  onDrawn: (d: [number, number][][]) => void;
  overlay: boolean;
  lists: Lists;
  t: T;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = Math.round(Math.min(520, Math.max(320, W * 0.62)));
  const fitView = (): View => {
    const span = Math.min(40, Math.max(8, state.to - state.from));
    const mid = state.to - state.from <= 40 ? (state.from + state.to) / 2 : 0;
    return { cx: mid, cy: 0, s: W / (span * 1.15) };
  };
  const [view, setView] = useState<View | null>(null);
  const v = view ?? fitView();
  const X = (x: number) => W / 2 + (x - v.cx) * v.s;
  const Y = (y: number) => H / 2 - (y - v.cy) * v.s;
  const wx = (px: number) => v.cx + (px - W / 2) / v.s;
  const wy = (py: number) => v.cy - (py - H / 2) / v.s;
  const x0w = wx(0);
  const x1w = wx(W);
  const y0w = wy(H);
  const y1w = wy(0);

  // Gestures: one pointer pans (or draws, or drags P), two pointers zoom.
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ kind: 'pan' | 'pinch' | 'point' | 'draw'; v: View; d?: number } | null>(
    null,
  );
  const vRef = useRef(v);
  useEffect(() => {
    vRef.current = v;
  });
  const local = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height };
  };
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = ((e.clientX - r.left) * W) / r.width;
      const py = ((e.clientY - r.top) * H) / r.height;
      const cur = vRef.current;
      const k = Math.exp(-e.deltaY * 0.0015);
      const s = Math.min(2000, Math.max(2, cur.s * k));
      const mx = cur.cx + (px - W / 2) / cur.s;
      const my = cur.cy - (py - H / 2) / cur.s;
      setView({ s, cx: mx - (px - W / 2) / s, cy: my + (py - H / 2) / s });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [W, H]);

  const zoom = (k: number) => setView({ ...v, s: Math.min(2000, Math.max(2, v.s * k)) });
  const step = tickStep(v.s);

  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    const p = local(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      gesture.current = { kind: 'pinch', v, d: Math.hypot(a.x - b.x, a.y - b.y) };
      return;
    }
    const onPoint = (e.target as Element).closest?.('[data-handle="p"]');
    if (onPoint) gesture.current = { kind: 'point', v };
    else if (draw) {
      gesture.current = { kind: 'draw', v };
      onDrawn([...drawn, [[wx(p.x), wy(p.y)]]]);
    } else gesture.current = { kind: 'pan', v };
    start.current = p;
  };
  const start = useRef({ x: 0, y: 0 });
  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch' && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      setView({ ...g.v, s: Math.min(2000, Math.max(2, (g.v.s * d) / (g.d || d))) });
    } else if (g.kind === 'pan') {
      setView({
        s: g.v.s,
        cx: g.v.cx - (p.x - start.current.x) / g.v.s,
        cy: g.v.cy + (p.y - start.current.y) / g.v.s,
      });
    } else if (g.kind === 'point') {
      onX0(snapTo(wx(p.x), step / 10));
    } else if (g.kind === 'draw') {
      const last = drawn[drawn.length - 1];
      if (last) onDrawn([...drawn.slice(0, -1), [...last, [wx(p.x), wy(p.y)]]]);
    }
  };
  const onUp = (e: RPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (!pointers.current.size) gesture.current = null;
  };

  // Grid and labels.
  const ticks = (lo: number, hi: number) => {
    const out: number[] = [];
    for (let x = Math.ceil(lo / step) * step; x <= hi && out.length < 400; x += step)
      out.push(Number(x.toFixed(6)));
    return out;
  };
  const gx = ticks(x0w, x1w);
  const gy = ticks(y0w, y1w);
  const axisY = Math.min(H - 14, Math.max(14, Y(0)));
  const axisX = Math.min(W - 24, Math.max(24, X(0)));

  // Paths of the curves, broken where a curve is undefined or runs off (poles).
  const pathOf = (fn: (x: number) => number, swap = false) => {
    let d = '';
    let pen = false;
    let prev = 0;
    const xs: number[] = [];
    for (let px = 0; px <= W; px += 1.5) xs.push(wx(px));
    // Exact ends of the domain (√x starts at 0, not at the next pixel).
    for (const [l, r] of domainOf(fn, x0w, x1w)) xs.push(l, r);
    xs.sort((p, q) => p - q);
    for (const x of xs) {
      const y = fn(x);
      if (!Number.isFinite(y)) {
        pen = false;
        continue;
      }
      const [sx, sy] = swap ? [X(y), Y(x)] : [X(x), Y(y)];
      if (sy < -4 * H || sy > 5 * H || sx < -4 * W || sx > 5 * W) {
        pen = false;
        continue;
      }
      if (pen && Math.abs(sy - prev) > H * 0.9) pen = false;
      d += `${pen ? 'L' : 'M'}${sx.toFixed(1)} ${sy.toFixed(1)}`;
      prev = sy;
      pen = true;
    }
    return d;
  };
  const fns = state.curves.map((c) => (curveProblem(c) ? null : curveFn(c)));
  const f1 = fns[0];
  const y0 = f1 ? f1(state.x0) : NaN;
  const pointHidden = group === 'point';
  const showFirst = !(draw && !overlay);
  const dot = (x: number, y: number, cls: string, testId?: string, key?: string | number) =>
    Number.isFinite(y) ? (
      <circle key={key} cx={X(x)} cy={Y(y)} r={4.5} className={cls} data-testid={testId} />
    ) : null;

  return (
    <div ref={ref} className="relative overflow-hidden rounded-md border border-border bg-surface">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className={`block w-full touch-none select-none ${draw ? 'cursor-crosshair' : 'cursor-grab'}`}
        role="img"
        aria-label={t('planeLabel')}
        data-testid="graphs-plane"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {/* The segment the readouts are about */}
        {state.from < state.to ? (
          <rect
            x={Math.max(0, X(state.from))}
            y={0}
            width={Math.max(0, Math.min(W, X(state.to)) - Math.max(0, X(state.from)))}
            height={H}
            className="fill-surface-muted"
          />
        ) : null}
        {gx.map((x) => (
          <line key={`x${x}`} x1={X(x)} y1={0} x2={X(x)} y2={H} className="stroke-border" />
        ))}
        {gy.map((y) => (
          <line key={`y${y}`} x1={0} y1={Y(y)} x2={W} y2={Y(y)} className="stroke-border" />
        ))}
        <line x1={0} y1={Y(0)} x2={W} y2={Y(0)} className="stroke-text-muted" strokeWidth={1.5} />
        <line x1={X(0)} y1={0} x2={X(0)} y2={H} className="stroke-text-muted" strokeWidth={1.5} />
        {gx
          .filter((x) => x !== 0)
          .map((x) => (
            <text
              key={`lx${x}`}
              x={X(x)}
              y={axisY + 14}
              textAnchor="middle"
              className="fill-text-muted text-xs"
            >
              {fmtNum(x, 2)}
            </text>
          ))}
        {gy
          .filter((y) => y !== 0)
          .map((y) => (
            <text
              key={`ly${y}`}
              x={axisX - 4}
              y={Y(y) + 4}
              textAnchor="end"
              className="fill-text-muted text-xs"
            >
              {fmtNum(y, 2)}
            </text>
          ))}
        <text x={W - 8} y={axisY - 6} textAnchor="end" className="fill-text text-sm italic">
          {'x'}
        </text>
        <text x={axisX + 6} y={14} className="fill-text text-sm italic">
          {'y'}
        </text>

        {state.inverse && f1 ? (
          <>
            <line
              x1={X(x0w)}
              y1={Y(x0w)}
              x2={X(x1w)}
              y2={Y(x1w)}
              className="stroke-text-muted"
              strokeDasharray="3 5"
            />
            <path
              d={pathOf(f1, true)}
              fill="none"
              className={STROKE.accent}
              strokeWidth={2}
              strokeDasharray="8 5"
              opacity={0.8}
              data-testid="graphs-inverse-curve"
            />
          </>
        ) : null}
        {state.curves.map((c, i) => {
          const fn = fns[i];
          if (!fn || !c.on || (i === 0 && !showFirst)) return null;
          const color = COLORS[i % COLORS.length]!;
          return (
            <path
              key={i}
              d={pathOf(fn)}
              fill="none"
              className={STROKE[color]}
              strokeWidth={i === 0 ? 2.6 : 2}
              data-testid={`graphs-curve-${i}`}
            />
          );
        })}

        {/* Level line f(x) = c */}
        {lists && group !== 'level' ? (
          <>
            <line
              x1={0}
              y1={Y(state.c)}
              x2={W}
              y2={Y(state.c)}
              className="stroke-warning"
              strokeDasharray="6 4"
              opacity={0.6}
            />
            {lists.level.map((x) => dot(x, state.c, 'fill-warning', 'graphs-level-point', `l${x}`))}
          </>
        ) : null}
        {lists && showFirst && group !== 'zeros'
          ? lists.zeros.map((x) => dot(x, 0, 'fill-text', 'graphs-zero', `z${x}`))
          : null}
        {lists && showFirst && group !== 'vertex'
          ? lists.extrema.map((e) =>
              dot(e.x, e.y, 'fill-accent stroke-surface', 'graphs-vertex', `e${e.x}`),
            )
          : null}
        {lists && group !== 'inter'
          ? lists.inter.map((p) => (
              <circle
                key={`i${p.x}`}
                cx={X(p.x)}
                cy={Y(p.y)}
                r={5.5}
                className="fill-none stroke-text"
                strokeWidth={2}
                data-testid="graphs-inter"
              />
            ))
          : null}
        {/* Asymptote of a pole: the graph is broken honestly */}
        {lists?.poles.map((x) => (
          <line
            key={`p${x}`}
            x1={X(x)}
            y1={0}
            x2={X(x)}
            y2={H}
            className="stroke-danger"
            strokeDasharray="4 6"
            opacity={0.5}
          />
        ))}

        {/* The student's drawing */}
        {drawn.map((stroke, i) => (
          <polyline
            key={i}
            points={stroke.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(' ')}
            fill="none"
            className="stroke-text"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.75}
            data-testid="graphs-drawn"
          />
        ))}

        {/* The point P on the first curve */}
        {showFirst && f1 ? (
          Number.isFinite(y0) ? (
            <g data-handle="p" className="cursor-ew-resize" data-testid="graphs-point">
              <line
                x1={X(state.x0)}
                y1={Y(0)}
                x2={X(state.x0)}
                y2={Y(y0)}
                className="stroke-accent"
                strokeDasharray="4 4"
              />
              {pointHidden ? null : (
                <line
                  x1={X(0)}
                  y1={Y(y0)}
                  x2={X(state.x0)}
                  y2={Y(y0)}
                  className="stroke-accent"
                  strokeDasharray="4 4"
                />
              )}
              <circle cx={X(state.x0)} cy={Y(y0)} r={14} className="fill-accent" opacity={0.15} />
              <circle
                cx={X(state.x0)}
                cy={Y(y0)}
                r={6}
                className="fill-accent stroke-surface"
                strokeWidth={2}
              />
              <text x={X(state.x0) + 10} y={Y(y0) - 10} className="fill-text text-sm font-semibold">
                {pointHidden
                  ? `P(${fmtNum(state.x0, 2)}; ?)`
                  : `P(${fmtNum(state.x0, 2)}; ${fmtNum(y0, 3)})`}
              </text>
            </g>
          ) : (
            <g data-handle="p" className="cursor-ew-resize" data-testid="graphs-point-undefined">
              <circle
                cx={X(state.x0)}
                cy={Y(0)}
                r={6}
                className="fill-surface stroke-danger"
                strokeWidth={2}
              />
              <text
                x={X(state.x0) + 10}
                y={Y(0) - 10}
                className="fill-danger text-sm font-semibold"
              >
                {t('notDefinedHere')}
              </text>
            </g>
          )
        ) : null}
      </svg>
      <div className="absolute right-2 top-2 flex gap-1">
        {[
          ['+', 1.4, t('zoomIn')],
          ['−', 1 / 1.4, t('zoomOut')],
        ].map(([label, k, aria]) => (
          <button
            key={String(label)}
            type="button"
            className="size-11 rounded-md border border-border bg-surface text-lg"
            onClick={() => zoom(Number(k))}
            aria-label={String(aria)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="min-h-11 rounded-md border border-border bg-surface px-2 text-xs"
          onClick={() => setView(null)}
          data-testid="graphs-reset-view"
        >
          {t('resetView')}
        </button>
      </div>
      {hideFormula ? null : (
        <div className="pointer-events-none absolute bottom-2 left-2 flex flex-col gap-0.5 rounded bg-surface/85 px-2 py-1 text-sm">
          {state.curves.map((c, i) =>
            c.on && !(i === 0 && !showFirst) ? (
              <span key={i} className="flex items-center gap-2">
                <span
                  className={`inline-block h-1 w-5 rounded ${BG[COLORS[i % COLORS.length]!]}`}
                  aria-hidden
                />
                <CurveFormula c={c} t={t} />
              </span>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}

/** How well the drawing matches: the share of drawn points close to the true graph. */
function DrawScore({
  f,
  drawn,
  overlay,
  t,
}: {
  f: (x: number) => number;
  drawn: [number, number][][];
  overlay: boolean;
  t: T;
}) {
  if (!overlay) return <p className="text-xs text-text-muted">{t('draw.hint')}</p>;
  const pts = drawn.flat();
  const ys = pts.map(([, y]) => y);
  const spread = Math.max(2, Math.max(...ys) - Math.min(...ys));
  const tol = Math.max(0.3, spread * 0.06);
  const good = pts.filter(([x, y]) => {
    const v = f(x);
    return Number.isFinite(v) && Math.abs(v - y) <= tol;
  }).length;
  const share = pts.length ? Math.round((good / pts.length) * 100) : 0;
  return (
    <p
      className={`text-sm font-semibold ${share >= 80 ? 'text-success' : 'text-warning'}`}
      data-testid="graphs-score"
    >
      {t(share >= 80 ? 'draw.good' : 'draw.bad', { share, tol: fmtNum(tol, 2) })}
    </p>
  );
}
