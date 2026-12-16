'use client';

import {
  DERIV_ASK_GROUPS,
  analyze,
  derivativeLab,
  tryParseFormula,
  type DerivAnalysis,
  type DerivState,
} from '@knj/algebra';
import { fmtNum, useMeasuredWidth } from '@knj/ui/game';
import katex from 'katex';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
  type ReactNode,
} from 'react';
import { Readout } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.derivative'>>;

const groupOf = (ask: string | null) =>
  ask === null
    ? null
    : (Object.entries(DERIV_ASK_GROUPS).find(([, keys]) => keys.includes(ask))?.[0] ?? null);

function Tex({ tex, testId }: { tex: string; testId?: string }) {
  return (
    <span
      data-testid={testId}
      // KaTeX output of a formula the model built from the parsed tree (not user HTML).
      dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { throwOnError: false }) }}
    />
  );
}

/** Formulas to start from (the student may type any). */
const LIBRARY = [
  'x^2',
  'x^3 - 3x',
  'sqrt(x)',
  '1/x',
  '|x|',
  'sin x',
  'e^x',
  'ln x',
  'x + 4/x',
] as const;

const safeAnalyze = (s: DerivState): DerivAnalysis | null => {
  if ('error' in tryParseFormula(s.expr)) return null;
  try {
    return analyze(s);
  } catch {
    return null;
  }
};

/** М-06 «Производная и касательная» (lab specification, ADR-0017, ADR-0019). */
export default function DerivativeLab(props: KitViewProps<DerivState>) {
  const t = useTranslations('labs.kit.derivative');
  return (
    <KitFrame
      lab={derivativeLab}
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

function Scene({
  state,
  setState,
  values,
  hidden,
  conceal,
  t,
}: {
  state: DerivState;
  setState: (s: DerivState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: T;
}) {
  const set = (p: Partial<DerivState>) => setState({ ...state, ...p });
  const group = groupOf(hidden);
  const task = hidden !== null;
  const hideFormula = task && state.hideFormula;
  const A = useMemo(
    () => safeAnalyze(state),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.expr, state.x0, state.dx, state.from, state.to, state.motion],
  );
  const parsed = tryParseFormula(state.expr);
  const m = state.motion;
  const name = m ? 'x' : 'f';
  const arg = m ? 't' : 'x';

  const hid = (key: string) => conceal(key) || group === groupOf(key);
  const readout = (key: string) =>
    hid(key) ? '?' : values[key] === undefined ? '—' : fmtNum(values[key]!, 3);
  const count = (key: string) =>
    hid(key) ? '?' : values[key] === undefined ? '—' : String(values[key]);
  // In a task the formula of f′ would give the answer away.
  const derivHidden = task && group !== 'segment';
  const texArg = (tex: string) => (m ? tex.replace(/x/g, 't') : tex);

  // Animated secant: Δx shrinks towards 0.
  const [anim, setAnim] = useState(false);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  useEffect(() => {
    if (!anim) return;
    let raf = 0;
    const tick = () => {
      const s = stateRef.current;
      const next = Number((s.dx * 0.94).toFixed(4));
      if (Math.abs(next) <= 0.01) {
        setState({ ...s, dx: Math.sign(s.dx || 1) * 0.01 });
        setAnim(false);
        return;
      }
      setState({ ...s, dx: next });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [anim, setState]);

  const tangentText = () => {
    if (hid('tb') || hid('d')) return '?';
    if (values.d === undefined || values.tb === undefined) return '—';
    const b = values.tb;
    return `y = ${fmtNum(values.d, 3)}${arg} ${b < 0 ? '−' : '+'} ${fmtNum(Math.abs(b), 3)}`;
  };

  return (
    <div className="flex flex-col gap-5">
      <section
        className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3"
        aria-label={t('formulaLabel')}
      >
        {hideFormula ? null : (
          <>
            <label className="flex flex-col gap-1 text-xs text-text-muted">
              <span>{m ? t('formulaMotion') : t('formula')}</span>
              <input
                className="min-h-11 rounded-md border border-border bg-bg px-2 font-num text-base text-text"
                value={state.expr}
                placeholder="x^3 - 3x"
                maxLength={120}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => set({ expr: e.target.value })}
                aria-invalid={'error' in parsed}
                data-testid="deriv-expr"
              />
              {'error' in parsed && state.expr ? (
                <span className="text-danger">{t('formulaError', { at: parsed.at + 1 })}</span>
              ) : (
                <span>{t('formulaHint')}</span>
              )}
            </label>
            <div className="flex flex-wrap gap-2" aria-label={t('library')}>
              {LIBRARY.map((src) => (
                <button
                  key={src}
                  type="button"
                  className="min-h-11 rounded-md border border-border bg-surface-muted px-3 font-num text-sm"
                  onClick={() => set({ expr: src })}
                  data-testid={`deriv-lib-${src}`}
                >
                  {src}
                </button>
              ))}
            </div>
          </>
        )}
        <div className="grid gap-2 sm:grid-cols-3">
          <FormulaBox label={`${name}(${arg})`} testId="deriv-f">
            {hideFormula ? '?' : A ? <Tex tex={`${name}(${arg}) = ${texArg(A.fTex)}`} /> : '—'}
          </FormulaBox>
          <FormulaBox label={m ? t('velocity') : `f′(x)`} testId="deriv-d1">
            {derivHidden ? (
              '?'
            ) : A ? (
              <Tex tex={`${m ? 'v' : "f'"}(${arg}) = ${texArg(A.d1Tex)}`} />
            ) : (
              '—'
            )}
          </FormulaBox>
          <FormulaBox label={m ? t('acceleration') : `f″(x)`} testId="deriv-d2">
            {derivHidden ? (
              '?'
            ) : A && A.d2Tex.length <= 70 ? (
              <Tex tex={`${m ? 'a' : "f''"}(${arg}) = ${texArg(A.d2Tex)}`} />
            ) : A ? (
              t('long')
            ) : (
              '—'
            )}
          </FormulaBox>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={state.showDeriv}
              onChange={(e) => set({ showDeriv: e.target.checked })}
              data-testid="deriv-show-d1"
            />
            {m ? t('showVelocity') : t('showDeriv')}
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={state.motion}
              onChange={(e) => set({ motion: e.target.checked })}
              data-testid="deriv-motion"
            />
            {t('motion')}
          </label>
        </div>
      </section>

      <Plane
        state={state}
        set={set}
        A={A}
        group={group}
        task={task}
        hideFormula={hideFormula}
        derivHidden={derivHidden}
        hiddenAsk={hidden}
        t={t}
      />

      <section className="flex flex-col gap-3" aria-labelledby="deriv-point">
        <h2 id="deriv-point" className="text-sm font-semibold">
          {m ? t('pointTitleMotion') : t('pointTitle')}
        </h2>
        <div className="flex flex-wrap items-end gap-2">
          <NumField
            label={m ? 't₀' : 'x₀'}
            value={state.x0}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ x0: v })}
            testId="deriv-x0"
          />
          <NumField
            label="Δx"
            value={state.dx}
            min={-100}
            max={100}
            allowEmpty={false}
            onChange={(v) => v !== undefined && v !== 0 && set({ dx: v })}
            testId="deriv-dx"
          />
          <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-text-muted">
            <span>{t('dxSlider')}</span>
            <input
              type="range"
              min={-3}
              max={3}
              step={0.01}
              value={Math.max(-3, Math.min(3, state.dx))}
              onChange={(e) => {
                const v = Number(e.target.value);
                set({ dx: v === 0 ? 0.01 : v });
              }}
              className="min-h-11 accent-accent"
              data-testid="deriv-dx-slider"
            />
          </label>
          <button
            type="button"
            className="min-h-11 rounded-md border border-border bg-surface px-3 text-sm"
            onClick={() => setAnim(true)}
            disabled={anim}
            data-testid="deriv-shrink"
          >
            {t('shrink')}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Readout label={`${name}(${fmtNum(state.x0, 3)})`} testId="readout-y">
            {readout('y')}
          </Readout>
          <Readout label={m ? t('value.v') : t('value.d')} testId="readout-d">
            {readout(m ? 'v' : 'd')}
          </Readout>
          <Readout label={m ? t('value.a') : t('value.d2')} testId="readout-d2">
            {readout(m ? 'a' : 'd2')}
          </Readout>
          <Readout label={t('value.sec', { dx: fmtNum(state.dx, 3) })} testId="readout-sec">
            {readout('sec')}
          </Readout>
          <div className="col-span-2">
            <Readout label={t('value.tangent')} testId="readout-tangent">
              {tangentText()}
            </Readout>
          </div>
          <Readout label={t('value.angle')} testId="readout-angle">
            {hid('angle') ? '?' : values.angle === undefined ? '—' : `${fmtNum(values.angle, 1)}°`}
          </Readout>
          <Readout label={t('value.tx0')} testId="readout-tx0">
            {readout('tx0')}
          </Readout>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="deriv-analysis">
        <h2 id="deriv-analysis" className="text-sm font-semibold">
          {t('analysisTitle')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <NumField
            label={t('from')}
            value={state.from}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ from: v })}
            testId="deriv-from"
          />
          <NumField
            label={t('to')}
            value={state.to}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ to: v })}
            testId="deriv-to"
          />
        </div>
        {A && group !== 'analysis' ? <SignTable A={A} state={state} t={t} /> : null}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Readout label={t('value.nStat')} testId="readout-nStat">
            {count('nStat')}
          </Readout>
          <div className="col-span-2">
            <Readout label={t('value.stationary')} testId="readout-stationary">
              {group === 'analysis'
                ? '?'
                : !A
                  ? '—'
                  : A.stationary.length
                    ? A.stationary
                        .slice(0, 8)
                        .map((x) => fmtNum(x, 3))
                        .join('; ')
                    : t('none')}
            </Readout>
          </div>
          <Readout label={t('value.nExt')} testId="readout-nExt">
            {count('nExt')}
          </Readout>
          <Readout label={t('value.max')} testId="readout-max">
            {hid('xMax') || hid('fMax')
              ? '?'
              : values.xMax === undefined
                ? t('none')
                : `${arg} = ${fmtNum(values.xMax, 3)}; ${name} = ${fmtNum(values.fMax!, 3)}`}
          </Readout>
          <Readout label={t('value.min')} testId="readout-min">
            {hid('xMin') || hid('fMin')
              ? '?'
              : values.xMin === undefined
                ? t('none')
                : `${arg} = ${fmtNum(values.xMin, 3)}; ${name} = ${fmtNum(values.fMin!, 3)}`}
          </Readout>
          <Readout label={t('value.incLen')} testId="readout-incLen">
            {readout('incLen')}
          </Readout>
          <Readout label={t('value.decLen')} testId="readout-decLen">
            {readout('decLen')}
          </Readout>
          <Readout label={t('value.segMax')} testId="readout-segMax">
            {readout('segMax')}
          </Readout>
          <Readout label={t('value.segMin')} testId="readout-segMin">
            {readout('segMin')}
          </Readout>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="deriv-slope">
        <h2 id="deriv-slope" className="text-sm font-semibold">
          {t('slopeTitle')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <NumField
            label="k"
            value={state.slope}
            min={-1000}
            max={1000}
            allowEmpty={false}
            onChange={(v) => v !== undefined && set({ slope: v })}
            testId="deriv-slope"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Readout label={t('value.nk', { k: fmtNum(state.slope, 3) })} testId="readout-nk">
            {count('nk')}
          </Readout>
          <Readout label={t('value.xk1')} testId="readout-xk1">
            {readout('xk1')}
          </Readout>
        </div>
      </section>
    </div>
  );
}

function FormulaBox({
  label,
  testId,
  children,
}: {
  label: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs text-text-muted">{label}</span>
      <span className="overflow-x-auto text-base" data-testid={testId}>
        {children}
      </span>
    </div>
  );
}

/** Signs of f′ on the segment: intervals with +/− and arrows, the turning points between. */
function SignTable({ A, state, t }: { A: DerivAnalysis; state: DerivState; t: T }) {
  const mono = A.monotony;
  if (!mono.length) return null;
  const arg = state.motion ? 't' : 'x';
  const cells: ReactNode[] = [];
  mono.forEach((iv, i) => {
    if (i > 0) {
      const e = A.extrema.find((x) => Math.abs(x.x - iv.from) < 1e-6);
      cells.push(
        <div key={`p${i}`} className="flex flex-col items-center px-1 text-xs">
          <span className="font-num">{fmtNum(iv.from, 3)}</span>
          <span className="text-text-muted">
            {e ? t(e.kind === 'max' ? 'maxShort' : 'minShort') : '·'}
          </span>
        </div>,
      );
    }
    cells.push(
      <div
        key={`i${i}`}
        className="flex min-w-16 flex-1 flex-col items-center rounded border border-border bg-surface-muted px-2 py-1"
      >
        <span
          className={
            iv.dir === 'up'
              ? 'font-semibold text-success'
              : iv.dir === 'down'
                ? 'font-semibold text-danger'
                : ''
          }
        >
          {iv.dir === 'up' ? '+' : iv.dir === 'down' ? '−' : '0'}
        </span>
        <span aria-label={t(`dir.${iv.dir}`)}>
          {iv.dir === 'up' ? '↗' : iv.dir === 'down' ? '↘' : '→'}
        </span>
      </div>,
    );
  });
  return (
    <div className="flex flex-col gap-1" data-testid="deriv-signs">
      <span className="text-xs text-text-muted">
        {t('signs', { arg, from: fmtNum(state.from, 3), to: fmtNum(state.to, 3) })}
      </span>
      <div className="flex items-center gap-1 overflow-x-auto">{cells}</div>
    </div>
  );
}

interface View {
  cx: number;
  cy: number;
  s: number;
  /** y-scale relative to x (graphs of x³ need a squeezed y). */
  k: number;
}
const NICE = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000];
const tickStep = (s: number) => NICE.find((v) => v * s >= 56) ?? 2000;

/** Plane with f, f′, the point with its tangent, the secant and the extrema. */
function Plane({
  state,
  set,
  A,
  group,
  task,
  hideFormula,
  derivHidden,
  hiddenAsk,
  t,
}: {
  state: DerivState;
  set: (p: Partial<DerivState>) => void;
  hiddenAsk: string | null;
  A: DerivAnalysis | null;
  group: string | null;
  task: boolean;
  hideFormula: boolean;
  derivHidden: boolean;
  t: T;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = Math.round(Math.min(480, Math.max(300, W * 0.6)));
  const f = A?.f ?? (() => NaN);

  const fitView = (): View => {
    const { from, to } = state;
    const lo = Math.min(from, state.x0);
    const hi = Math.max(to, state.x0);
    const span = Math.max(1, hi - lo) * 1.15;
    const ys: number[] = [];
    for (let i = 0; i <= 200; i++) {
      const y = f(lo + ((hi - lo) * i) / 200);
      if (Number.isFinite(y)) ys.push(y);
    }
    ys.sort((p, q) => p - q);
    // Near a pole (1/x) the tails run away: then 5 % on each side is cut; otherwise all is shown.
    const full = [ys[0] ?? -1, ys[ys.length - 1] ?? 1];
    const core = [ys[Math.floor(ys.length * 0.05)] ?? -1, ys[Math.ceil(ys.length * 0.95) - 1] ?? 1];
    const wild = full[1]! - full[0]! > 4 * Math.max(1e-9, core[1]! - core[0]!);
    const yLo = Math.min(0, (wild ? core : full)[0]!);
    const yHi = Math.max(0, (wild ? core : full)[1]!);
    const ySpan = Math.max(1, (yHi - yLo) * 1.25);
    const s = W / span;
    const k = Math.min(1, Math.max(0.01, H / ySpan / s));
    return { cx: (lo + hi) / 2, cy: (yLo + yHi) / 2, s, k };
  };
  const [view, setView] = useState<View | null>(null);
  const v = view ?? fitView();
  const sy = v.s * v.k;
  const X = (x: number) => W / 2 + (x - v.cx) * v.s;
  const Y = (y: number) => H / 2 - (y - v.cy) * sy;
  const wx = (px: number) => v.cx + (px - W / 2) / v.s;
  const wy = (py: number) => v.cy - (py - H / 2) / sy;
  const stepX = tickStep(v.s);
  const stepY = tickStep(sy);

  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ kind: 'pan' | 'pinch' | 'point'; v: View; d?: number } | null>(null);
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
      const s = Math.min(5000, Math.max(0.5, cur.s * Math.exp(-e.deltaY * 0.0015)));
      const mx = cur.cx + (px - W / 2) / cur.s;
      const my = cur.cy - (py - H / 2) / (cur.s * cur.k);
      setView({ ...cur, s, cx: mx - (px - W / 2) / s, cy: my + (py - H / 2) / (s * cur.k) });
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
    const onPoint = (e.target as Element).closest?.('[data-handle="p"]');
    gesture.current = { kind: onPoint && !hideFormula ? 'point' : 'pan', v };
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
      setView({ ...g.v, s: Math.min(5000, Math.max(0.5, (g.v.s * d) / (g.d || d))) });
    } else if (g.kind === 'pan') {
      setView({
        ...g.v,
        cx: g.v.cx - (p.x - start.current.x) / g.v.s,
        cy: g.v.cy + (p.y - start.current.y) / (g.v.s * g.v.k),
      });
    } else if (g.kind === 'point') {
      // The point slides along the graph; x₀ snaps to a tenth of the grid step.
      const snap = stepX / 10;
      setView(g.v);
      set({ x0: Number((Math.round(wx(p.x) / snap) * snap).toFixed(6)) });
    }
  };
  const onUp = (e: RPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (!pointers.current.size) gesture.current = null;
  };

  const ticks = (lo: number, hi: number, step: number) => {
    const out: number[] = [];
    for (let x = Math.ceil(lo / step) * step; x <= hi && out.length < 400; x += step)
      out.push(Number(x.toFixed(6)));
    return out;
  };
  const gx = ticks(wx(0), wx(W), stepX);
  const gy = ticks(wy(H), wy(0), stepY);
  const axisY = Math.min(H - 14, Math.max(14, Y(0)));
  const axisX = Math.min(W - 24, Math.max(24, X(0)));

  /** Path of a function with breaks where it is undefined or jumps (poles). */
  const pathOf = (g: (x: number) => number) => {
    let d = '';
    let pen = false;
    let prev = NaN;
    for (let px = 0; px <= W; px += 2) {
      const y = g(wx(px));
      const s = Y(y);
      const okY = Number.isFinite(y) && s > -4 * H && s < 5 * H;
      const jump = Number.isFinite(prev) && Math.abs(s - prev) > 2 * H;
      if (!okY || jump) {
        pen = false;
        prev = okY ? s : NaN;
        if (!okY) continue;
      }
      d += `${pen ? 'L' : 'M'}${px.toFixed(1)} ${s.toFixed(1)}`;
      pen = true;
      prev = s;
    }
    return d;
  };

  const x0 = state.x0;
  const y0 = A?.y;
  const pointHidden = group === 'point';
  const showD1 = state.showDeriv && !derivHidden && A;
  /** A line through (x0, y0) with slope k from x = a to x = b (screen ends clipped by the svg). */
  const seg = (k: number, a: number, b: number) =>
    `M${X(a)} ${Y(y0! + k * (a - x0))}L${X(b)} ${Y(y0! + k * (b - x0))}`;
  const far = (wx(W) - wx(0)) * 2;
  const xq = x0 + state.dx;
  const yq = f(xq);
  const exHidden = group === 'analysis';
  const secHidden = hiddenAsk === 'sec';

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
          data-testid="deriv-plane"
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
            {state.motion ? 't' : 'x'}
          </text>
          <text x={axisX + 6} y={14} className="fill-text text-sm italic">
            {state.motion ? 'x' : 'y'}
          </text>

          {showD1 ? (
            <path
              d={pathOf(A.d1)}
              className="fill-none stroke-info"
              strokeWidth={2}
              strokeDasharray="7 5"
              data-testid="deriv-d1-curve"
            />
          ) : null}
          {A ? (
            <path
              d={pathOf(f)}
              className="fill-none stroke-accent"
              strokeWidth={2.5}
              data-testid="deriv-curve"
            />
          ) : null}

          {/* Extrema */}
          {A && !exHidden
            ? A.extrema.slice(0, 12).map((e) => (
                <g key={`e${e.x}`} data-testid={`deriv-${e.kind}`}>
                  <circle cx={X(e.x)} cy={Y(e.y)} r={5} className="fill-warning" />
                  <text
                    x={X(e.x)}
                    y={Y(e.y) + (e.kind === 'max' ? -10 : 18)}
                    textAnchor="middle"
                    className="fill-text text-xs font-semibold"
                  >
                    {t(e.kind === 'max' ? 'maxShort' : 'minShort')}
                  </text>
                </g>
              ))
            : null}

          {/* Secant through P and Q */}
          {A && y0 !== undefined && Number.isFinite(yq) && state.dx !== 0 && !secHidden ? (
            <g data-testid="deriv-secant">
              <path
                d={seg((yq - y0) / state.dx, x0 - far, x0 + far)}
                className="stroke-text-muted"
                strokeWidth={1.5}
                strokeDasharray="5 4"
              />
              <line
                x1={X(x0)}
                y1={Y(y0)}
                x2={X(xq)}
                y2={Y(y0)}
                className="stroke-text-muted"
                strokeWidth={1}
              />
              <line
                x1={X(xq)}
                y1={Y(y0)}
                x2={X(xq)}
                y2={Y(yq)}
                className="stroke-text-muted"
                strokeWidth={1}
              />
              <text
                x={(X(x0) + X(xq)) / 2}
                y={Y(y0) + 16}
                textAnchor="middle"
                className="fill-text-muted text-xs"
              >
                {'Δx'}
              </text>
              <circle
                cx={X(xq)}
                cy={Y(yq)}
                r={4.5}
                className="fill-surface stroke-text"
                strokeWidth={1.5}
              />
              <text x={X(xq) + 8} y={Y(yq) - 8} className="fill-text text-xs font-semibold">
                {'Q'}
              </text>
            </g>
          ) : null}

          {/* Tangent, two half-tangents at a corner, or a vertical tangent */}
          {A && y0 !== undefined && !pointHidden ? (
            A.point === 'kink' ? (
              <g data-testid="deriv-half-tangents">
                <path
                  d={seg(A.left!, x0 - far, x0)}
                  className="stroke-danger"
                  strokeWidth={3}
                  strokeDasharray="8 5"
                />
                <path
                  d={seg(A.right!, x0, x0 + far)}
                  className="stroke-danger"
                  strokeWidth={3}
                  strokeDasharray="8 5"
                />
              </g>
            ) : A.point === 'vertical' ? (
              <line
                x1={X(x0)}
                y1={0}
                x2={X(x0)}
                y2={H}
                className="stroke-danger"
                strokeWidth={2}
                data-testid="deriv-vertical"
              />
            ) : A.d !== undefined ? (
              <path
                d={seg(A.d, x0 - far, x0 + far)}
                className="stroke-success"
                strokeWidth={2}
                data-testid="deriv-tangent"
              />
            ) : null
          ) : null}

          {/* The point P */}
          {A && y0 !== undefined ? (
            <g
              data-handle="p"
              className={hideFormula ? '' : 'cursor-ew-resize'}
              data-testid="deriv-point"
            >
              {hideFormula ? null : (
                <circle cx={X(x0)} cy={Y(y0)} r={16} className="fill-accent opacity-15" />
              )}
              <circle cx={X(x0)} cy={Y(y0)} r={6} className="fill-accent" />
              <text
                x={X(x0) - 10}
                y={Y(y0) - 10}
                textAnchor="end"
                className="fill-text text-xs font-semibold"
              >
                {'P'}
              </text>
            </g>
          ) : A ? (
            <line
              x1={X(x0)}
              y1={0}
              x2={X(x0)}
              y2={H}
              className="stroke-danger"
              strokeDasharray="2 4"
              data-testid="deriv-outside"
            />
          ) : null}
        </svg>
        <div className="absolute right-2 top-2 flex gap-1">
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-md border border-border bg-surface text-lg"
            aria-label={t('zoomIn')}
            onClick={() => setView({ ...v, s: Math.min(5000, v.s * 1.4) })}
          >
            {'+'}
          </button>
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-md border border-border bg-surface text-lg"
            aria-label={t('zoomOut')}
            onClick={() => setView({ ...v, s: Math.max(0.5, v.s / 1.4) })}
          >
            {'−'}
          </button>
          <button
            type="button"
            className="min-h-11 rounded-md border border-border bg-surface px-2 text-sm"
            onClick={() => setView(null)}
            data-testid="deriv-reset-view"
          >
            {t('resetView')}
          </button>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted" aria-hidden>
        <span>
          <span className="text-accent">{'━'}</span> {state.motion ? 'x(t)' : 'f(x)'}
        </span>
        {showD1 ? (
          <span>
            <span className="text-info">{'╍'}</span> {state.motion ? 'v(t)' : 'f′(x)'}
          </span>
        ) : null}
        {!pointHidden ? (
          <span>
            <span className="text-success">{'━'}</span> {t('legendTangent')}
          </span>
        ) : null}
        <span>
          <span>{'╍'}</span> {t('legendSecant')}
        </span>
      </div>
      <p className="text-xs text-text-muted">{task ? t('hintTask') : t('hint')}</p>
    </section>
  );
}
