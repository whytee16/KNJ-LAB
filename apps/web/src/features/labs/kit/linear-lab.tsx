'use client';

import {
  LIN_ASK_GROUPS,
  LIN_LIMIT,
  LIN_RELS,
  analyseLines,
  lineGeneral,
  lineTex,
  linear,
  qNum,
  qText,
  satisfies,
  type LinGeneral,
  type LinLine,
  type LinMode,
  type LinRel,
  type LinState,
} from '@knj/algebra';
import { fmtNum, useMeasuredWidth } from '@knj/ui/game';
import katex from 'katex';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Readout, Select } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.linear'>>;

const groupOf = (ask: string | null) =>
  ask === null
    ? null
    : (Object.entries(LIN_ASK_GROUPS).find(([, keys]) => keys.includes(ask))?.[0] ?? null);

function Tex({ tex, testId }: { tex: string; testId?: string }) {
  return (
    <span
      data-testid={testId}
      // KaTeX output of a formula built by the model from numbers (not user HTML).
      dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { throwOnError: false }) }}
    />
  );
}

/** М-02 «Линейная функция и системы уравнений» (lab specification, ADR-0017, ADR-0019). */
export default function LinearLab(props: KitViewProps<LinState>) {
  const t = useTranslations('labs.kit.linear');
  return (
    <KitFrame
      lab={linear}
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

const REL_TEXT: Record<LinRel, string> = { '=': '=', '<': '<', '<=': '≤', '>': '>', '>=': '≥' };

type Setup = 'cross' | 'parallel' | 'same' | 'region';
const SETUPS: Record<Setup, Pick<LinState, 'l1' | 'l2'> & Partial<LinState>> = {
  cross: {
    l1: { mode: 'general', k: 2, b: -1, A: 2, B: 3, C: 7, x1: 0, y1: 0, x2: 1, y2: 1, rel: '=' },
    l2: { mode: 'general', k: 3, b: -5, A: 3, B: -1, C: 5, x1: 0, y1: 0, x2: 1, y2: 1, rel: '=' },
  },
  parallel: {
    l1: { mode: 'slope', k: 2, b: 1, A: -2, B: 1, C: 1, x1: 0, y1: 1, x2: 1, y2: 3, rel: '=' },
    l2: { mode: 'slope', k: 2, b: -3, A: -2, B: 1, C: -3, x1: 0, y1: 0, x2: 1, y2: 1, rel: '=' },
  },
  same: {
    l1: { mode: 'general', k: 0, b: 0, A: 1, B: 2, C: 3, x1: 0, y1: 0, x2: 1, y2: 1, rel: '=' },
    l2: { mode: 'general', k: 0, b: 0, A: 2, B: 4, C: 6, x1: 0, y1: 0, x2: 1, y2: 1, rel: '=' },
  },
  region: {
    l1: { mode: 'slope', k: 1, b: -1, A: -1, B: 1, C: -1, x1: 0, y1: 0, x2: 1, y2: 1, rel: '>=' },
    l2: { mode: 'slope', k: -0.5, b: 3, A: 0.5, B: 1, C: 3, x1: 0, y1: 0, x2: 1, y2: 1, rel: '<' },
    qx: 1,
    qy: 1,
  },
};

function Scene({
  state,
  setState,
  values,
  hidden,
  conceal,
  t,
}: {
  state: LinState;
  setState: (s: LinState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
}) {
  const set = (p: Partial<LinState>) => setState({ ...state, ...p });
  const group = groupOf(hidden);
  const hideFormula = hidden !== null && state.hideFormula;
  const hid = (key: string) =>
    conceal(key) || group === groupOf(key) || (hideFormula && groupOf(key)?.startsWith('line'));
  const readout = (key: string, digits = 3) =>
    hid(key) ? '?' : values[key] === undefined ? '—' : fmtNum(values[key]!, digits);
  const sol = analyseLines(state);
  const inequalities = state.l1.rel !== '=' || state.l2.rel !== '=';
  const solutionText = () => {
    if (group === 'solution') return '?';
    if (sol.relation === 'one') return `(${qText(sol.x!)}; ${qText(sol.y!)})`;
    if (sol.relation === 'parallel') return t('relation.parallel');
    if (sol.relation === 'same') return t('relation.same');
    return '—';
  };

  return (
    <div className="flex flex-col gap-5">
      {hidden === null ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('setupsLabel')}>
          {(Object.keys(SETUPS) as Setup[]).map((key) => (
            <button
              key={key}
              type="button"
              className="min-h-11 rounded-md border border-border bg-surface px-3 text-sm hover:bg-surface-muted"
              onClick={() => setState({ ...state, ...SETUPS[key] })}
              data-testid={`lin-setup-${key}`}
            >
              {t(`setup.${key}`)}
            </button>
          ))}
        </div>
      ) : null}

      {!hideFormula ? (
        <section className="grid gap-3 md:grid-cols-2" aria-label={t('linesLabel')}>
          <LineCard
            n={1}
            line={state.l1}
            g={sol.g1}
            onChange={(l1) => set({ l1 })}
            showConverted={group !== 'line1'}
            t={t}
          />
          <LineCard
            n={2}
            line={state.l2}
            g={sol.g2}
            onChange={(l2) => set({ l2 })}
            showConverted={group !== 'line2'}
            t={t}
          />
        </section>
      ) : (
        <p className="text-sm text-text-muted" data-testid="lin-by-picture">
          {t('byPicture')}
        </p>
      )}

      <Plane state={state} set={set} group={group} hideFormula={hideFormula} t={t} />

      <section className="flex flex-col gap-3" aria-labelledby="lin-system">
        <h2 id="lin-system" className="text-sm font-semibold">
          {inequalities ? t('systemIneqTitle') : t('systemTitle')}
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="col-span-2">
            <Readout label={t('value.solution')} testId="readout-solution">
              {solutionText()}
            </Readout>
          </div>
          <Readout label={t('value.nSol')} testId="readout-nSol">
            {group === 'solution' ? '?' : sol.relation === 'same' ? '∞' : readout('nSol', 0)}
          </Readout>
          <Readout label="Δ = a₁b₂ − a₂b₁" testId="readout-det">
            {readout('det')}
          </Readout>
          <Readout label="x + y" testId="readout-sum">
            {readout('sum')}
          </Readout>
          <Readout label="x·y" testId="readout-prod">
            {readout('prod')}
          </Readout>
          {values.aPar !== undefined || hid('aPar') ? (
            <Readout
              label={state.l2.mode === 'slope' ? t('value.kPar') : t('value.aPar')}
              testId="readout-aPar"
            >
              {readout('aPar')}
            </Readout>
          ) : null}
          {values.cInf !== undefined || hid('cInf') ? (
            <Readout label={t('value.cInf')} testId="readout-cInf">
              {readout('cInf')}
            </Readout>
          ) : null}
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="lin-line1">
        <h2 id="lin-line1" className="text-sm font-semibold">
          {t('line1Title')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <NumField
            label={t('x0')}
            value={state.x0}
            min={-LIN_LIMIT}
            max={LIN_LIMIT}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ x0: v })}
            testId="lin-x0"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Readout label={t('value.k1')} testId="readout-k1">
            {readout('k1')}
          </Readout>
          <Readout label={t('value.b1')} testId="readout-b1">
            {readout('b1')}
          </Readout>
          <Readout label={t('value.zero1')} testId="readout-zero1">
            {readout('zero1')}
          </Readout>
          <Readout label={t('value.y0', { x: fmtNum(state.x0, 3) })} testId="readout-y0">
            {readout('y0')}
          </Readout>
          <Readout label={t('value.k2')} testId="readout-k2">
            {readout('k2')}
          </Readout>
          <Readout label={t('value.b2')} testId="readout-b2">
            {readout('b2')}
          </Readout>
        </div>
      </section>

      {inequalities ? (
        <section className="flex flex-col gap-3" aria-labelledby="lin-region">
          <h2 id="lin-region" className="text-sm font-semibold">
            {t('regionTitle')}
          </h2>
          <div className="flex flex-wrap gap-2">
            <NumField
              label={t('qx')}
              value={state.qx}
              min={-LIN_LIMIT}
              max={LIN_LIMIT}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ qx: v })}
              testId="lin-qx"
            />
            <NumField
              label={t('qy')}
              value={state.qy}
              min={-LIN_LIMIT}
              max={LIN_LIMIT}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ qy: v })}
              testId="lin-qy"
            />
          </div>
          <Readout label={t('value.inQ')} testId="readout-inQ">
            {hid('inQ')
              ? '?'
              : values.inQ === undefined
                ? '—'
                : values.inQ
                  ? t('inside')
                  : t('outside')}
          </Readout>
        </section>
      ) : null}
    </div>
  );
}

const MODE_FIELDS: Record<LinMode, (keyof LinLine)[]> = {
  slope: ['k', 'b'],
  general: ['A', 'B', 'C'],
  points: ['x1', 'y1', 'x2', 'y2'],
};
const FIELD_LABEL: Record<string, string> = {
  k: 'k',
  b: 'b',
  A: 'a',
  B: 'b',
  C: 'c',
  x1: 'x₁',
  y1: 'y₁',
  x2: 'x₂',
  y2: 'y₂',
};

function LineCard({
  n,
  line,
  g,
  onChange,
  showConverted,
  t,
}: {
  n: 1 | 2;
  line: LinLine;
  g: LinGeneral | null;
  onChange: (l: LinLine) => void;
  showConverted: boolean;
  t: T;
}) {
  const converted = g && line.mode !== 'slope' ? lineTex(line, g, false) : null;
  return (
    <div
      className={`flex flex-col gap-2 rounded-md border bg-surface p-3 ${n === 1 ? 'border-accent' : 'border-info'}`}
      data-testid={`lin-line${n}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">{t('lineN', { n })}</span>
        <span className="text-base" data-testid={`lin-eq${n}`}>
          {g ? <Tex tex={lineTex(line, g)} /> : '—'}
        </span>
      </div>
      {converted && line.mode === 'general' ? (
        <span className="text-xs text-text-muted" data-testid={`lin-conv${n}`}>
          {showConverted ? <Tex tex={converted} /> : 'y = ?'}
        </span>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Select
          label={t('modeLabel')}
          value={line.mode}
          options={(['slope', 'general', 'points'] as const).map((m) => ({
            value: m,
            label: t(`mode.${m}`),
          }))}
          onChange={(mode) => onChange(convertMode(line, mode))}
          testId={`lin-mode${n}`}
        />
        <Select
          label={t('relLabel')}
          value={line.rel}
          options={LIN_RELS.map((r) => ({ value: r, label: REL_TEXT[r] }))}
          onChange={(rel) => onChange({ ...line, rel })}
          testId={`lin-rel${n}`}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {MODE_FIELDS[line.mode].map((key) => (
          <NumField
            key={key}
            label={FIELD_LABEL[key]!}
            value={line[key] as number}
            min={-LIN_LIMIT}
            max={LIN_LIMIT}
            allowEmpty={false}
            onChange={(v) => v !== undefined && onChange({ ...line, [key]: v })}
            testId={`lin-${key}${n}`}
          />
        ))}
      </div>
    </div>
  );
}

/** Keep the same line when the form changes (as far as the new form can hold it). */
function convertMode(line: LinLine, mode: LinMode): LinLine {
  const g = lineGeneral(line);
  if (!g || mode === line.mode) return { ...line, mode };
  const [A, B, C] = [qNum(g.A), qNum(g.B), qNum(g.C)];
  const r = (x: number) => Number(x.toFixed(6));
  if (mode === 'general') return { ...line, mode, A: r(A), B: r(B), C: r(C) };
  if (B === 0) {
    // A vertical line: no slope form; two points on it.
    const x = r(C / A);
    return mode === 'points' ? { ...line, mode, x1: x, y1: 0, x2: x, y2: 1 } : line;
  }
  const k = r(-A / B);
  const b = r(C / B);
  if (mode === 'slope') return { ...line, mode, k, b };
  return { ...line, mode, x1: 0, y1: b, x2: 1, y2: r(k + b) };
}

interface View {
  cx: number;
  cy: number;
  s: number;
}
type Pt = [number, number];
const NICE = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
const tickStep = (s: number) => NICE.find((v) => v * s >= 36) ?? 1000;
const snapTo = (x: number, step: number) => Number((Math.round(x / step) * step).toFixed(6));

/** Sutherland–Hodgman against one half-plane A·x + B·y ≤ C (or ≥ when `ge`). */
function clip(poly: Pt[], g: LinGeneral, ge: boolean): Pt[] {
  const [A, B, C] = [qNum(g.A), qNum(g.B), qNum(g.C)];
  const f = (p: Pt) => (ge ? A * p[0] + B * p[1] - C : C - A * p[0] - B * p[1]);
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const fp = f(p);
    const fq = f(q);
    if (fp >= 0) out.push(p);
    if (fp * fq < 0) {
      const tt = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * tt, p[1] + (q[1] - p[1]) * tt]);
    }
  }
  return out;
}

type Drag = 'p1' | 'p2' | 'q';

/** Both lines on the plane: pan and zoom like М-01, points of line 1 and Q are dragged. */
function Plane({
  state,
  set,
  group,
  hideFormula,
  t,
}: {
  state: LinState;
  set: (p: Partial<LinState>) => void;
  group: string | null;
  hideFormula: boolean;
  t: T;
}) {
  const sol = analyseLines(state);
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = Math.round(Math.min(480, Math.max(300, W * 0.6)));

  const fitView = (): View => {
    const xs = [0];
    const ys = [0];
    if (sol.relation === 'one') {
      xs.push(qNum(sol.x!));
      ys.push(qNum(sol.y!));
    }
    for (const g of [sol.g1, sol.g2]) {
      if (!g) continue;
      if (qNum(g.B) !== 0) ys.push(qNum(g.C) / qNum(g.B));
      if (qNum(g.A) !== 0) xs.push(qNum(g.C) / qNum(g.A));
    }
    if (state.l1.mode === 'points') {
      xs.push(state.l1.x1, state.l1.x2);
      ys.push(state.l1.y1, state.l1.y2);
    }
    const span = (v: number[], min: number) =>
      Math.min(200, Math.max(min, (Math.max(...v) - Math.min(...v)) * 1.4 + 2));
    const s = Math.min(W / span(xs, 10), H / span(ys, 8));
    const mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
    return { cx: mid(xs), cy: mid(ys), s };
  };
  const [view, setView] = useState<View | null>(null);
  const v = view ?? fitView();
  const X = (x: number) => W / 2 + (x - v.cx) * v.s;
  const Y = (y: number) => H / 2 - (y - v.cy) * v.s;
  const wx = (px: number) => v.cx + (px - W / 2) / v.s;
  const wy = (py: number) => v.cy - (py - H / 2) / v.s;
  const step = tickStep(v.s);

  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ kind: 'pan' | 'pinch' | Drag; v: View; d?: number } | null>(null);
  const start = useRef({ x: 0, y: 0 });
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
      const s = Math.min(2000, Math.max(2, cur.s * Math.exp(-e.deltaY * 0.0015)));
      const mx = cur.cx + (px - W / 2) / cur.s;
      const my = cur.cy - (py - H / 2) / cur.s;
      setView({ s, cx: mx - (px - W / 2) / s, cy: my + (py - H / 2) / s });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [W, H]);

  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    const p = local(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2) {
      const [p1, p2] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      gesture.current = { kind: 'pinch', v, d: Math.hypot(p1.x - p2.x, p1.y - p2.y) };
      return;
    }
    const handle = (e.target as Element).closest?.('[data-handle]')?.getAttribute('data-handle');
    const drag = handle && !hideFormula ? (handle as Drag) : null;
    gesture.current = { kind: drag ?? 'pan', v };
    start.current = p;
  };
  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch' && pointers.current.size === 2) {
      const [p1, p2] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      setView({ ...g.v, s: Math.min(2000, Math.max(2, (g.v.s * d) / (g.d || d))) });
    } else if (g.kind === 'pan') {
      setView({
        s: g.v.s,
        cx: g.v.cx - (p.x - start.current.x) / g.v.s,
        cy: g.v.cy + (p.y - start.current.y) / g.v.s,
      });
    } else {
      // Points snap to half a grid step: the coordinates stay readable.
      const x = snapTo(wx(p.x), step / 2);
      const y = snapTo(wy(p.y), step / 2);
      setView(g.v);
      if (g.kind === 'q') set({ qx: x, qy: y });
      else if (g.kind === 'p1') set({ l1: { ...state.l1, x1: x, y1: y } });
      else set({ l1: { ...state.l1, x2: x, y2: y } });
    }
  };
  const onUp = (e: RPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (!pointers.current.size) gesture.current = null;
  };

  const ticks = (lo: number, hi: number) => {
    const out: number[] = [];
    for (let x = Math.ceil(lo / step) * step; x <= hi && out.length < 400; x += step)
      out.push(Number(x.toFixed(6)));
    return out;
  };
  const gx = ticks(wx(0), wx(W));
  const gy = ticks(wy(H), wy(0));
  const axisY = Math.min(H - 14, Math.max(14, Y(0)));
  const axisX = Math.min(W - 24, Math.max(24, X(0)));
  const rect: Pt[] = [
    [wx(0), wy(0)],
    [wx(W), wy(0)],
    [wx(W), wy(H)],
    [wx(0), wy(H)],
  ];

  const inequalities = state.l1.rel !== '=' || state.l2.rel !== '=';
  // The region of the system of inequalities (lines with «=» do not cut it).
  let region: Pt[] | null = null;
  if (group !== 'region' && inequalities) {
    region = rect;
    for (const [g, rel] of [
      [sol.g1, state.l1.rel],
      [sol.g2, state.l2.rel],
    ] as const) {
      if (!g || rel === '=') continue;
      region = clip(region, g, rel === '>' || rel === '>=');
    }
  }
  const segment = (g: LinGeneral): [Pt, Pt] | null => {
    const [A, B, C] = [qNum(g.A), qNum(g.B), qNum(g.C)];
    if (B !== 0) {
      const [x1, x2] = [wx(-W), wx(2 * W)];
      return [
        [x1, (C - A * x1) / B],
        [x2, (C - A * x2) / B],
      ];
    }
    if (A === 0) return null;
    return [
      [C / A, wy(-H)],
      [C / A, wy(2 * H)],
    ];
  };
  const lines = [
    { g: sol.g1, rel: state.l1.rel, cls: 'stroke-accent', n: 1 },
    { g: sol.g2, rel: state.l2.rel, cls: 'stroke-info', n: 2 },
  ];
  const showSolution = group !== 'solution' && sol.relation === 'one';
  const qInside =
    sol.g1 && sol.g2
      ? satisfies(sol.g1, state.l1.rel, state.qx, state.qy) &&
        satisfies(sol.g2, state.l2.rel, state.qx, state.qy)
      : false;
  const line1Hidden = group === 'line1' || hideFormula;

  return (
    <section className="flex flex-col gap-2">
      <div
        ref={ref}
        className="relative overflow-hidden rounded-md border border-border bg-surface"
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="block w-full cursor-grab touch-none select-none"
          role="img"
          aria-label={t('planeLabel')}
          data-testid="lin-plane"
          data-relation={sol.relation ?? ''}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          {region && region.length > 2 ? (
            <polygon
              points={region.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')}
              className="fill-success/20"
              data-testid="lin-region"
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
                x={axisX - 5}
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

          {lines.map(({ g, rel, cls, n }) => {
            const sgm = g ? segment(g) : null;
            if (!sgm) return null;
            // A strict inequality: the boundary does not belong to the region (dashed).
            const strict = rel === '<' || rel === '>';
            return (
              <line
                key={n}
                x1={X(sgm[0][0])}
                y1={Y(sgm[0][1])}
                x2={X(sgm[1][0])}
                y2={Y(sgm[1][1])}
                className={cls}
                strokeWidth={n === 1 && sol.relation === 'same' ? 5 : 2.5}
                strokeOpacity={n === 1 && sol.relation === 'same' ? 0.45 : 1}
                strokeDasharray={strict ? '8 6' : undefined}
                data-testid={`lin-graph${n}`}
              />
            );
          })}
          {lines.map(({ g, n }) => {
            const sgm = g ? segment(g) : null;
            if (!sgm) return null;
            // Label near the right edge of the visible part: the first x from the right where the
            // line is on the screen.
            const [A, B, C] = [qNum(g!.A), qNum(g!.B), qNum(g!.C)];
            let lx = X(C / A) + 8;
            let ly = 20 + (n - 1) * 18;
            if (B !== 0) {
              const px = [W - 30, W * 0.75, W * 0.5, W * 0.25, 30].find((x) => {
                const yy = Y((C - A * wx(x)) / B) - 8;
                return yy > 16 && yy < H - 24;
              });
              if (px === undefined) return null;
              lx = px;
              ly = Y((C - A * wx(px)) / B) - 8;
            }
            if (ly < 10 || ly > H - 6) return null;
            return (
              <text
                key={`n${n}`}
                x={lx}
                y={ly}
                className={`text-sm font-semibold ${n === 1 ? 'fill-accent' : 'fill-info'}`}
              >
                {`(${n})`}
              </text>
            );
          })}

          {/* y(x₀) on line 1 */}
          {!line1Hidden && sol.g1 && qNum(sol.g1.B) !== 0
            ? (() => {
                const y0 = (qNum(sol.g1.C) - qNum(sol.g1.A) * state.x0) / qNum(sol.g1.B);
                return (
                  <g>
                    <line
                      x1={X(state.x0)}
                      y1={Y(0)}
                      x2={X(state.x0)}
                      y2={Y(y0)}
                      className="stroke-text-muted"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={X(state.x0)}
                      cy={Y(y0)}
                      r={4}
                      className="fill-surface stroke-text"
                      strokeWidth={1.5}
                      data-testid="lin-x0-point"
                    />
                  </g>
                );
              })()
            : null}

          {showSolution ? (
            <g data-testid="lin-solution">
              <line
                x1={X(qNum(sol.x!))}
                y1={Y(0)}
                x2={X(qNum(sol.x!))}
                y2={Y(qNum(sol.y!))}
                className="stroke-text-muted"
                strokeDasharray="3 3"
              />
              <line
                x1={X(0)}
                y1={Y(qNum(sol.y!))}
                x2={X(qNum(sol.x!))}
                y2={Y(qNum(sol.y!))}
                className="stroke-text-muted"
                strokeDasharray="3 3"
              />
              <circle cx={X(qNum(sol.x!))} cy={Y(qNum(sol.y!))} r={6} className="fill-text" />
              <text
                x={X(qNum(sol.x!)) + 10}
                y={Y(qNum(sol.y!)) - 10}
                className="fill-text text-sm font-semibold"
              >
                {`(${qText(sol.x!)}; ${qText(sol.y!)})`}
              </text>
            </g>
          ) : null}
          {group !== 'solution' && sol.relation && sol.relation !== 'one' ? (
            <text
              x={W / 2}
              y={H - 14}
              textAnchor="middle"
              className="fill-danger text-sm font-medium"
              data-testid="lin-no-point"
            >
              {sol.relation === 'parallel' ? t('relation.parallel') : t('relation.same')}
            </text>
          ) : null}

          {state.l1.mode === 'points'
            ? (['p1', 'p2'] as const).map((h, i) => {
                const [x, y] = i === 0 ? [state.l1.x1, state.l1.y1] : [state.l1.x2, state.l1.y2];
                return (
                  <g
                    key={h}
                    data-handle={h}
                    className={hideFormula ? undefined : 'cursor-move'}
                    data-testid={`lin-${h}`}
                  >
                    <circle cx={X(x)} cy={Y(y)} r={16} className="fill-accent opacity-15" />
                    <circle cx={X(x)} cy={Y(y)} r={5.5} className="fill-accent" />
                    <text x={X(x) + 9} y={Y(y) + 18} className="fill-text text-xs font-semibold">
                      {`${i === 0 ? 'A' : 'B'}(${fmtNum(x, 2)}; ${fmtNum(y, 2)})`}
                    </text>
                  </g>
                );
              })
            : null}
          {state.l1.rel !== '=' || state.l2.rel !== '=' ? (
            <g data-handle="q" className="cursor-move" data-testid="lin-q">
              <circle cx={X(state.qx)} cy={Y(state.qy)} r={16} className="fill-warning/25" />
              <circle
                cx={X(state.qx)}
                cy={Y(state.qy)}
                r={5.5}
                className={
                  group === 'region' ? 'fill-warning' : qInside ? 'fill-success' : 'fill-danger'
                }
              />
              <text
                x={X(state.qx) + 9}
                y={Y(state.qy) - 9}
                className="fill-text text-xs font-semibold"
              >
                {`Q(${fmtNum(state.qx, 2)}; ${fmtNum(state.qy, 2)})`}
              </text>
            </g>
          ) : null}
        </svg>
        <div className="absolute right-2 top-2 flex gap-1">
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-md border border-border bg-surface text-lg"
            aria-label={t('zoomIn')}
            onClick={() => setView({ ...v, s: Math.min(2000, v.s * 1.4) })}
          >
            {'+'}
          </button>
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-md border border-border bg-surface text-lg"
            aria-label={t('zoomOut')}
            onClick={() => setView({ ...v, s: Math.max(2, v.s / 1.4) })}
          >
            {'−'}
          </button>
          <button
            type="button"
            className="min-h-11 rounded-md border border-border bg-surface px-2 text-sm"
            onClick={() => setView(null)}
            data-testid="lin-reset-view"
          >
            {t('resetView')}
          </button>
        </div>
      </div>
      <p className="text-xs text-text-muted">{hideFormula ? t('hintTask') : t('hint')}</p>
    </section>
  );
}
