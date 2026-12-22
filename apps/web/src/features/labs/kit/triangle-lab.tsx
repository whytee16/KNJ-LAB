'use client';

import {
  circumcentre,
  placeTriangle,
  solveTri,
  triangleLab,
  type Tri,
  type TriState,
} from '@knj/geometry';
import { fmtNum, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { Readout, ToolButton } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.triangle'>>;
type Key = 'a' | 'b' | 'c' | 'A' | 'B' | 'C';
const SIDES = ['a', 'b', 'c'] as const;
const ANGLES = ['A', 'B', 'C'] as const;
const RIGHT = '90°';

/** Ready-made cases of solving a triangle and applied settings (free mode). */
type PresetKey =
  | 'legs'
  | 'legAngle'
  | 'sss'
  | 'sas'
  | 'asa'
  | 'ssa'
  | 'impossible'
  | 'tower'
  | 'ladder'
  | 'ships'
  | 'river';
const PRESETS: Record<PresetKey, Partial<TriState>> = {
  legs: { right: true, given: { a: 3, b: 4 } },
  legAngle: { right: true, given: { b: 10, A: 30 } },
  sss: { right: false, given: { a: 7, b: 8, c: 5 } },
  sas: { right: false, given: { b: 8, c: 3, A: 60 } },
  asa: { right: false, given: { a: 4, A: 30, B: 45 } },
  ssa: { right: false, given: { a: 2, b: 3, A: 30 } },
  impossible: { right: false, given: { a: 2, b: 3, c: 6 } },
  tower: { right: true, given: { b: 20, A: 45 }, story: 'tower' },
  ladder: { right: true, given: { c: 6, A: 60 }, story: 'ladder' },
  ships: { right: false, given: { b: 3, c: 8, A: 60 }, story: 'ships' },
  river: { right: false, given: { c: 50, A: 70, B: 60 }, story: 'river', height: 'C' },
};

/** М-09 «Треугольник и тригонометрия»: solving a triangle on the exact engine of М-16 (ADR-0017). */
export default function TriangleLab(props: KitViewProps<TriState>) {
  const t = useTranslations('labs.kit.triangle');
  return (
    <KitFrame
      lab={triangleLab}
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
  state: TriState;
  setState: (s: TriState) => void;
  values: Record<string, number>;
  hidden: string | null;
  t: T;
}) {
  const set = (p: Partial<TriState>) => setState({ ...state, ...p });
  const sol = solveTri(state);
  const isGiven = (k: string) => (state.given as Record<string, number>)[k] !== undefined;
  // In a task only the given elements are shown until the answer is accepted.
  const hid = (k: string) => hidden !== null && (k === hidden || !isGiven(k));
  const show = (k: string, digits = 3) =>
    hid(k) ? '?' : values[k] === undefined ? '—' : fmtNum(values[k]!, digits);
  const angle = (k: string) => (show(k) === '?' || show(k) === '—' ? show(k) : `${show(k)}°`);
  const setGiven = (k: Key, v: number | undefined) => {
    const given = { ...state.given };
    if (v === undefined) delete given[k];
    else given[k] = v;
    set({ given, variant: 0 });
  };
  const presetOf = Object.entries(PRESETS).find(
    ([, p]) =>
      p.right === state.right &&
      JSON.stringify(p.given) === JSON.stringify(state.given) &&
      (p.story ?? null) === state.story,
  )?.[0];

  return (
    <div className="flex flex-col gap-5" data-testid="triangle-lab">
      {hidden === null ? (
        <section className="flex flex-col gap-2" aria-label={t('presetsLabel')}>
          <h3 className="text-sm font-semibold">{t('presetsLabel')}</h3>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(PRESETS) as PresetKey[]).map((k) => (
              <ToolButton
                key={k}
                active={presetOf === k}
                testId={`tri-preset-${k}`}
                onClick={() =>
                  setState({
                    ...triangleLab.defaultState(),
                    circum: state.circum,
                    incircle: state.incircle,
                    ...PRESETS[k],
                  })
                }
              >
                {t(`preset.${k}`)}
              </ToolButton>
            ))}
          </div>
        </section>
      ) : null}

      {state.story ? (
        <p className="text-sm text-text-muted" data-testid="tri-story">
          {t(`story.${state.story}`)}
        </p>
      ) : null}

      {hidden === null ? (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('kindLabel')}>
          {([false, true] as const).map((r) => (
            <ToolButton
              key={String(r)}
              active={state.right === r}
              testId={`tri-kind-${r ? 'right' : 'any'}`}
              onClick={() => set({ right: r, variant: 0 })}
            >
              {t(r ? 'kind.right' : 'kind.any')}
            </ToolButton>
          ))}
        </div>
      ) : null}

      <Drawing state={state} tri={sol.tri} values={values} hid={hid} t={t} />

      {sol.variants.length === 2 && hidden === null ? (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('variantLabel')}>
          {[0, 1].map((i) => (
            <ToolButton
              key={i}
              active={state.variant === i}
              testId={`tri-variant-${i}`}
              onClick={() => set({ variant: i })}
            >
              {t('variant', { n: i + 1 })}
            </ToolButton>
          ))}
        </div>
      ) : null}

      <section className="flex flex-col gap-2" aria-labelledby="tri-given">
        <h2 id="tri-given" className="text-sm font-semibold">
          {t('givenTitle')}
        </h2>
        {hidden === null ? (
          <>
            <p className="text-xs text-text-muted">{t('givenHint')}</p>
            <div className="grid grid-cols-3 gap-2">
              {[...SIDES, ...ANGLES].map((k) =>
                state.right && k === 'C' ? (
                  <Readout key={k} label={t('field.C')} testId="tri-right-C">
                    {RIGHT}
                  </Readout>
                ) : (
                  <NumField
                    key={k}
                    label={t(`field.${k}`)}
                    unit={k === k.toUpperCase() ? '°' : undefined}
                    value={state.given[k]}
                    min={k === k.toUpperCase() ? 0.01 : 0.001}
                    max={k === k.toUpperCase() ? 179.99 : 1e6}
                    onChange={(v) => setGiven(k, v)}
                    testId={`tri-${k}`}
                  />
                ),
              )}
            </div>
          </>
        ) : (
          <div className="grid grid-cols-3 gap-2" data-testid="tri-given-list">
            {[...SIDES, ...ANGLES]
              .filter((k) => isGiven(k) || (state.right && k === 'C'))
              .map((k) => (
                <Readout key={k} label={t(`field.${k}`)} testId={`tri-given-${k}`}>
                  {k === 'C' && state.right
                    ? '90°'
                    : k === k.toUpperCase()
                      ? `${fmtNum(state.given[k]!, 3)}°`
                      : fmtNum(state.given[k]!, 3)}
                </Readout>
              ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="tri-solved">
        <h2 id="tri-solved" className="text-sm font-semibold">
          {t('solvedTitle')}
        </h2>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {SIDES.map((k) => (
            <Readout key={k} label={k} testId={`readout-${k}`}>
              {show(k)}
            </Readout>
          ))}
          {ANGLES.map((k) => (
            <Readout key={k} label={`∠${k}`} testId={`readout-${k}`}>
              {angle(k)}
            </Readout>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-72 text-sm" data-testid="tri-trig-table">
            <thead>
              <tr className="text-xs text-text-muted">
                <th className="py-1 text-left font-normal">{t('angleCol')}</th>
                <th className="py-1 text-right font-normal">{t('fn.sin')}</th>
                <th className="py-1 text-right font-normal">{t('fn.cos')}</th>
                <th className="py-1 text-right font-normal">{t('fn.tg')}</th>
              </tr>
            </thead>
            <tbody>
              {ANGLES.map((V) => (
                <tr key={V} className="border-t border-border">
                  <td className="py-1.5">∠{V}</td>
                  {(['sin', 'cos', 'tg'] as const).map((fn) => (
                    <td
                      key={fn}
                      className="py-1.5 text-right font-num tabular-nums"
                      data-testid={`readout-${fn}${V}`}
                    >
                      {fn === 'tg' && values[`tg${V}`] === undefined && !hid(`tg${V}`) && sol.tri
                        ? t('noTg')
                        : show(`${fn}${V}`, 4)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(['area', 'perimeter', 'R', 'r', 'hA', 'hB', 'hC'] as const).map((k) => (
            <Readout key={k} label={t(`value.${k}`)} testId={`readout-${k}`}>
              {show(k)}
            </Readout>
          ))}
        </div>
      </section>

      <section className="flex flex-wrap items-end gap-4" aria-label={t('showLabel')}>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={state.circum}
            onChange={(e) => set({ circum: e.target.checked })}
            data-testid="tri-circum"
          />
          {t('circum')}
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={state.incircle}
            onChange={(e) => set({ incircle: e.target.checked })}
            data-testid="tri-incircle"
          />
          {t('incircle')}
        </label>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('heightLabel')}>
          {(['none', 'A', 'B', 'C'] as const).map((h) => (
            <ToolButton
              key={h}
              active={state.height === h}
              testId={`tri-height-${h}`}
              onClick={() => set({ height: h })}
            >
              {h === 'none' ? t('heightNone') : t('heightFrom', { v: h })}
            </ToolButton>
          ))}
        </div>
      </section>
    </div>
  );
}

const PAD = 48;
type P = readonly [number, number];

function Drawing({
  state,
  tri,
  values,
  hid,
  t,
}: {
  state: TriState;
  tri: Tri | null;
  values: Record<string, number>;
  hid: (k: string) => boolean;
  t: T;
}) {
  // The drawing is laid out in screen pixels: texts keep their size on a phone and on a desktop.
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(560);
  const H = Math.round(Math.min(420, Math.max(260, W * 0.62)));
  if (!tri)
    return (
      <div
        className="flex h-40 items-center justify-center rounded-md border border-border bg-surface text-sm text-text-muted"
        data-testid="tri-none"
      >
        {t('noTriangle')}
      </div>
    );
  const P = placeTriangle(tri);
  const pts: Record<'A' | 'B' | 'C', P> = { A: P.A, B: P.B, C: P.C };
  const O = circumcentre(P.A, P.B, P.C);
  const per = tri.a + tri.b + tri.c;
  const I: P = [
    (tri.a * P.A[0] + tri.b * P.B[0] + tri.c * P.C[0]) / per,
    (tri.a * P.A[1] + tri.b * P.B[1] + tri.c * P.C[1]) / per,
  ];
  // Foot of the chosen height (it may fall on the extension of the side).
  let foot: { from: P; to: P; ext?: [P, P] } | null = null;
  if (state.height !== 'none') {
    const V = pts[state.height];
    const [U, Z] = (['A', 'B', 'C'] as const).filter((x) => x !== state.height).map((x) => pts[x]);
    const d: P = [Z![0] - U![0], Z![1] - U![1]];
    const s = ((V[0] - U![0]) * d[0] + (V[1] - U![1]) * d[1]) / (d[0] * d[0] + d[1] * d[1]);
    const F: P = [U![0] + d[0] * s, U![1] + d[1] * s];
    foot = { from: V, to: F, ...(s < 0 ? { ext: [U!, F] } : s > 1 ? { ext: [Z!, F] } : {}) };
  }
  const box: P[] = [P.A, P.B, P.C, ...(foot ? [foot.to] : [])];
  if (state.circum && O) {
    const R = values.R ?? 0;
    box.push([O[0] - R, O[1] - R], [O[0] + R, O[1] + R]);
  }
  const xs = box.map((p) => p[0]);
  const ys = box.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Side labels stand to the left and right of the triangle: room for them.
  const padX = Math.min(96, Math.max(PAD, W * 0.16));
  const k = Math.min(
    (W - 2 * padX) / Math.max(x1 - x0, 1e-9),
    (H - 2 * PAD) / Math.max(y1 - y0, 1e-9),
  );
  const ox = (W - (x1 - x0) * k) / 2;
  const oy = (H - (y1 - y0) * k) / 2;
  const X = (p: P) => ox + (p[0] - x0) * k;
  const Y = (p: P) => H - oy - (p[1] - y0) * k;
  const cen: P = [(P.A[0] + P.B[0] + P.C[0]) / 3, (P.A[1] + P.B[1] + P.C[1]) / 3];
  const out = (p: P, dist: number): [number, number] => {
    const dx = X(p) - X(cen);
    const dy = Y(p) - Y(cen);
    const l = Math.hypot(dx, dy) || 1;
    return [X(p) + (dx / l) * dist, Y(p) + (dy / l) * dist];
  };
  const isGiven = (key: string) => (state.given as Record<string, number>)[key] !== undefined;
  const sideText = (s: 'a' | 'b' | 'c') => (hid(s) ? s : `${s} = ${fmtNum(values[s]!, 3)}`);
  const angleText = (V: 'A' | 'B' | 'C') => (hid(V) ? '' : `${fmtNum(values[V]!, 1)}°`);
  const ends = { a: ['B', 'C'], b: ['C', 'A'], c: ['A', 'B'] } as const;
  const right =
    Math.abs(tri.C - 90) < 1e-9
      ? 'C'
      : Math.abs(tri.A - 90) < 1e-9
        ? 'A'
        : Math.abs(tri.B - 90) < 1e-9
          ? 'B'
          : null;

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={t('drawingLabel')}
        data-testid="tri-drawing"
        data-variant={state.variant}
      >
        {state.circum && O && values.R !== undefined ? (
          <circle
            cx={X(O)}
            cy={Y(O)}
            r={values.R * k}
            className="fill-none stroke-info"
            strokeWidth={1.5}
            data-testid="tri-circum-circle"
          />
        ) : null}
        {state.incircle && values.r !== undefined ? (
          <circle
            cx={X(I)}
            cy={Y(I)}
            r={values.r * k}
            className="fill-none stroke-success"
            strokeWidth={1.5}
            data-testid="tri-in-circle"
          />
        ) : null}
        <polygon
          points={[P.A, P.B, P.C].map((p) => `${X(p)},${Y(p)}`).join(' ')}
          className="fill-accent/10 stroke-text"
          strokeWidth={1.5}
        />
        {SIDES.map((s) =>
          isGiven(s) ? (
            <line
              key={s}
              x1={X(pts[ends[s][0]])}
              y1={Y(pts[ends[s][0]])}
              x2={X(pts[ends[s][1]])}
              y2={Y(pts[ends[s][1]])}
              className="stroke-accent"
              strokeWidth={4}
            />
          ) : null,
        )}
        {foot ? (
          <g data-testid="tri-height">
            {foot.ext ? (
              <line
                x1={X(foot.ext[0])}
                y1={Y(foot.ext[0])}
                x2={X(foot.ext[1])}
                y2={Y(foot.ext[1])}
                className="stroke-text-muted"
                strokeDasharray="4 4"
              />
            ) : null}
            <line
              x1={X(foot.from)}
              y1={Y(foot.from)}
              x2={X(foot.to)}
              y2={Y(foot.to)}
              className="stroke-info"
              strokeWidth={2}
              strokeDasharray="6 4"
            />
            <circle cx={X(foot.to)} cy={Y(foot.to)} r={3} className="fill-info" />
          </g>
        ) : null}
        {ANGLES.map((V) => {
          const [U, Z] = ANGLES.filter((x) => x !== V).map((x) => pts[x]);
          const p = pts[V];
          const ang = (q: P) => Math.atan2(-(Y(q) - Y(p)), X(q) - X(p));
          const a1 = ang(U!);
          const a2 = ang(Z!);
          const r = 22;
          if (right === V) {
            const u = [Math.cos(a1), -Math.sin(a1)];
            const w = [Math.cos(a2), -Math.sin(a2)];
            const s = 12;
            return (
              <path
                key={V}
                d={`M ${X(p) + u[0]! * s} ${Y(p) + u[1]! * s} L ${X(p) + (u[0]! + w[0]!) * s} ${Y(p) + (u[1]! + w[1]!) * s} L ${X(p) + w[0]! * s} ${Y(p) + w[1]! * s}`}
                className="fill-none stroke-text"
              />
            );
          }
          let d = a2 - a1;
          while (d <= -Math.PI) d += 2 * Math.PI;
          while (d > Math.PI) d -= 2 * Math.PI;
          const end = a1 + d;
          const mid = a1 + d / 2;
          return (
            <g key={V}>
              <path
                d={`M ${X(p) + r * Math.cos(a1)} ${Y(p) - r * Math.sin(a1)} A ${r} ${r} 0 0 ${d > 0 ? 0 : 1} ${X(p) + r * Math.cos(end)} ${Y(p) - r * Math.sin(end)}`}
                className={`fill-none ${isGiven(V) ? 'stroke-accent' : 'stroke-text-muted'}`}
                strokeWidth={isGiven(V) ? 2.5 : 1.5}
              />
              <text
                x={X(p) + (r + 16) * Math.cos(mid)}
                y={Y(p) - (r + 16) * Math.sin(mid) + 4}
                textAnchor="middle"
                className={`text-xs ${isGiven(V) ? 'fill-accent font-semibold' : 'fill-text-muted'}`}
                data-testid={`tri-angle-${V}`}
              >
                {angleText(V)}
              </text>
            </g>
          );
        })}
        {SIDES.map((s) => {
          const [u, w] = ends[s].map((x) => pts[x]);
          const m: P = [(u![0] + w![0]) / 2, (u![1] + w![1]) / 2];
          // Outward normal of the side on the screen (away from the opposite vertex).
          const dx = X(w!) - X(u!);
          const dy = Y(w!) - Y(u!);
          const l = Math.hypot(dx, dy) || 1;
          let nx = -dy / l;
          let ny = dx / l;
          if ((X(cen) - X(m)) * nx + (Y(cen) - Y(m)) * ny > 0) {
            nx = -nx;
            ny = -ny;
          }
          const lx = X(m) + nx * 12;
          const ly = Y(m) + ny * 12;
          return (
            <text
              key={s}
              x={lx}
              y={ly + (ny > 0.3 ? 12 : ny < -0.3 ? -2 : 5)}
              textAnchor={nx > 0.3 ? 'start' : nx < -0.3 ? 'end' : 'middle'}
              className={`text-sm ${isGiven(s) ? 'fill-accent font-semibold' : 'fill-text'}`}
              data-testid={`tri-side-${s}`}
            >
              {sideText(s)}
            </text>
          );
        })}
        {ANGLES.map((V) => {
          const [lx, ly] = out(pts[V], 16);
          return (
            <text
              key={V}
              x={lx}
              y={ly + 5}
              textAnchor="middle"
              className="fill-text text-base font-semibold"
            >
              {V}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
