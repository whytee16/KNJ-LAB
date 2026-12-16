'use client';

import {
  QUAD_ASK_GROUPS,
  exactRoots,
  factoredTex,
  generalTex,
  quadratic,
  rootsOf,
  vertexTex,
  type QuadState,
} from '@knj/algebra';
import { exactForm } from '@knj/geometry';
import { fmtNum, useMeasuredWidth } from '@knj/ui/game';
import katex from 'katex';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Readout } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.quadratic'>>;

const groupOf = (ask: string | null) =>
  ask === null
    ? null
    : (Object.entries(QUAD_ASK_GROUPS).find(([, keys]) => keys.includes(ask))?.[0] ?? null);

/** «1,732 = √3» when the exact form is short. */
function valueText(x: number): string {
  const e = exactForm(x);
  const shown = fmtNum(x, 3);
  return e && /[√/]/.test(e.text) && !e.text.includes('π') ? `${shown} = ${e.text}` : shown;
}

function Tex({ tex, testId }: { tex: string; testId?: string }) {
  return (
    <span
      data-testid={testId}
      // KaTeX output of a formula built by the model from numbers (not user HTML).
      dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { throwOnError: false }) }}
    />
  );
}

/** М-03 «Квадратичная функция и квадратные уравнения» (lab specification, ADR-0017, ADR-0019). */
export default function QuadraticLab(props: KitViewProps<QuadState>) {
  const t = useTranslations('labs.kit.quadratic');
  return (
    <KitFrame
      lab={quadratic}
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

const SLIDERS = {
  a: { min: -5, max: 5, step: 0.5 },
  b: { min: -20, max: 20, step: 1 },
  c: { min: -20, max: 20, step: 1 },
} as const;

function Scene({
  state,
  setState,
  values,
  hidden,
  conceal,
  t,
}: {
  state: QuadState;
  setState: (s: QuadState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
}) {
  const set = (p: Partial<QuadState>) => setState({ ...state, ...p });
  const group = groupOf(hidden);
  const hideFormula = hidden !== null && state.hideFormula;
  const { a, b, c } = state;
  const linear = a === 0;
  const D = b * b - 4 * a * c;

  const hid = (key: string) => conceal(key) || group === groupOf(key);
  const readout = (key: string) =>
    hid(key) ? '?' : values[key] === undefined ? '—' : valueText(values[key]!);
  const count = (key: string) =>
    hid(key) ? '?' : values[key] === undefined ? '—' : String(values[key]);
  const exact = linear ? null : exactRoots(a, b, c);
  const rootsText = () => {
    if (group === 'roots') return null;
    if (linear) return '—';
    if (D < 0) return t('noRoots');
    if (exact)
      return (
        <Tex
          tex={exact.length === 1 ? `x = ${exact[0]}` : `x_1 = ${exact[0]},\\ x_2 = ${exact[1]}`}
        />
      );
    return rootsOf(a, b, c)
      .map((r) => fmtNum(r, 3))
      .join('; ');
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-2" aria-label={t('formsLabel')}>
        <div
          className="grid gap-2 rounded-md border border-border bg-surface p-3 sm:grid-cols-3"
          data-testid="quad-forms"
        >
          <Form label={t('form.general')} testId="quad-general">
            {hideFormula ? (
              'y = ?'
            ) : linear ? (
              `y = ${fmtNum(b, 3)}x + ${fmtNum(c, 3)}`
            ) : (
              <Tex tex={`y = ${generalTex(a, b, c)}`} />
            )}
          </Form>
          <Form label={t('form.vertex')} testId="quad-vertex">
            {hideFormula || group === 'vertex' ? (
              '?'
            ) : linear ? (
              '—'
            ) : (
              <Tex tex={`y = ${vertexTex(a, b, c)}`} />
            )}
          </Form>
          <Form label={t('form.factored')} testId="quad-factored">
            {hideFormula || group === 'roots' ? (
              '?'
            ) : linear ? (
              '—'
            ) : D < 0 ? (
              t('noFactor')
            ) : (
              <Tex tex={`y = ${factoredTex(a, b, c)}`} />
            )}
          </Form>
        </div>
      </section>

      <Plane state={state} set={set} group={group} hideFormula={hideFormula} t={t} />

      {!hideFormula ? (
        <section className="grid gap-3 sm:grid-cols-3" aria-label={t('coefsLabel')}>
          {(['a', 'b', 'c'] as const).map((key) => (
            <div key={key} className="flex flex-col gap-1">
              <NumField
                label={key}
                value={state[key]}
                min={key === 'a' ? -100 : -1000}
                max={key === 'a' ? 100 : 1000}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ [key]: v })}
                testId={`quad-${key}`}
              />
              <input
                type="range"
                aria-label={t('slider', { key })}
                min={SLIDERS[key].min}
                max={SLIDERS[key].max}
                step={SLIDERS[key].step}
                value={Math.min(SLIDERS[key].max, Math.max(SLIDERS[key].min, state[key]))}
                onChange={(e) => set({ [key]: Number(e.target.value) })}
                className="min-h-11 accent-accent"
                data-testid={`quad-${key}-slider`}
              />
            </div>
          ))}
        </section>
      ) : null}

      <section className="flex flex-col gap-3" aria-labelledby="quad-roots">
        <h2 id="quad-roots" className="text-sm font-semibold">
          {t('rootsTitle')}
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Readout label="D = b² − 4ac" testId="readout-D">
            {readout('D')}
          </Readout>
          <Readout label={t('value.nRoots')} testId="readout-nRoots">
            {count('nRoots')}
          </Readout>
          <div className="col-span-2">
            <Readout label={t('value.roots')} testId="readout-roots">
              {rootsText() ?? '?'}
            </Readout>
          </div>
          <Readout label={t('value.sum')} testId="readout-sum">
            {readout('sum')}
          </Readout>
          <Readout label={t('value.prod')} testId="readout-prod">
            {readout('prod')}
          </Readout>
          <Readout label="x₁² + x₂²" testId="readout-sumSq">
            {readout('sumSq')}
          </Readout>
          <Readout label="|x₁ − x₂|" testId="readout-diff">
            {readout('diff')}
          </Readout>
          <Readout label="1/x₁ + 1/x₂" testId="readout-invSum">
            {readout('invSum')}
          </Readout>
          <Readout label="x₁³ + x₂³" testId="readout-cubes">
            {readout('cubes')}
          </Readout>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="quad-vertex-title">
        <h2 id="quad-vertex-title" className="text-sm font-semibold">
          {t('vertexTitle')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <NumField
            label={t('from')}
            value={state.from}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ from: v })}
            testId="quad-from"
          />
          <NumField
            label={t('to')}
            value={state.to}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ to: v })}
            testId="quad-to"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Readout label={t('value.vertex')} testId="readout-vertex">
            {hid('xv') || hid('yv')
              ? '?'
              : values.xv === undefined
                ? '—'
                : `(${fmtNum(values.xv, 3)}; ${fmtNum(values.yv!, 3)})`}
          </Readout>
          <Readout label={a < 0 ? t('value.yMax') : t('value.yMin')} testId="readout-ext">
            {readout(a < 0 ? 'yMax' : 'yMin')}
          </Readout>
          <Readout label={t('value.segMin')} testId="readout-segMin">
            {readout('segMin')}
          </Readout>
          <Readout label={t('value.segMax')} testId="readout-segMax">
            {readout('segMax')}
          </Readout>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="quad-points">
        <h2 id="quad-points" className="text-sm font-semibold">
          {t('pointsTitle')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <NumField
            label={t('x0')}
            value={state.x0}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ x0: v })}
            testId="quad-x0"
          />
          <NumField
            label={t('k')}
            value={state.k}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ k: v })}
            testId="quad-k"
          />
          <NumField
            label={t('p')}
            value={state.p}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ p: v })}
            testId="quad-p"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Readout label={t('value.y', { x: fmtNum(state.x0, 3) })} testId="readout-y">
            {readout('y')}
          </Readout>
          <Readout label={t('value.y0')} testId="readout-y0">
            {readout('y0')}
          </Readout>
          <Readout label={t('value.nLevel', { k: fmtNum(state.k, 3) })} testId="readout-nLevel">
            {count('nLevel')}
          </Readout>
          <Readout label={t('value.level', { k: fmtNum(state.k, 3) })} testId="readout-level">
            {group === 'level'
              ? '?'
              : linear
                ? '—'
                : rootsOf(a, b, c - state.k)
                    .map((r) => fmtNum(r, 3))
                    .join('; ') || t('none')}
          </Readout>
          <Readout label={t('value.fp', { p: fmtNum(state.p, 3) })} testId="readout-fp">
            {readout('fp')}
          </Readout>
          <Readout label={t('value.nLess', { p: fmtNum(state.p, 3) })} testId="readout-nLess">
            {count('nLess')}
          </Readout>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="quad-param">
        <h2 id="quad-param" className="text-sm font-semibold">
          {t('paramTitle')}
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Readout label={t('value.cOne')} testId="readout-cOne">
            {readout('cOne')}
          </Readout>
          <Readout label={t('value.bOne')} testId="readout-bOne">
            {hid('bOne')
              ? '?'
              : values.bOne === undefined
                ? t('none')
                : `±${valueText(values.bOne)}`}
          </Readout>
          <Readout label={t('value.cNone')} testId="readout-cNone">
            {readout('cNone')}
          </Readout>
        </div>
      </section>
    </div>
  );
}

function Form({
  label,
  testId,
  children,
}: {
  label: string;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-text-muted">{label}</span>
      <span className="text-base" data-testid={testId}>
        {children}
      </span>
    </div>
  );
}

interface View {
  cx: number;
  cy: number;
  s: number;
}
const NICE = [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
const tickStep = (s: number) => NICE.find((v) => v * s >= 36) ?? 1000;
const snapTo = (x: number, step: number) => Number((Math.round(x / step) * step).toFixed(6));

/** The parabola: pan and zoom like М-01, the vertex is dragged by the finger (a stays). */
function Plane({
  state,
  set,
  group,
  hideFormula,
  t,
}: {
  state: QuadState;
  set: (p: Partial<QuadState>) => void;
  group: string | null;
  hideFormula: boolean;
  t: T;
}) {
  const { a, b, c } = state;
  const linear = a === 0;
  const f = (x: number) => a * x * x + b * x + c;
  const xv = linear ? 0 : -b / (2 * a);
  const yv = linear ? c : f(xv);
  const roots = linear ? [] : rootsOf(a, b, c);
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = Math.round(Math.min(480, Math.max(300, W * 0.6)));

  // Fit: the vertex, the roots and the y-intercept, at a scale where the parabola is readable.
  const fitView = (): View => {
    const xs = [xv, 0, ...roots];
    const ys = [yv, 0, c];
    const xLo = Math.min(...xs);
    const xHi = Math.max(...xs);
    const yLo = Math.min(...ys);
    const yHi = Math.max(...ys);
    const xSpan = Math.min(40, Math.max(6, (xHi - xLo) * 1.5 + 3));
    const ySpan = Math.min(400, Math.max(4, (yHi - yLo) * 1.35 + 2));
    const s = Math.min(W / xSpan, H / ySpan);
    return { cx: (xLo + xHi) / 2, cy: (yLo + yHi) / 2, s };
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
  const gesture = useRef<{ kind: 'pan' | 'pinch' | 'vertex'; v: View; d?: number } | null>(null);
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

  const vertexHidden = group === 'vertex' || hideFormula;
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
    const onVertex = (e.target as Element).closest?.('[data-handle="v"]');
    // In a task the parabola is given: the vertex does not move.
    gesture.current = { kind: onVertex && !hideFormula ? 'vertex' : 'pan', v };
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
    } else if (g.kind === 'vertex' && !linear) {
      // a(x − m)² + n with the new vertex: b = −2am, c = am² + n.
      const m = snapTo(wx(p.x), step / 2);
      const n = snapTo(wy(p.y), step / 2);
      setView(g.v);
      set({ b: Number((-2 * a * m).toFixed(6)), c: Number((a * m * m + n).toFixed(6)) });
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
  let path = '';
  for (let px = 0; px <= W; px += 2) {
    const sy = Y(f(wx(px)));
    if (sy < -4 * H || sy > 5 * H) continue;
    path += `${path ? 'L' : 'M'}${px.toFixed(1)} ${sy.toFixed(1)}`;
  }
  const yx0 = f(state.x0);
  const rootsHidden = group === 'roots';
  const level = linear ? [] : rootsOf(a, b, c - state.k);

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
          data-testid="quad-plane"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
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

          {/* Axis of symmetry x = x_в */}
          {!linear && !vertexHidden ? (
            <line
              x1={X(xv)}
              y1={0}
              x2={X(xv)}
              y2={H}
              className="stroke-accent"
              strokeDasharray="6 5"
              strokeWidth={1.2}
              data-testid="quad-axis"
            />
          ) : null}
          {/* Level line y = k */}
          {state.k !== 0 ? (
            <line
              x1={0}
              y1={Y(state.k)}
              x2={W}
              y2={Y(state.k)}
              className="stroke-info"
              strokeDasharray="4 4"
            />
          ) : null}
          <path
            d={path}
            className="fill-none stroke-accent"
            strokeWidth={2.5}
            data-testid="quad-curve"
          />

          {group !== 'level'
            ? level.map((x) => (
                <circle
                  key={`l${x}`}
                  cx={X(x)}
                  cy={Y(state.k)}
                  r={4.5}
                  className="fill-info"
                  data-testid="quad-level-point"
                />
              ))
            : null}
          {!rootsHidden
            ? roots.map((x) => (
                <circle
                  key={`r${x}`}
                  cx={X(x)}
                  cy={Y(0)}
                  r={5}
                  className="fill-text"
                  data-testid="quad-root"
                />
              ))
            : null}
          {!linear && D(state) < 0 && !rootsHidden ? (
            <text
              x={W / 2}
              y={Math.max(24, Math.min(H - 32, Y(0) - 12))}
              textAnchor="middle"
              className="fill-danger text-sm font-medium"
              data-testid="quad-no-roots"
            >
              {t('noRootsPlane')}
            </text>
          ) : null}
          {/* Point p on the x-axis */}
          {state.p !== 0 ? (
            <path
              d={`M${X(state.p)} ${Y(0) + 2} l-6 10 h12 z`}
              className="fill-warning"
              data-testid="quad-p-mark"
            />
          ) : null}
          {/* f(x₀) */}
          {group !== 'point' ? (
            <g>
              <line
                x1={X(state.x0)}
                y1={Y(0)}
                x2={X(state.x0)}
                y2={Y(yx0)}
                className="stroke-text-muted"
                strokeDasharray="3 3"
              />
              <circle
                cx={X(state.x0)}
                cy={Y(yx0)}
                r={4}
                className="fill-surface stroke-text"
                strokeWidth={1.5}
                data-testid="quad-x0-point"
              />
            </g>
          ) : null}
          {!linear && !vertexHidden ? (
            <g data-handle="v" className="cursor-move" data-testid="quad-vertex-handle">
              <circle cx={X(xv)} cy={Y(yv)} r={16} className="fill-accent opacity-15" />
              <circle cx={X(xv)} cy={Y(yv)} r={6} className="fill-accent" />
              <text
                x={X(xv) + 10}
                y={Y(yv) + (a > 0 ? 18 : -10)}
                className="fill-text text-xs font-semibold"
              >
                {`(${fmtNum(xv, 2)}; ${fmtNum(yv, 2)})`}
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
            data-testid="quad-reset-view"
          >
            {t('resetView')}
          </button>
        </div>
      </div>
      <p className="text-xs text-text-muted">{hideFormula ? t('hintTask') : t('hint')}</p>
    </section>
  );
}

const D = (s: QuadState) => s.b * s.b - 4 * s.a * s.c;
