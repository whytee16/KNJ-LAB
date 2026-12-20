'use client';

import {
  PROB_EXPERIMENTS,
  PROB_TRIALS,
  URN_COLOURS,
  probability,
  probConvergence,
  probCounts,
  probExpectation,
  probFocus,
  probOutcomes,
  probRun,
  type ProbExperiment,
  type ProbOutcome,
  type ProbRun,
  type ProbState,
  type UrnColour,
} from '@knj/algebra';
import { cn } from '@knj/ui';
import {
  GameChart,
  LabCards,
  LabChartCard,
  LabInsight,
  LabObservations,
  fmtNum,
  useMeasuredWidth,
} from '@knj/ui/game';
import { useViewMode, ViewToggle } from '@knj/ui/game3d';
import { Minus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SceneLoading } from '../lab-frame-3d';
import { KitFrame, type KitScene, type KitViewProps } from './kit-frame';
import { BALL_COLOUR, BALL_R, DRUM_R, PIPS, drumBalls } from './probability-geometry';

const ProbScene3D = dynamic(() => import('./probability-scene3d'), {
  ssr: false,
  loading: SceneLoading,
});

type T = ReturnType<typeof useTranslations<'labs.kit.probability'>>;

/** The outcome followed by default when the experiment is chosen: heads, a six, the sum 7, red. */
const DEFAULT_FOCUS: Record<ProbExperiment, number> = { coin: 0, die: 5, twoDice: 5, urn: 0 };

const isColour = (key: string): key is UrnColour =>
  (URN_COLOURS as readonly string[]).includes(key);

/** Name of an outcome: «орёл», «выпало 6», «сумма 7», «красный шар». */
function outcomeName(s: ProbState, o: ProbOutcome, t: T) {
  if (s.experiment === 'coin' || isColour(o.key)) return t(`outcome.${o.key}` as 'outcome.heads');
  return s.experiment === 'die'
    ? t('outcome.face', { v: o.value })
    : t('outcome.sum', { v: o.value });
}

/** Short name for chart axes and the strip of recent outcomes. */
function outcomeShort(s: ProbState, o: ProbOutcome, t: T) {
  if (s.experiment === 'coin' || isColour(o.key)) return t(`short.${o.key}` as 'short.heads');
  return String(o.value);
}

/** Duration of a run animation: slow enough to see the first throws, then faster and faster. */
const runMs = (n: number) => (n <= 10 ? n * 450 : n <= 100 ? 5000 : 6000);

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

/** Lab «Симулятор вероятностей» (owner's reference images of 17.12.2026). */
export default function ProbabilityLab(props: KitViewProps<ProbState>) {
  const t = useTranslations('labs.kit.probability');
  const lt = useTranslations('labs');
  const view = useViewMode();
  return (
    <KitFrame
      lab={probability}
      {...props}
      render={(scene) => ({
        ...Lab({ scene, t, view }),
        panelTitle: t('panelTitle'),
        toolbar: (
          <ViewToggle
            view={view.view}
            canUse3d={view.webgl}
            onChange={view.choose}
            label={lt('view.label')}
          />
        ),
      })}
    />
  );
}

type View = ReturnType<typeof useViewMode>;

function Lab({ scene, t, view }: { scene: KitScene<ProbState>; t: T; view: View }) {
  return {
    scene: <Stage scene={scene} t={t} view={view} />,
    panel: <Panel scene={scene} t={t} />,
    cards: <Cards scene={scene} t={t} />,
  };
}

/*
 * The run and how far it has been shown live in one small store per lab instance: the panel
 * (buttons), the scene and the cards all read it. A run depends on the experiment, the balls, the
 * number of trials and the series number; any change of those starts it again from zero.
 */
interface Progress {
  key: string;
  shown: number;
  playing: boolean;
}
const runKey = (s: ProbState) => [s.experiment, s.red, s.blue, s.green, s.trials, s.seed].join('|');

type Listener = () => void;
class RunStore {
  progress: Progress = { key: '', shown: 0, playing: false };
  private listeners = new Set<Listener>();
  private cache: { key: string; run: ProbRun } | null = null;
  run(s: ProbState): ProbRun {
    const key = runKey(s);
    if (this.cache?.key !== key) this.cache = { key, run: probRun(s) };
    return this.cache.run;
  }
  get(s: ProbState): Progress {
    const key = runKey(s);
    return this.progress.key === key ? this.progress : { key, shown: 0, playing: false };
  }
  set(p: Progress) {
    this.progress = p;
    this.listeners.forEach((l) => l());
  }
  subscribe(l: Listener) {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  }
}
const stores = new WeakMap<object, RunStore>();

/** The store of this lab instance (keyed by its setState, which lives as long as the lab). */
function useRun(scene: KitScene<ProbState>) {
  let store = stores.get(scene.setState);
  if (!store) {
    store = new RunStore();
    stores.set(scene.setState, store);
  }
  const [, force] = useState(0);
  useEffect(() => store.subscribe(() => force((n) => n + 1)), [store]);
  const s = scene.state;
  const run = store.run(s);
  const progress = store.get(s);
  return { store, run, progress, key: runKey(s) };
}

/** Plays the run: the shown count grows over a few seconds (or jumps to the end with reduced motion). */
function useRunner(scene: KitScene<ProbState>, drive = false) {
  const { store, run, progress, key } = useRun(scene);
  const s = scene.state;
  const raf = useRef(0);
  const blocked = run.results.length === 0;

  // Only the scene drives the animation; the panel and the cards just read the store.
  useEffect(() => {
    if (!drive || !progress.playing) return;
    const from = progress.shown;
    const total = run.results.length;
    if (reducedMotion()) {
      store.set({ key, shown: total, playing: false });
      return;
    }
    const T = runMs(total) * ((total - from) / total);
    const t0 = performance.now();
    const tick = (now: number) => {
      // The frame time can be a little earlier than t0: clamp, a negative base has no power 2.4.
      const u = Math.min(1, Math.max(0, (now - t0) / Math.max(1, T)));
      // Few trials: one by one at an even pace; many: slow start, then faster and faster.
      const g = total <= 10 ? u : u ** 2.4;
      const shown = Math.min(total, from + Math.ceil((total - from) * g));
      const done = shown >= total;
      store.set({ key, shown, playing: !done });
      if (!done) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
    // The loop restarts only when playing is switched or the run changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drive, progress.playing, key]);

  const finished = progress.shown >= run.results.length && !blocked;
  return {
    run,
    shown: progress.shown,
    playing: progress.playing,
    blocked,
    finished,
    play: () => {
      if (blocked) return;
      if (finished) {
        // A finished series: the next one with new random numbers.
        scene.setState({ ...s, seed: s.seed + 1 });
        const next = { ...s, seed: s.seed + 1 };
        store.set({ key: runKey(next), shown: 0, playing: true });
      } else store.set({ key, shown: progress.shown, playing: true });
    },
    pause: () => store.set({ key, shown: progress.shown, playing: false }),
    step: () => {
      if (blocked || finished) return;
      store.set({ key, shown: progress.shown + 1, playing: false });
    },
    fresh: () => {
      const next = { ...s, seed: s.seed + 1 };
      scene.setState(next);
      store.set({ key: runKey(next), shown: 0, playing: false });
    },
  };
}

function Panel({ scene, t }: { scene: KitScene<ProbState>; t: T }) {
  const s = scene.state;
  const set = (p: Partial<ProbState>) => scene.setState({ ...s, ...p });
  const r = useRunner(scene);
  const outcomes = probOutcomes(s);
  const focus = probFocus(s);
  const total = r.run.results.length;
  const task = scene.mode === 'task';
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs text-text-muted">{t('experimentLabel')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {PROB_EXPERIMENTS.map((e) => (
            <button
              key={e}
              type="button"
              aria-pressed={s.experiment === e}
              disabled={task}
              onClick={() => set({ experiment: e, focus: DEFAULT_FOCUS[e] })}
              className={cn(
                'min-h-11 rounded-[12px] border px-2 text-sm transition-colors duration-150 disabled:opacity-60',
                s.experiment === e
                  ? 'border-accent bg-accent/15 font-semibold text-accent'
                  : 'border-border bg-surface hover:bg-surface-muted',
              )}
              data-testid={`prob-exp-${e}`}
            >
              {t(`experiment.${e}`)}
            </button>
          ))}
        </div>
      </fieldset>

      {s.experiment === 'urn' ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs text-text-muted">{t('balls')}</legend>
          <div className="flex flex-col gap-1.5">
            {URN_COLOURS.map((c) => (
              <div key={c} className="flex items-center gap-2" data-testid={`prob-${c}`}>
                <span
                  aria-hidden="true"
                  className="size-3.5 shrink-0 rounded-full"
                  style={{ background: BALL_COLOUR[c] }}
                />
                <span className="flex-1 text-sm">{t(`count.${c}`)}</span>
                <button
                  type="button"
                  aria-label={t('less', { colour: t(`count.${c}`) })}
                  disabled={task || s[c] <= 0}
                  onClick={() => set({ [c]: s[c] - 1 })}
                  className="grid size-11 place-items-center rounded-full border border-border text-lg hover:bg-surface-muted disabled:opacity-40"
                  data-testid={`prob-${c}-minus`}
                >
                  <Minus aria-hidden="true" size={16} />
                </button>
                <span
                  className="font-num w-8 text-center text-lg font-semibold tabular-nums"
                  data-testid={`prob-${c}-value`}
                >
                  {s[c]}
                </span>
                <button
                  type="button"
                  aria-label={t('more', { colour: t(`count.${c}`) })}
                  disabled={task || s[c] >= 20}
                  onClick={() => set({ [c]: s[c] + 1 })}
                  className="grid size-11 place-items-center rounded-full border border-border text-lg hover:bg-surface-muted disabled:opacity-40"
                  data-testid={`prob-${c}-plus`}
                >
                  <Plus aria-hidden="true" size={16} />
                </button>
              </div>
            ))}
          </div>
        </fieldset>
      ) : null}

      <label className="flex flex-col gap-1 text-xs text-text-muted">
        <span>{t('event')}</span>
        <select
          className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm text-text"
          value={focus}
          disabled={task}
          onChange={(e) => set({ focus: Number(e.target.value) })}
          data-testid="prob-focus"
        >
          {outcomes.map((o, i) => (
            <option key={o.key} value={i}>
              {outcomeName(s, o, t)}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs text-text-muted">{t('trials')}</legend>
        <div className="grid grid-cols-4 gap-1 rounded-full border border-border p-1">
          {PROB_TRIALS.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={s.trials === n}
              onClick={() => set({ trials: n })}
              className={cn(
                'font-num min-h-10 rounded-full text-sm transition-colors duration-150',
                s.trials === n
                  ? 'bg-accent font-semibold text-accent-contrast'
                  : 'text-text-muted hover:bg-surface-muted hover:text-text',
              )}
              data-testid={`prob-trials-${n}`}
            >
              {fmtNum(n, 0)}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={r.playing ? r.pause : r.play}
          disabled={r.blocked}
          className="min-h-12 rounded-full bg-accent px-4 font-semibold text-accent-contrast transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
          data-testid="prob-run"
        >
          {r.playing
            ? t('pause')
            : r.finished
              ? t('again')
              : r.shown > 0
                ? t('continue')
                : t('run')}
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={r.step}
            disabled={r.blocked || r.finished || r.playing}
            className="min-h-11 rounded-full border border-border px-3 text-sm hover:bg-surface-muted disabled:opacity-50"
            data-testid="prob-step"
          >
            {t('step')}
          </button>
          <button
            type="button"
            onClick={r.fresh}
            disabled={r.blocked}
            className="min-h-11 rounded-full border border-border px-3 text-sm hover:bg-surface-muted disabled:opacity-50"
            data-testid="prob-new"
          >
            {t('newSeries')}
          </button>
        </div>
        <p className="text-xs text-text-muted" aria-live="polite" data-testid="prob-progress">
          {t('progress', { k: fmtNum(r.shown, 0), n: fmtNum(total, 0), series: s.seed })}
        </p>
      </div>
    </div>
  );
}

/** The last result of the run, for the scene. */
function lastOf(s: ProbState, run: ProbRun, shown: number) {
  const i = run.results[shown - 1];
  const o = i === undefined ? undefined : probOutcomes(s)[i];
  if (i === undefined || !o) return { coin: null, dice: null, ball: null, index: null };
  return {
    coin: s.experiment === 'coin' ? i : null,
    dice:
      s.experiment === 'die'
        ? [o.value]
        : s.experiment === 'twoDice'
          ? [...run.faces[shown - 1]!]
          : null,
    ball: isColour(o.key) ? o.key : null,
    index: i,
  };
}

function Stage({ scene, t, view }: { scene: KitScene<ProbState>; t: T; view: View }) {
  const s = scene.state;
  const r = useRunner(scene, true);
  const outcomes = probOutcomes(s);
  const last = lastOf(s, r.run, r.shown);
  const counts = useMemo(
    () => ({ red: s.red, blue: s.blue, green: s.green }),
    [s.red, s.blue, s.green],
  );
  const caption =
    last.index === null
      ? null
      : t('caption', { k: fmtNum(r.shown, 0), outcome: outcomeName(s, outcomes[last.index]!, t) });
  const focus = probFocus(s);
  const recent = r.run.results.slice(Math.max(0, r.shown - 14), r.shown);
  return (
    <div className="flex flex-col gap-3">
      {view.degraded ? (
        <p className="rounded-md border border-border bg-surface px-3 py-2 text-sm">
          {t('degraded')}
        </p>
      ) : null}
      {view.ready && view.view === '3d' && view.quality !== '2d' ? (
        <ProbScene3D
          quality={view.quality}
          onFps={view.reportFps}
          onContextLost={view.lost}
          experiment={s.experiment}
          counts={counts}
          coin={last.coin}
          dice={last.dice}
          ball={last.ball}
          tick={r.shown}
          playing={r.playing}
          caption={caption}
          label={t('scene3d')}
          resetLabel={t('resetCamera')}
        />
      ) : (
        <Flat s={s} last={last} label={t('scene2d')} caption={caption} />
      )}
      <div
        className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-[12px] border border-border/70 bg-surface/80 px-3 py-2"
        data-testid="prob-recent"
      >
        <span className="mr-1 text-xs text-text-muted">{t('recent')}</span>
        {recent.length === 0 ? (
          <span className="text-xs text-text-muted">{t('notRun')}</span>
        ) : (
          recent.map((i, k) => {
            const o = outcomes[i]!;
            const hit = i === focus;
            return (
              <span
                key={r.shown - recent.length + k}
                className={cn(
                  'font-num inline-flex min-w-7 items-center justify-center gap-1 rounded-full border px-2 py-0.5 text-xs',
                  hit
                    ? 'border-accent bg-accent/15 font-semibold text-accent'
                    : 'border-border text-text-muted',
                  k === recent.length - 1 && 'ring-2 ring-accent/40',
                )}
              >
                {isColour(o.key) ? (
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full"
                    style={{ background: BALL_COLOUR[o.key] }}
                  />
                ) : null}
                {outcomeShort(s, o, t)}
              </span>
            );
          })
        )}
      </div>
    </div>
  );
}

/** 2D view: the die faces, the coin or the drum seen from the front, the same pile of balls. */
function Flat({
  s,
  last,
  label,
  caption,
}: {
  s: ProbState;
  last: ReturnType<typeof lastOf>;
  label: string;
  caption: string | null;
}) {
  const W = 600;
  const H = 300;
  const balls = useMemo(
    () => (s.experiment === 'urn' ? drumBalls({ red: s.red, blue: s.blue, green: s.green }) : []),
    [s.experiment, s.red, s.blue, s.green],
  );
  const face = (v: number, cx: number, cy: number, size: number) => (
    <g key={`${cx}`} data-testid="prob-face" data-value={v}>
      <rect
        x={cx - size / 2}
        y={cy - size / 2}
        width={size}
        height={size}
        rx={size * 0.16}
        fill="#f4efe4"
        className="stroke-border"
        strokeWidth={2}
      />
      {PIPS[v]!.map(([a, b], i) => (
        <circle
          key={i}
          cx={cx + a * size * 0.25}
          cy={cy + b * size * 0.25}
          r={size * 0.075}
          fill="#1d1a16"
        />
      ))}
    </g>
  );
  const k = 105; // pixels per scene unit for the drum
  return (
    <figure className="flex flex-col gap-1">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={caption ? `${label}. ${caption}` : label}
        className="block h-auto max-h-[360px] w-full rounded-[20px] border border-border bg-surface"
        data-testid="prob-flat"
      >
        {s.experiment === 'coin' ? (
          <g data-testid="prob-coin" data-value={last.coin ?? ''}>
            <circle cx={W / 2} cy={H / 2} r={92} fill="#d2ab55" stroke="#8c6a22" strokeWidth={8} />
            {last.coin === 1 ? (
              <text
                x={W / 2}
                y={H / 2 + 34}
                textAnchor="middle"
                fontSize={104}
                fontFamily="Georgia, serif"
                fontWeight={700}
                fill="#8c6a22"
              >
                {String(1)}
              </text>
            ) : (
              <g fill="#8c6a22" stroke="#8c6a22" strokeWidth={8}>
                <circle cx={W / 2} cy={H / 2} r={26} />
                {Array.from({ length: 12 }, (_, i) => {
                  const a = (i * Math.PI) / 6;
                  return (
                    <line
                      key={i}
                      x1={W / 2 + Math.cos(a) * 38}
                      y1={H / 2 + Math.sin(a) * 38}
                      x2={W / 2 + Math.cos(a) * 64}
                      y2={H / 2 + Math.sin(a) * 64}
                    />
                  );
                })}
              </g>
            )}
          </g>
        ) : null}
        {s.experiment === 'die' ? face(last.dice?.[0] ?? 1, W / 2, H / 2, 150) : null}
        {s.experiment === 'twoDice'
          ? [
              face(last.dice?.[0] ?? 1, W / 2 - 95, H / 2, 140),
              face(last.dice?.[1] ?? 1, W / 2 + 95, H / 2, 140),
            ]
          : null}
        {s.experiment === 'urn' ? (
          <g>
            <circle
              cx={W / 2 - 60}
              cy={H / 2 - 6}
              r={DRUM_R * k}
              className="fill-bg stroke-text-muted"
              strokeWidth={3}
            />
            {balls
              .slice()
              .sort((a, b) => a.z - b.z)
              .map((b, i) => (
                <circle
                  key={i}
                  cx={W / 2 - 60 + b.x * k}
                  cy={H / 2 - 6 - b.y * k}
                  r={BALL_R * k}
                  fill={BALL_COLOUR[b.colour]}
                  stroke="#00000033"
                />
              ))}
            <path
              d={`M${W / 2 + 70} ${H / 2 + 72} h120 a10 10 0 0 1 -10 14 h-100 a10 10 0 0 1 -10 -14 z`}
              className="fill-surface-muted stroke-text-muted"
              strokeWidth={2}
            />
            {last.ball ? (
              <circle
                cx={W / 2 + 130}
                cy={H / 2 + 72 - BALL_R * k * 1.15}
                r={BALL_R * k * 1.15}
                fill={BALL_COLOUR[last.ball]}
                stroke="#00000033"
                data-testid="prob-ball"
                data-value={last.ball}
              />
            ) : null}
          </g>
        ) : null}
        {caption ? (
          <text
            x={W / 2}
            y={28}
            textAnchor="middle"
            className="fill-text text-[15px] font-semibold"
          >
            {caption}
          </text>
        ) : null}
      </svg>
    </figure>
  );
}

function Cards({ scene, t }: { scene: KitScene<ProbState>; t: T }) {
  const s = scene.state;
  const r = useRunner(scene);
  const lt = useTranslations('labs');
  const outcomes = probOutcomes(s);
  const focusI = probFocus(s);
  const a = outcomes[focusI]!;
  const N = r.shown;
  const counts = probCounts(s, r.run, N);
  const M = counts[focusI] ?? 0;
  const W = N ? M / N : NaN;
  const hideP = scene.conceal('p');
  const hideExp = scene.conceal('expected');
  const hideMean = scene.conceal('mean');
  const numeric = s.experiment === 'die' || s.experiment === 'twoDice';
  const meanX = probExpectation(s);
  let sum = 0;
  for (let k = 0; k < N; k++) {
    const o = outcomes[r.run.results[k]!]!;
    sum += o.value;
  }
  const xbar = N && numeric ? sum / N : NaN;
  const f3 = (x: number) => (Number.isFinite(x) ? fmtNum(x, 3) : '—');
  const aName = outcomeName(s, a, t);

  const items = [
    { id: 'n', label: t('obs.n'), symbol: 'N', value: fmtNum(N, 0) },
    { id: 'hits', label: t('obs.hits'), symbol: 'M', value: fmtNum(M, 0), unit: t('times') },
    { id: 'freq', label: t('obs.freq'), symbol: 'W(A) = M/N', value: f3(W) },
    { id: 'p', label: t('obs.p'), symbol: 'P(A)', value: hideP || r.blocked ? '?' : f3(a.p) },
    numeric
      ? {
          id: 'mean',
          label: t('obs.mean'),
          symbol: 'x̄',
          value: f3(xbar),
          unit: `M(X) = ${hideMean ? '?' : fmtNum(meanX, 2)}`,
        }
      : {
          id: 'gap',
          label: t('obs.gap'),
          symbol: '|W − P|',
          value: hideP || !N ? '—' : f3(Math.abs(W - a.p)),
        },
    {
      id: 'expected',
      label: t('obs.expected'),
      symbol: 'N·P(A)',
      value: hideExp || hideP ? '?' : N ? fmtNum(N * a.p, 1) : '—',
    },
  ];

  const status = r.blocked
    ? t('statusBlocked')
    : !N
      ? t('statusIdle', { a: aName })
      : t('status', {
          n: fmtNum(N, 0),
          a: aName,
          m: fmtNum(M, 0),
          w: f3(W),
          p: hideP ? '?' : f3(a.p),
        });
  const law = N === 0 || r.blocked ? null : N < 100 ? t('lawFew') : t('lawMany');

  const series = probConvergence(s, r.run, N);
  const yTop = Math.min(1, Math.max(hideP ? 0 : a.p, ...series.map((q) => q.y), 0.05) * 1.15);

  return (
    <LabCards>
      <LabObservations title={lt('stage.observations')} items={items} />
      <LabChartCard
        label={lt('stage.charts')}
        tabs={[
          {
            id: 'dist',
            label: t('chart.dist'),
            content: (
              <Distribution
                s={s}
                outcomes={outcomes}
                counts={counts}
                n={N}
                focus={focusI}
                hideP={hideP}
                t={t}
              />
            ),
          },
          {
            id: 'freq',
            label: t('chart.freq'),
            content: (
              <GameChart
                title={t('chart.freq')}
                xLabel={t('chart.xTrials')}
                yLabel="W(A)"
                series={series.length ? series : [{ x: 0, y: 0 }]}
                xMax={Math.max(10, s.trials)}
                yMax={yTop}
                label={t('chart.legendFreq')}
                more={
                  hideP
                    ? undefined
                    : [
                        {
                          points: [
                            { x: 0, y: a.p },
                            { x: Math.max(10, s.trials), y: a.p },
                          ],
                          tone: 'success',
                          label: t('chart.legendP'),
                        },
                      ]
                }
                description={t('chart.freqText', { a: aName })}
              />
            ),
          },
          {
            id: 'table',
            label: t('chart.table'),
            content: (
              <StatTable
                s={s}
                outcomes={outcomes}
                counts={counts}
                n={N}
                focus={focusI}
                hideP={hideP}
                t={t}
              />
            ),
          },
        ]}
      />
      <LabInsight
        title={lt('stage.insight')}
        formula={{ label: t('formulaLabel'), content: 'P(A) = m / n' }}
      >
        <p role="status" className="text-sm font-medium text-text" data-testid="prob-status">
          {status}
        </p>
        {law ? <p>{law}</p> : null}
        <p>{t('formulaText')}</p>
      </LabInsight>
    </LabCards>
  );
}

/** Bars: the frequency of each outcome after N trials, and its probability as a line across. */
function Distribution({
  s,
  outcomes,
  counts,
  n,
  focus,
  hideP,
  t,
}: {
  s: ProbState;
  outcomes: ProbOutcome[];
  counts: number[];
  n: number;
  focus: number;
  hideP: boolean;
  t: T;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(520);
  const H = 220;
  const L = 40;
  const B = 28;
  const freqs = counts.map((c) => (n ? c / n : 0));
  const top = Math.max(0.05, ...freqs, ...(hideP ? [] : outcomes.map((o) => o.p))) * 1.15;
  const step = top > 0.6 ? 0.2 : top > 0.3 ? 0.1 : top > 0.12 ? 0.05 : 0.02;
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) =>
    Number((i * step).toFixed(2)),
  );
  const slot = (W - L - 8) / outcomes.length;
  const y = (v: number) => H - B - (v / top) * (H - B - 10);
  return (
    <figure className="flex flex-col gap-2" ref={ref}>
      <figcaption data-chart-title="" className="text-sm font-semibold">
        {t('chart.dist')}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t('chart.distText')}
        className="block w-full"
        data-testid="prob-bars"
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - 4} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth={1} />
            <text
              x={L - 6}
              y={y(v) + 4}
              textAnchor="end"
              className="font-num fill-text-muted text-[11px]"
            >
              {fmtNum(v, 2)}
            </text>
          </g>
        ))}
        {outcomes.map((o, i) => {
          const x = L + i * slot;
          const bw = Math.max(4, slot * 0.56);
          const colour = isColour(o.key) ? BALL_COLOUR[o.key] : undefined;
          return (
            <g key={o.key} data-testid={`prob-bar-${i}`} data-freq={freqs[i]!.toFixed(4)}>
              <rect
                x={x + (slot - bw) / 2}
                y={y(freqs[i]!)}
                width={bw}
                height={Math.max(0, H - B - y(freqs[i]!))}
                rx={3}
                className={colour ? undefined : i === focus ? 'fill-accent' : 'fill-info/70'}
                fill={colour}
                opacity={colour && i !== focus ? 0.75 : 1}
              />
              {hideP ? null : (
                <line
                  x1={x + slot * 0.1}
                  x2={x + slot * 0.9}
                  y1={y(o.p)}
                  y2={y(o.p)}
                  className="stroke-success"
                  strokeWidth={2.5}
                  strokeDasharray="5 3"
                />
              )}
              <text
                x={x + slot / 2}
                y={H - 9}
                textAnchor="middle"
                className={cn(
                  'font-num text-[11px]',
                  i === focus ? 'fill-accent font-semibold' : 'fill-text-muted',
                )}
              >
                {outcomeShort(s, o, t)}
              </text>
            </g>
          );
        })}
        <line x1={L} x2={W - 4} y1={H - B} y2={H - B} className="stroke-text-muted" />
      </svg>
      <div className="flex flex-wrap gap-4 text-xs text-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-3 w-3 rounded-sm bg-info/70" />
          {t('chart.legendFreq')}
        </span>
        {hideP ? null : (
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-0.5 w-4 border-t-2 border-dashed border-success"
            />
            {t('chart.legendP')}
          </span>
        )}
      </div>
    </figure>
  );
}

function StatTable({
  s,
  outcomes,
  counts,
  n,
  focus,
  hideP,
  t,
}: {
  s: ProbState;
  outcomes: ProbOutcome[];
  counts: number[];
  n: number;
  focus: number;
  hideP: boolean;
  t: T;
}) {
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-sm" data-testid="prob-table">
        <caption data-chart-title="" className="mb-2 text-left text-sm font-semibold">
          {t('chart.table')}
        </caption>
        <thead>
          <tr className="text-left text-xs text-text-muted">
            <th className="py-1 pr-2 font-normal">{t('table.outcome')}</th>
            <th className="py-1 pr-2 font-normal">{'m/n'}</th>
            <th className="py-1 pr-2 font-normal">P</th>
            <th className="py-1 pr-2 font-normal">{t('table.count')}</th>
            <th className="py-1 font-normal">W</th>
          </tr>
        </thead>
        <tbody className="font-num">
          {outcomes.map((o, i) => (
            <tr
              key={o.key}
              className={cn(
                'border-t border-border/60',
                i === focus && 'font-semibold text-accent',
              )}
            >
              <td className="py-1 pr-2 font-sans">{outcomeShort(s, o, t)}</td>
              <td className="py-1 pr-2">{hideP ? '?' : `${o.m}/${o.n}`}</td>
              <td className="py-1 pr-2">{hideP ? '?' : fmtNum(o.p, 3)}</td>
              <td className="py-1 pr-2">{fmtNum(counts[i] ?? 0, 0)}</td>
              <td className="py-1">{n ? fmtNum((counts[i] ?? 0) / n, 3) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
