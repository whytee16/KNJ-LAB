'use client';

import {
  circuit,
  iv,
  PARALLEL,
  runBoard,
  type BoardElement,
  type CircuitParams,
} from '@knj/physics';
import type { Locale } from '@knj/i18n';
import { ChoiceControl, GameChart, GameReadouts, ParamControl } from '@knj/ui/game';
import { type SceneCamera, useViewMode, ViewToggle } from '@knj/ui/game3d';
import { Pause, Play, RotateCcw, Scan } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { CircuitSide2D } from './circuit-side2d';
import { fitFrame } from './kit/board-geometry';
import type { PartKey } from './kit/board-parts3d';
import { Link } from '@/i18n/navigation';
import { LabThemeToggle } from './lab-theme';
import { dialNeedle, ohmBoard, ohmSolverState } from './ohm-board';
import { unitText } from './units';
import { useLabSession } from './use-lab-session';
import { useModelTime } from './use-model-time';

const RANGE_KEYS = ['emf', 'r', 'R1', 'R2'] as const;
const RESULT_KEYS = ['R', 'I', 'U', 'P1', 'P2', 'P'] as const;
/** The charges keep flowing while the switch is closed (an hour of model time). */
const FLOW_SECONDS = 3600;
const SCENE_HEIGHT = 'clamp(300px, min(62svh, 80vw), 600px)';

/** Wide screens: the parameters lie over the left of the scene. */
const WIDE = '(min-width: 1024px)';
function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const q = window.matchMedia(WIDE);
      q.addEventListener('change', cb);
      return () => q.removeEventListener('change', cb);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

function StudioLoading() {
  const t = useTranslations('labs.view');
  return (
    <div
      className="flex items-center justify-center bg-bg text-sm text-text-muted"
      style={{ height: SCENE_HEIGHT }}
    >
      {t('loading')}
    </div>
  );
}

// The same apparatus as the circuit studio (Ф-30): battery, knife switch, dial meters, resistors.
const BoardScene3D = dynamic(() => import('./kit/board-scene3d'), {
  ssr: false,
  loading: StudioLoading,
});

/**
 * «Закон Ома и соединения проводников» in the lab studio (owner's brief 14.12.2026): the circuit on
 * the marble table with the apparatus of the circuit studio, the parameters over the scene, the
 * switch at the bottom of the scene, then the live readings, Ohm's law and the I–U chart.
 */
export default function CircuitLab({
  code,
  locale,
  header,
  defaults,
  initial,
  canSave,
  children,
}: {
  code: string;
  locale: Locale;
  header: ReactNode;
  defaults: CircuitParams;
  initial: CircuitParams;
  canSave: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('labs');
  const m = useTranslations('labs.models.circuit');
  const b = useTranslations('labs.kit.board');
  const [params, setParams] = useState(initial);
  const result = circuit.compute(params);
  // "Run" closes the switch, "Pause" opens it: the meters show the current only while it flows.
  const time = useModelTime(FLOW_SECONDS, 'start');
  const closed = time.running;
  const saveStatus = useLabSession(code, params, canSave);
  const view = useViewMode();
  const camera = useRef<SceneCamera | null>(null);

  const nf = useMemo(
    () => new Intl.NumberFormat(locale === 'kk' ? 'kk-KZ' : 'ru-RU', { maximumFractionDigits: 3 }),
    [locale],
  );
  const format = useCallback((n: number) => nf.format(Math.abs(n) < 1e-9 ? 0 : n), [nf]);
  const unit = (u: Parameters<typeof unitText>[1]) => unitText(t, u);

  const live = (v: number) => (closed ? v : 0);
  const change = (key: keyof CircuitParams, value: number) => {
    setParams({ ...params, [key]: value });
  };
  const reset = () => {
    setParams(defaults);
    time.restart(FLOW_SECONDS);
  };

  const parallel = params.mode === PARALLEL;
  const labels = {
    ammeter: `${format(live(result.I))} ${unit('A')}`,
    voltmeter: `${format(live(result.U1))} ${unit('V')}`,
    R1: `R₁ = ${format(params.R1)} ${unit('Ohm')}`,
    R2: `R₂ = ${format(params.R2)} ${unit('Ohm')}`,
    source: `ε = ${format(params.emf)} ${unit('V')}`,
  };
  const mode = circuit.params.mode;
  const Umax = params.emf;

  // The board draws the parts and moves the charges; every number comes from the lab's model.
  const board = useMemo(() => ohmBoard(params, closed), [params, closed]);
  const run = useMemo(() => runBoard(ohmSolverState(board)), [board]);
  const wide = useWide();
  const frame = useMemo(() => {
    const f = fitFrame(board);
    if (!wide) return f;
    // Keep the circuit clear of the parameter panel: look a little to the left of it.
    const dx = f.width * 0.22;
    return {
      camera: [f.camera[0] - dx, f.camera[1], f.camera[2]] as typeof f.camera,
      target: [f.target[0] - dx, f.target[1], f.target[2]] as typeof f.target,
      width: f.width * 1.3,
    };
  }, [board, wide]);
  const caption = (e: BoardElement) =>
    e.id === 'src'
      ? labels.source
      : e.id === 'R1'
        ? labels.R1
        : e.id === 'R2'
          ? labels.R2
          : e.id === 'A'
            ? labels.ammeter
            : e.id === 'V'
              ? labels.voltmeter
              : '';
  const needle = (e: BoardElement) =>
    e.kind === 'ammeter'
      ? dialNeedle('ammeter', live(result.I))
      : e.kind === 'voltmeter'
        ? dialNeedle('voltmeter', live(result.U1))
        : null;

  const controls = (
    <>
      <ChoiceControl
        label={m('params.mode')}
        symbol=""
        value={params.mode}
        onChange={(v) => change('mode', v)}
        options={(mode.choices ?? []).map((c) => ({
          value: c.value,
          label: m(`modes.${c.key}` as 'modes.series'),
        }))}
      />
      {RANGE_KEYS.map((key) => {
        const spec = circuit.params[key];
        return (
          <ParamControl
            key={key}
            label={m(`params.${key}`)}
            symbol={spec.symbol}
            unit={unit(spec.unit)}
            spec={spec}
            value={params[key]}
            onChange={(v) => change(key, v)}
            rangeError={t('range', {
              min: format(spec.min),
              max: format(spec.max),
              unit: unit(spec.unit),
            })}
          />
        );
      })}
    </>
  );

  const iconButton =
    'grid size-11 place-items-center rounded-full border border-border bg-surface/80 text-text backdrop-blur transition-colors duration-150 hover:bg-surface-muted';

  return (
    <div className="flex flex-col gap-6">
      {header}
      <div
        className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
        data-testid="circuit-studio-link"
      >
        <div className="min-w-0">
          <p className="font-semibold">{m('studioLink.title')}</p>
          <p className="mt-1 text-sm text-text-muted">{m('studioLink.description')}</p>
        </div>
        <Link
          href="/labs/board"
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-contrast transition-colors duration-150 hover:bg-accent-hover"
        >
          {m('studioLink.action')}
        </Link>
      </div>
      <section
        aria-label={t('workspace')}
        className="lab-studio overflow-clip rounded-xl bg-bg text-text shadow-raised"
        data-testid="lab-studio"
      >
        <div className="relative">
          <div className="relative">
            {view.ready && view.view === '3d' && view.quality !== '2d' ? (
              <BoardScene3D
                quality={view.quality === 'high' ? 'high' : 'low'}
                onFps={view.reportFps}
                onContextLost={view.lost}
                height={SCENE_HEIGHT}
                label={m('scene3d')}
                resetLabel={t('view.resetCamera')}
                state={board}
                run={run}
                selected={null}
                tool="select"
                xray={false}
                charges
                speed={1}
                explodeId={null}
                ghost={null}
                caption={caption}
                partName={(p: PartKey) => b(`parts.${p}`)}
                burntText={b('burnt')}
                needle={needle}
                onSelect={() => {}}
                onPlace={() => {}}
                onMove={() => {}}
                cameraRef={camera}
                frame={frame}
                onPicker={() => {}}
                fixed
              />
            ) : (
              <div className="px-4 pt-20 pb-24 lg:pl-[22rem]">
                <CircuitSide2D
                  params={params}
                  tau={time.tau}
                  closed={closed}
                  label={m('scene2d')}
                  labels={labels}
                />
              </div>
            )}

            <div className="absolute top-4 right-4 flex items-center gap-2">
              <LabThemeToggle />
              <ViewToggle
                view={view.view}
                canUse3d={view.webgl}
                onChange={view.choose}
                label={t('view.label')}
              />
            </div>
            {/* The switch of the circuit: «Запуск» closes it, «Пауза» opens it. */}
            <div
              role="group"
              aria-label={t('workbench.transport')}
              className="absolute right-4 bottom-4 flex max-w-[calc(100%-2rem)] flex-wrap items-center justify-end gap-2"
            >
              <button
                type="button"
                onClick={time.running ? time.stop : time.run}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-4 font-semibold text-accent-contrast shadow-raised transition-colors duration-150 hover:bg-accent-hover sm:px-5"
              >
                {time.running ? (
                  <Pause aria-hidden="true" size={18} />
                ) : (
                  <Play aria-hidden="true" size={18} />
                )}
                {time.running ? t('pause') : t('run')}
              </button>
              <button
                type="button"
                onClick={reset}
                aria-label={t('reset')}
                title={t('reset')}
                className={iconButton}
              >
                <RotateCcw aria-hidden="true" size={18} />
              </button>
              {view.view === '3d' ? (
                <button
                  type="button"
                  onClick={() => camera.current?.reset()}
                  aria-label={t('view.resetCamera')}
                  title={t('view.resetCamera')}
                  className={iconButton}
                >
                  <Scan aria-hidden="true" size={18} />
                </button>
              ) : null}
            </div>
          </div>

          {/* Parameters over the scene (below it on narrow screens). */}
          <div className="flex flex-col gap-4 border-b border-border/70 p-4 lg:absolute lg:top-5 lg:left-5 lg:max-h-[calc(100%-2.5rem)] lg:w-80 lg:overflow-y-auto lg:rounded-lg lg:border lg:bg-bg/75 lg:p-5 lg:backdrop-blur-md">
            {controls}
            <p className="text-xs text-text-muted" aria-live="polite" data-testid="save-status">
              {!canSave
                ? t('notSaved')
                : saveStatus === 'pending'
                  ? t('saving')
                  : saveStatus === 'saved'
                    ? t('savedNow')
                    : saveStatus === 'error'
                      ? t('saveFailed')
                      : t('questions.saved')}
            </p>
          </div>

          {view.degraded ? (
            <p className="absolute bottom-4 left-4 max-w-sm rounded-md bg-surface/90 px-3 py-2 text-xs text-text-muted lg:left-[22rem]">
              {t('view.degraded')}
            </p>
          ) : null}
        </div>

        <div className="grid gap-4 border-t border-border/70 p-4 md:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="rounded-lg border border-border/70 bg-surface p-4">
            <GameChart
              title={m('ivTitle')}
              xLabel={`U, ${unit('V')}`}
              yLabel={`I, ${unit('A')}`}
              label={m('ivTotal')}
              series={iv(result.R, Umax)}
              more={[
                { points: iv(params.R1, Umax), tone: 'success', label: m('ivR1') },
                { points: iv(params.R2, Umax), tone: 'info', label: m('ivR2') },
              ]}
              xMax={Umax}
              yMax={Math.max(Umax / Math.min(result.R, params.R1, params.R2), 0.01)}
              marker={{ x: result.U, y: result.U / result.R }}
              description={m('ivDescription')}
            />
          </div>
          <div className="flex flex-col gap-4 rounded-lg border border-border/70 bg-surface p-4">
            <p role="status" data-testid="switch-state" className="text-sm font-medium">
              {closed ? m('closed') : m('open')}
            </p>
            <GameReadouts
              title={t('readouts')}
              items={[
                {
                  id: 'I',
                  label: m('readouts.I'),
                  symbol: 'I',
                  value: format(live(result.I)),
                  unit: unit('A'),
                },
                {
                  id: 'I1',
                  label: m('readouts.I1'),
                  symbol: 'I₁',
                  value: format(live(result.I1)),
                  unit: unit('A'),
                },
                {
                  id: 'I2',
                  label: m('readouts.I2'),
                  symbol: 'I₂',
                  value: format(live(result.I2)),
                  unit: unit('A'),
                },
                {
                  id: 'U1',
                  label: m('readouts.U1'),
                  symbol: 'U₁',
                  value: format(live(result.U1)),
                  unit: unit('V'),
                },
                {
                  id: 'U2',
                  label: m('readouts.U2'),
                  symbol: 'U₂',
                  value: format(live(result.U2)),
                  unit: unit('V'),
                },
                {
                  id: 'U',
                  label: m('readouts.U'),
                  symbol: 'U',
                  value: format(closed ? result.U : params.emf),
                  unit: unit('V'),
                },
              ]}
            />
            <div
              className="rounded-md border border-border/70 bg-bg px-4 py-3 text-center"
              data-testid="ohm-card"
            >
              <p className="text-xs text-text-muted">{m('ohmCard')}</p>
              <p className="font-num mt-1 text-lg text-success">{'I = ε / (R + r)'}</p>
              <p className="font-num mt-1 text-sm text-text-muted">
                {`${format(result.I)} ${unit('A')} = ${format(params.emf)} ${unit('V')} / (${format(result.R)} + ${format(params.r)}) ${unit('Ohm')}`}
              </p>
            </div>
            <p className="text-sm text-text-muted" data-testid="rule">
              {parallel
                ? m('ruleParallel', {
                    I1: format(result.I1),
                    I2: format(result.I2),
                    I: format(result.I),
                  })
                : m('ruleSeries', {
                    U1: format(result.U1),
                    U2: format(result.U2),
                    U: format(result.U),
                  })}
            </p>
          </div>
        </div>
      </section>

      <GameReadouts
        title={m('resultsTitle')}
        items={RESULT_KEYS.map((k) => ({
          id: `calc-${k}`,
          label: m(`results.${k}`),
          symbol: circuit.results[k].symbol,
          value: format(result[k]),
          unit: unit(circuit.results[k].unit),
        }))}
      />
      <GameChart
        title={m('powerTitle')}
        xLabel={`R₁, ${unit('Ohm')}`}
        yLabel={`P₁, ${unit('W')}`}
        series={Array.from({ length: 41 }, (_, i) => {
          const R1 = 1 + (99 * i) / 40;
          return { x: R1, y: circuit.compute({ ...params, R1 }).P1 };
        })}
        xMax={100}
        yMax={Math.max(
          ...Array.from(
            { length: 41 },
            (_, i) => circuit.compute({ ...params, R1: 1 + (99 * i) / 40 }).P1,
          ),
          0.01,
        )}
        marker={{ x: params.R1, y: result.P1 }}
        description={m('powerDescription')}
      />
      {children}
    </div>
  );
}
