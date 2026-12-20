'use client';

import {
  MOTION_AXES,
  MOTION_FIGURES,
  MOTION_KINDS,
  MOTION_MIRRORS,
  motionFixed,
  motionFormulaTex,
  motionImage,
  motionShape,
  spaceMotions,
  type MotionShape,
  type MotionState,
} from '@knj/geometry';
import { cn } from '@knj/ui';
import { LabCards, LabChartCard, LabInsight, LabObservations, fmtNum } from '@knj/ui/game';
import { useViewMode, ViewToggle } from '@knj/ui/game3d';
import katex from 'katex';
import { Minus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SceneLoading } from '../lab-frame-3d';
import { KitFrame, type KitScene, type KitViewProps } from './kit-frame';
import { coordText, motionScale, pointText, vertexLabel } from './space-motions-geometry';

const MotionScene3D = dynamic(() => import('./space-motions-scene3d'), {
  ssr: false,
  loading: SceneLoading,
});

type T = ReturnType<typeof useTranslations<'labs.kit.spaceMotions'>>;
type View = ReturnType<typeof useViewMode>;
type Plane = 'xy' | 'xz' | 'yz';
type Pt = readonly [number, number, number];

/** The play-through of the transformation: 0 is the figure, 1 is its image. */
interface Anim {
  t: number;
  setT: (t: number) => void;
  playing: boolean;
  play: () => void;
}

function Tex({ tex }: { tex: string }) {
  return (
    <span
      // KaTeX output of a formula the model built (not user HTML).
      dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { throwOnError: false }) }}
    />
  );
}

/** Lab «Движения в пространстве» (owner's reference «Geometry Explorer», 17.12.2026). */
export default function SpaceMotionsLab(props: KitViewProps<MotionState>) {
  const t = useTranslations('labs.kit.spaceMotions');
  const lt = useTranslations('labs');
  const view = useViewMode();
  const [progress, setProgress] = useState(1);
  const [playing, setPlaying] = useState(false);
  const raf = useRef(0);
  useEffect(() => {
    if (!playing) return;
    const t0 = performance.now();
    const tick = (now: number) => {
      const u = Math.min(1, Math.max(0, (now - t0) / 1800));
      // Ease in and out.
      setProgress(u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
      if (u < 1) raf.current = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing]);
  const anim: Anim = {
    t: progress,
    setT: (v) => {
      setPlaying(false);
      setProgress(v);
    },
    playing,
    play: () => {
      // With reduced motion the image is shown at once.
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        setProgress(1);
        return;
      }
      setProgress(0);
      setPlaying(true);
    },
  };
  return (
    <KitFrame
      lab={spaceMotions}
      {...props}
      render={(scene) => ({
        scene: <Stage scene={scene} t={t} view={view} anim={anim} />,
        panel: <Panel scene={scene} t={t} anim={anim} />,
        panelTitle: t('panelTitle'),
        cards: <Cards scene={scene} t={t} />,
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

/** Which coordinates of the image a task hides (the asked one, or all three for a coordinate ask). */
function useHidden(scene: KitScene<MotionState>) {
  const h = scene.hidden;
  const coords = h === 'x' || h === 'y' || h === 'z';
  return {
    coords,
    dist: scene.conceal('dist'),
    edge: scene.conceal('edge'),
    vRatio: scene.conceal('vRatio'),
  };
}

function Seg<V extends string>({
  label,
  value,
  options,
  onChange,
  name,
  testId,
  cols,
  disabled,
}: {
  label: string;
  value: V;
  options: readonly V[];
  onChange: (v: V) => void;
  name: (v: V) => string;
  testId: string;
  cols: number;
  disabled?: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-xs text-text-muted">{label}</legend>
      <div
        className={cn(
          'grid gap-1.5',
          cols === 3 ? 'grid-cols-3' : cols === 4 ? 'grid-cols-4' : 'grid-cols-2',
        )}
      >
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={value === o}
            disabled={disabled}
            onClick={() => onChange(o)}
            className={cn(
              'min-h-11 rounded-[12px] border px-1.5 text-sm transition-colors duration-150 disabled:opacity-60',
              value === o
                ? 'border-accent bg-accent/15 font-semibold text-accent'
                : 'border-border bg-surface hover:bg-surface-muted',
            )}
            data-testid={`${testId}-${o}`}
          >
            {name(o)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** − value + for a whole coordinate. */
function Stepper({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  testId,
  disabled,
  t,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  testId: string;
  disabled?: boolean;
  t: T;
}) {
  const btn =
    'grid size-11 place-items-center rounded-full border border-border hover:bg-surface-muted disabled:opacity-40';
  return (
    <div className="flex items-center gap-2" data-testid={testId}>
      <span className="flex-1 text-sm italic">{label}</span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={btn}
          aria-label={t('less', { name: label })}
          disabled={disabled || value <= min}
          onClick={() => onChange(Math.max(min, Number((value - step).toFixed(2))))}
          data-testid={`${testId}-minus`}
        >
          <Minus aria-hidden="true" size={14} />
        </button>
        <span
          className="font-num w-8 text-center font-semibold tabular-nums"
          data-testid={`${testId}-value`}
        >
          {coordText(value)}
        </span>
        <button
          type="button"
          className={btn}
          aria-label={t('more', { name: label })}
          disabled={disabled || value >= max}
          onClick={() => onChange(Math.min(max, Number((value + step).toFixed(2))))}
          data-testid={`${testId}-plus`}
        >
          <Plus aria-hidden="true" size={14} />
        </button>
      </div>
    </div>
  );
}

function Slider({
  label,
  value,
  text,
  min,
  max,
  step,
  onChange,
  testId,
  disabled,
}: {
  label: string;
  value: number;
  text: string;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  testId: string;
  disabled?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs text-text-muted">
      <span className="flex justify-between">
        <span>{label}</span>
        <span className="font-num text-sm font-semibold text-text">{text}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="min-h-11 accent-accent"
        data-testid={testId}
      />
    </label>
  );
}

function Panel({ scene, t, anim }: { scene: KitScene<MotionState>; t: T; anim: Anim }) {
  const s = scene.state;
  const task = scene.mode === 'task';
  const set = (p: Partial<MotionState>) => scene.setState({ ...s, ...p });
  const shape = motionShape(s);
  const point = Math.min(s.point, shape.names.length - 1);
  return (
    <div className="flex flex-col gap-4">
      <Seg
        label={t('figureLabel')}
        value={s.figure}
        options={MOTION_FIGURES}
        onChange={(figure) => set({ figure })}
        name={(f) => t(`figure.${f}`)}
        testId="motion-figure"
        cols={3}
        disabled={task}
      />
      <Seg
        label={t('kindLabel')}
        value={s.kind}
        options={MOTION_KINDS}
        onChange={(kind) => set({ kind })}
        name={(k) => t(`kind.${k}`)}
        testId="motion-kind"
        cols={2}
        disabled={task}
      />

      {s.kind === 'translate' ? (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs text-text-muted">{t('vector')}</legend>
          <div className="flex flex-col gap-1.5">
            {(['px', 'py', 'pz'] as const).map((key, i) => (
              <Stepper
                key={key}
                label={['a', 'b', 'c'][i]!}
                value={s[key]}
                min={-6}
                max={6}
                onChange={(v) => set({ [key]: v })}
                testId={`motion-${key}`}
                disabled={task}
                t={t}
              />
            ))}
          </div>
        </fieldset>
      ) : null}
      {s.kind === 'rotate' ? (
        <>
          <Seg
            label={t('axisLabel')}
            value={s.axis}
            options={MOTION_AXES}
            onChange={(axis) => set({ axis })}
            name={(a) => `O${a}`}
            testId="motion-axis"
            cols={3}
            disabled={task}
          />
          <Slider
            label={t('angle')}
            value={s.angle}
            text={`${coordText(s.angle)}°`}
            min={-360}
            max={360}
            step={15}
            onChange={(angle) => set({ angle })}
            testId="motion-angle"
            disabled={task}
          />
        </>
      ) : null}
      {s.kind === 'reflect' ? (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs text-text-muted">{t('mirrorLabel')}</legend>
          <div className="grid grid-cols-3 gap-1.5">
            {MOTION_MIRRORS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={s.mirror === m}
                aria-label={t(`mirror.${m}`)}
                disabled={task}
                onClick={() => set({ mirror: m })}
                className={cn(
                  'min-h-11 rounded-[12px] border px-1 text-sm italic transition-colors duration-150 disabled:opacity-60',
                  m === 'O' && 'col-span-3 not-italic',
                  s.mirror === m
                    ? 'border-accent bg-accent/15 font-semibold text-accent'
                    : 'border-border bg-surface hover:bg-surface-muted',
                )}
                data-testid={`motion-mirror-${m}`}
              >
                {m === 'O' ? t('mirror.O') : `O${m}`}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      {s.kind === 'scale' ? (
        <Slider
          label={t('k')}
          value={s.k}
          text={coordText(s.k)}
          min={-3}
          max={3}
          step={0.5}
          onChange={(k) => set({ k })}
          testId="motion-k"
          disabled={task}
        />
      ) : null}

      <label className="flex flex-col gap-1 text-xs text-text-muted">
        <span>{t('point')}</span>
        <select
          className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm text-text"
          value={point}
          disabled={task}
          onChange={(e) => set({ point: Number(e.target.value) })}
          data-testid="motion-point"
        >
          {shape.names.map((n, i) => (
            <option key={n} value={i}>
              {vertexLabel(n)}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={anim.play}
          disabled={anim.playing}
          className="min-h-12 rounded-full bg-accent px-4 font-semibold text-accent-contrast transition-opacity duration-150 hover:opacity-90 disabled:opacity-60"
          data-testid="motion-play"
        >
          {t('play')}
        </button>
        <Slider
          label={t('progress')}
          value={Math.round(anim.t * 100)}
          text={`${Math.round(anim.t * 100)} %`}
          min={0}
          max={100}
          step={1}
          onChange={(v) => anim.setT(v / 100)}
          testId="motion-t"
        />
      </div>

      <details className="rounded-[12px] border border-border/70 px-3 py-2">
        <summary className="min-h-9 cursor-pointer text-sm font-medium">{t('placeTitle')}</summary>
        <div className="mt-2 flex flex-col gap-3">
          <Slider
            label={t('edge')}
            value={s.a}
            text={coordText(s.a)}
            min={0.5}
            max={4}
            step={0.5}
            onChange={(a) => set({ a })}
            testId="motion-a"
            disabled={task}
          />
          <span className="text-xs text-text-muted">{t('vertexA')}</span>
          <div className="flex flex-col gap-1.5">
            {(['ax', 'ay', 'az'] as const).map((key, i) => (
              <Stepper
                key={key}
                label={['x', 'y', 'z'][i]!}
                value={s[key]}
                min={-6}
                max={6}
                onChange={(v) => set({ [key]: v })}
                testId={`motion-${key}`}
                disabled={task}
                t={t}
              />
            ))}
          </div>
        </div>
      </details>
    </div>
  );
}

function Stage({
  scene,
  t,
  view,
  anim,
}: {
  scene: KitScene<MotionState>;
  t: T;
  view: View;
  anim: Anim;
}) {
  const s = scene.state;
  const hid = useHidden(scene);
  const shape = useMemo(() => motionShape(s), [s]);
  const blocked = s.kind === 'scale' && s.k === 0;
  const image = useMemo(() => (blocked ? shape.vertices : motionImage(s)), [s, shape, blocked]);
  const moving = useMemo(
    () => (blocked ? shape.vertices : motionImage(s, anim.t)),
    [s, shape, blocked, anim.t],
  );
  const point = Math.min(s.point, shape.names.length - 1);
  const name = vertexLabel(shape.names[point]!);
  const pointLabel = `${name}${pointText(shape.vertices[point]!)}`;
  const imageLabel = `${name}′${hid.coords ? '(?; ?; ?)' : pointText(moving[point]!)}`;
  const [plane, setPlane] = useState<Plane>('xy');
  return (
    <div className="flex flex-col gap-3">
      {view.degraded ? (
        <p className="rounded-md border border-border bg-surface px-3 py-2 text-sm">
          {t('degraded')}
        </p>
      ) : null}
      {view.ready && view.view === '3d' && view.quality !== '2d' ? (
        <MotionScene3D
          quality={view.quality}
          onFps={view.reportFps}
          onContextLost={view.lost}
          state={s}
          shape={shape}
          moving={moving}
          image={image}
          point={point}
          pointLabel={pointLabel}
          imageLabel={imageLabel}
          axisLabels={{ x: 'x', y: 'y', z: 'z', o: 'O' }}
          label={t('scene3d')}
          resetLabel={t('resetCamera')}
        />
      ) : (
        <div className="flex flex-col gap-2">
          <PlanePicker plane={plane} setPlane={setPlane} t={t} />
          <Projection
            shape={shape}
            moving={moving}
            image={image}
            point={point}
            plane={plane}
            hideCoords={hid.coords}
            label={t('scene2d', { plane: `O${plane}` })}
            testId="motion-flat"
          />
        </div>
      )}
    </div>
  );
}

function PlanePicker({ plane, setPlane, t }: { plane: Plane; setPlane: (p: Plane) => void; t: T }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
      <span>{t('projOn')}</span>
      {(['xy', 'xz', 'yz'] as const).map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={plane === p}
          onClick={() => setPlane(p)}
          className={cn(
            'min-h-9 rounded-full border px-3 text-sm italic',
            plane === p ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-border',
          )}
          data-testid={`motion-plane-${p}`}
        >
          {`O${p}`}
        </button>
      ))}
    </div>
  );
}

/** Orthogonal projection on a coordinate plane: grid, axes, the figure (dashed) and its image. */
function Projection({
  shape,
  moving,
  image,
  point,
  plane,
  hideCoords,
  label,
  testId,
}: {
  shape: MotionShape;
  moving: readonly Pt[];
  image: readonly Pt[];
  point: number;
  plane: Plane;
  hideCoords: boolean;
  label: string;
  testId: string;
}) {
  const W = 560;
  const H = 420;
  const { half } = motionScale(shape.vertices, image);
  // The same scale on both axes: the drawing fits the shorter side.
  const u = Math.min(W, H) / 2 / (half + 0.5);
  const [iu, iv] = plane === 'xy' ? [0, 1] : plane === 'xz' ? [0, 2] : [1, 2];
  const X = (p: Pt) => W / 2 + p[iu]! * u;
  const Y = (p: Pt) => H / 2 - p[iv]! * u;
  const lines: number[] = [];
  // Grid lines over the whole drawing; tick numbers only up to the axes' half-length.
  const reach = Math.ceil(Math.max(W, H) / 2 / u);
  for (let v = -reach; v <= reach; v++) lines.push(v);
  const names = ['x', 'y', 'z'];
  const poly = (pts: readonly Pt[]) =>
    shape.edges
      .map(([i, j]) => `M${X(pts[i]!)} ${Y(pts[i]!)}L${X(pts[j]!)} ${Y(pts[j]!)}`)
      .join('');
  const P = shape.vertices[point]!;
  const Q = moving[point]!;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      className="block h-auto w-full rounded-[20px] border border-border bg-surface"
      data-testid={testId}
    >
      {lines.map((v) => (
        <g key={v}>
          <line
            x1={W / 2 + v * u}
            x2={W / 2 + v * u}
            y1={0}
            y2={H}
            className="stroke-border"
            strokeWidth={v === 0 ? 0 : 1}
          />
          <line
            x1={0}
            x2={W}
            y1={H / 2 - v * u}
            y2={H / 2 - v * u}
            className="stroke-border"
            strokeWidth={v === 0 ? 0 : 1}
          />
        </g>
      ))}
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="stroke-text-muted" strokeWidth={1.5} />
      <line x1={W / 2} x2={W / 2} y1={0} y2={H} className="stroke-text-muted" strokeWidth={1.5} />
      <text x={W - 10} y={H / 2 - 8} textAnchor="end" className="fill-text text-sm italic">
        {names[iu]}
      </text>
      <text x={W / 2 + 8} y={16} className="fill-text text-sm italic">
        {names[iv]}
      </text>
      {lines
        .filter((v) => v !== 0 && Math.abs(v) <= half && v % (half > 8 ? 2 : 1) === 0)
        .map((v) => (
          <text
            key={`t${v}`}
            x={W / 2 + v * u}
            y={H / 2 + 14}
            textAnchor="middle"
            className="font-num fill-text-muted text-[10px]"
          >
            {coordText(v)}
          </text>
        ))}
      <path
        d={poly(shape.vertices)}
        className="fill-none stroke-text-muted"
        strokeWidth={1.5}
        strokeDasharray="5 4"
      />
      <path
        d={poly(moving)}
        className="fill-none stroke-accent"
        strokeWidth={2.5}
        data-testid="motion-image-edges"
      />
      <line
        x1={X(P)}
        y1={Y(P)}
        x2={X(Q)}
        y2={Y(Q)}
        className="stroke-text-muted"
        strokeDasharray="3 3"
      />
      <circle cx={X(P)} cy={Y(P)} r={4} className="fill-text" />
      <circle cx={X(Q)} cy={Y(Q)} r={5} className="fill-accent" data-testid="motion-image-point" />
      <text
        x={X(Q) + (X(Q) > W * 0.6 ? -8 : 8)}
        y={Y(Q) - 8}
        textAnchor={X(Q) > W * 0.6 ? 'end' : 'start'}
        className="fill-accent text-sm font-semibold"
      >
        {`${vertexLabel(shape.names[point]!)}′${hideCoords ? '' : ` ${pointText(Q)}`}`}
      </text>
      <text x={X(P) + 8} y={Y(P) + 16} className="fill-text text-xs">
        {vertexLabel(shape.names[point]!)}
      </text>
    </svg>
  );
}

function Cards({ scene, t }: { scene: KitScene<MotionState>; t: T }) {
  const s = scene.state;
  const lt = useTranslations('labs');
  const hid = useHidden(scene);
  const v = scene.solution.values;
  const shape = motionShape(s);
  const point = Math.min(s.point, shape.names.length - 1);
  const blocked = s.kind === 'scale' && s.k === 0;
  const image = blocked ? shape.vertices : motionImage(s);
  const name = vertexLabel(shape.names[point]!);
  const P = shape.vertices[point]!;
  const q = (x: number | undefined, d = 2) => (x === undefined ? '—' : fmtNum(x, d));
  const kind = blocked ? null : s.kind;
  const det = blocked ? 0 : (v.orientation ?? 1);
  const fixed = motionFixed(s);
  const fixedText =
    fixed === 'plane'
      ? t('fixed.plane', { plane: `O${s.mirror}` })
      : fixed === 'line'
        ? t('fixed.line', { axis: `O${s.kind === 'rotate' ? s.axis : s.mirror}` })
        : t(`fixed.${fixed}`);
  const k = s.kind === 'scale' ? Math.abs(s.k) : 1;

  const items = [
    { id: 'point', label: t('obs.point'), symbol: name, value: pointText(P) },
    {
      id: 'image',
      label: t('obs.image'),
      symbol: `${name}′`,
      value: blocked ? '—' : hid.coords ? '(?; ?; ?)' : pointText(image[point]!),
    },
    {
      id: 'dist',
      label: t('obs.dist'),
      symbol: `${name}${name}′`,
      value: hid.dist ? '?' : q(v.dist),
    },
    {
      id: 'edge',
      label: t('obs.edge'),
      symbol: 'a → a′',
      value: `${coordText(s.a)} → ${hid.edge ? '?' : q(v.edge)}`,
    },
    {
      id: 'volume',
      label: t('obs.volume'),
      symbol: 'V → V′',
      value: `${q(v.volume)} → ${hid.vRatio ? '?' : q(v.volumeImage)}`,
    },
    {
      id: 'orientation',
      label: t('obs.orientation'),
      value: blocked ? '—' : det > 0 ? t('kept') : t('flipped'),
    },
  ];

  const yes = (ok: boolean, times?: string) => (
    <span className={cn('font-semibold', ok ? 'text-success' : 'text-warning')}>
      {ok ? '✓ ' : '× '}
      {times ?? (ok ? t('props.yes') : t('props.no'))}
    </span>
  );
  const props: [string, ReactNode][] = [
    [
      t('props.distances'),
      yes(k === 1, k === 1 ? undefined : t('props.times', { k: coordText(k) })),
    ],
    [t('props.angles'), yes(true)],
    [t('props.orientation'), yes(det > 0)],
    [
      t('props.volume'),
      yes(
        k === 1,
        k === 1 ? undefined : t('props.times', { k: coordText(Number((k ** 3).toFixed(3))) }),
      ),
    ],
    [t('props.fixed'), <span key="f">{fixedText}</span>],
  ];

  const status = !kind
    ? t('statusBlocked')
    : kind === 'translate'
      ? t('status.translate', { a: coordText(s.px), b: coordText(s.py), c: coordText(s.pz) })
      : kind === 'rotate'
        ? t('status.rotate', { axis: `O${s.axis}`, angle: coordText(s.angle) })
        : kind === 'scale'
          ? t('status.scale', { k: coordText(s.k), name })
          : s.mirror === 'O'
            ? t('status.reflectO', { name })
            : s.mirror.length === 1
              ? t('status.reflectAxis', { name, axis: `O${s.mirror}` })
              : t('status.reflectPlane', { name, plane: `O${s.mirror}` });
  const [plane, setPlane] = useState<Plane>('xz');

  return (
    <LabCards>
      <LabObservations title={lt('stage.observations')} items={items} />
      <LabChartCard
        label={lt('stage.charts')}
        tabs={[
          {
            id: 'coords',
            label: t('chart.coords'),
            content: (
              <div className="max-h-80 overflow-auto">
                <table className="w-full text-sm" data-testid="motion-table">
                  <caption data-chart-title="" className="mb-2 text-left text-sm font-semibold">
                    {t('chart.coords')}
                  </caption>
                  <thead>
                    <tr className="text-left text-xs text-text-muted">
                      <th className="py-1 pr-2 font-normal">{t('table.vertex')}</th>
                      <th className="py-1 pr-2 font-normal">{t('table.before')}</th>
                      <th className="py-1 font-normal">{t('table.after')}</th>
                    </tr>
                  </thead>
                  <tbody className="font-num">
                    {shape.names.map((n, i) => (
                      <tr
                        key={n}
                        className={cn(
                          'border-t border-border/60',
                          i === point && 'font-semibold text-accent',
                        )}
                      >
                        <td className="py-1 pr-2 font-sans">{vertexLabel(n)}</td>
                        <td className="py-1 pr-2">{pointText(shape.vertices[i]!)}</td>
                        <td className="py-1">
                          {hid.coords || blocked ? '?' : pointText(image[i]!)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ),
          },
          {
            id: 'props',
            label: t('chart.props'),
            content: (
              <dl className="flex flex-col gap-2 text-sm" data-testid="motion-props">
                <dt data-chart-title="" className="sr-only">
                  {t('chart.props')}
                </dt>
                {props.map(([k2, val]) => (
                  <div
                    key={k2}
                    className="flex justify-between gap-3 border-b border-border/60 pb-2"
                  >
                    <dt className="text-text-muted">{k2}</dt>
                    <dd className="text-right">{val}</dd>
                  </div>
                ))}
              </dl>
            ),
          },
          {
            id: 'projection',
            label: t('chart.projection'),
            content: (
              <div className="flex flex-col gap-2">
                <PlanePicker plane={plane} setPlane={setPlane} t={t} />
                <Projection
                  shape={shape}
                  moving={image}
                  image={image}
                  point={point}
                  plane={plane}
                  hideCoords={hid.coords}
                  label={t('scene2d', { plane: `O${plane}` })}
                  testId="motion-projection"
                />
              </div>
            ),
          },
        ]}
      />
      <LabInsight
        title={lt('stage.insight')}
        formula={
          blocked
            ? undefined
            : {
                label: t('formulaLabel'),
                content: (
                  <span className="block max-w-full overflow-x-auto">
                    <Tex tex={motionFormulaTex(s)} />
                  </span>
                ),
              }
        }
      >
        <p role="status" className="text-sm font-medium text-text" data-testid="motion-status">
          {status}
        </p>
        {kind ? <p>{k === 1 ? t('motionNote') : t('scaleNote')}</p> : null}
      </LabInsight>
    </LabCards>
  );
}
