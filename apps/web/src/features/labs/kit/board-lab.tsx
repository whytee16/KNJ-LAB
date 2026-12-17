'use client';

import type { Issue } from '@knj/lab-kit';
import {
  BOARD_AMMETER,
  BOARD_KINDS,
  BOARD_LIMITS,
  BOARD_VOLTMETER,
  board,
  capacitance,
  capacitorTransient,
  isJumper,
  isLoad,
  isSource,
  ledVf,
  meterValue,
  powerOf,
  R_AMMETER,
  R_VOLTMETER,
  runBoard,
  sourceCurrent,
  stepBoard,
  voltage,
  type BoardElement,
  type BoardKind,
  type BoardState,
} from '@knj/physics';
import { cn } from '@knj/ui';
import { fmtNum, GameChart, LabStage } from '@knj/ui/game';
import { type SceneCamera, useViewMode, ViewToggle } from '@knj/ui/game3d';
import {
  Activity,
  Cable,
  Check,
  Circle,
  Focus,
  MousePointer2,
  Pause,
  Play,
  Rotate3d,
  Scan,
  ZoomIn,
  X,
  ZoomOut,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
} from 'react';
import { LabThemeToggle } from '../lab-theme';
import { LabFullscreenToggle } from '../lab-fullscreen';
import { Board, caption, ElementFields, type BoardT } from './board-2d';
import {
  edgeFrame,
  experimentSteps,
  fitFrame,
  fresh,
  freeSlots,
  lampCircuit,
  rcCircuit,
  lampPowerCurve,
  nearestSlot,
  nextId,
  ratedPower,
  resistorBands,
  type ExperimentSteps,
  type Slot,
} from './board-geometry';
import { EXPLODABLE, type PartKey } from './board-parts3d';
import type { BoardPicker } from './board-scene3d';
import { Readout, Select } from './geometry/shared';
import { KitFrame, KitNoticeContext, type KitViewProps } from './kit-frame';

type K = ReturnType<typeof useTranslations<'labs.kit'>>;

const BURN_KEYS = new Set(['lampBurnt', 'ledBurnt', 'fuseBlown', 'ammeterBurnt', 'voltmeterBurnt']);
const SCENE_HEIGHT = 'clamp(400px, min(64svh, 78vw), 620px)';
/** The parts of the experiment first, the rest of the kit after them. */
const PALETTE: BoardKind[] = [
  'battery',
  'wire',
  'resistor',
  'lamp',
  'switch',
  'ammeter',
  'voltmeter',
  'rheostat',
  'button',
  'led',
];
const SPEEDS = [
  { v: 1, key: 'speed1' },
  { v: 0.25, key: 'speed025' },
  { v: 0.1, key: 'speed01' },
] as const;
/** Seconds of the experiment kept in the oscilloscope record. */
const LOG_SPAN = 20;
/** Parts that can be on the oscilloscope at once, besides the source. */
const MAX_PROBES = 2;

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

const BoardScene3D = dynamic(() => import('./board-scene3d'), {
  ssr: false,
  loading: StudioLoading,
});

/**
 * Ф-30 «Свободная плата» (lab specification, ADR-0017) as the circuit studio (owner's brief,
 * 13.12.2026): the 3D world with the board, the object inspector, the controls of the
 * experiment and live analytics. The flat board with school symbols stays as the 2D view.
 */
export default function BoardLab(props: KitViewProps<BoardState>) {
  const t = useTranslations('labs.kit.board');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      lab={board}
      {...props}
      framed={false}
      render={({ state, setState, solution, hidden, conceal }) => (
        <Studio
          state={state}
          setState={setState}
          values={solution.values}
          issues={solution.issues}
          hidden={hidden}
          conceal={conceal}
          t={t}
          k={k}
        />
      )}
    />
  );
}

/** Small school symbol of a part for the palette. */
function KindIcon({ kind }: { kind: BoardKind }) {
  const s = {
    stroke: 'currentColor',
    strokeWidth: 1.8,
    fill: 'none',
    strokeLinecap: 'round' as const,
  };
  const body = (() => {
    switch (kind) {
      case 'battery':
        return (
          <>
            <path d="M2 12h8M14 12h8" {...s} />
            <path d="M10 6v12" {...s} />
            <path d="M14 9v6" {...s} strokeWidth={3.2} />
          </>
        );
      case 'wire':
        return <path d="M3 15c5-7 13-7 18 0" {...s} />;
      case 'resistor':
      case 'rheostat':
        return (
          <>
            <path d="M2 12h4M18 12h4" {...s} />
            <rect x="6" y="9" width="12" height="6" rx="1" {...s} />
            {kind === 'rheostat' ? <path d="M7 19 17 5" {...s} /> : null}
          </>
        );
      case 'lamp':
        return (
          <>
            <circle cx="12" cy="12" r="6" {...s} />
            <path d="m8 8 8 8M16 8l-8 8M2 12h4M18 12h4" {...s} />
          </>
        );
      case 'switch':
        return (
          <>
            <path d="M2 14h5M17 14h5M7 14l9-6" {...s} />
            <circle cx="7" cy="14" r="1.3" fill="currentColor" />
            <circle cx="17" cy="14" r="1.3" fill="currentColor" />
          </>
        );
      case 'led':
        return (
          <>
            <path d="M2 14h6M16 14h6M8 9v10l8-5z" {...s} />
            <path d="M16 9v10" {...s} />
            <path d="M11 6l3-3M15 7l3-3" {...s} strokeWidth={1.4} />
          </>
        );
      case 'button':
        return (
          <>
            <path d="M2 16h5M17 16h5M5 12h14M12 12V5M9 5h6" {...s} />
            <circle cx="7" cy="16" r="1.3" fill="currentColor" />
            <circle cx="17" cy="16" r="1.3" fill="currentColor" />
          </>
        );
      default:
        return (
          <>
            <circle cx="12" cy="12" r="6.5" {...s} />
            <path d="M2 12h3.5M18.5 12H22" {...s} />
            <text
              x="12"
              y="15.5"
              textAnchor="middle"
              fontSize="9"
              fontWeight="700"
              fill="currentColor"
              stroke="none"
            >
              {kind === 'ammeter' ? 'A' : 'V'}
            </text>
          </>
        );
    }
  })();
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      {body}
    </svg>
  );
}

function Studio({
  state,
  setState,
  values,
  issues,
  hidden,
  conceal,
  t,
  k,
}: {
  state: BoardState;
  setState: (s: BoardState) => void;
  values: Record<string, number>;
  issues: Issue[];
  hidden: string | null;
  conceal: (name: string) => boolean;
  t: BoardT;
  k: K;
}) {
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const lt = useTranslations('labs');
  const kitFrame = useContext(KitNoticeContext);
  const view = useViewMode();
  const camera = useRef<SceneCamera | null>(null);
  const picker = useRef<BoardPicker | null>(null);
  const onPicker = useCallback((p: BoardPicker | null) => {
    picker.current = p;
  }, []);
  const [tool, setToolRaw] = useState<'select' | 'jumper' | BoardKind>('select');
  // Jumper tool: the terminal tapped first (the wire is laid after the second tap).
  const [jumperFrom, setJumperFrom] = useState<{ x: number; y: number } | null>(null);
  const setTool = (v: 'select' | 'jumper' | BoardKind) => {
    setToolRaw(v);
    setJumperFrom(null);
  };
  // The flat look is a view preference: the school diagram by default, as in textbooks and the ЕНТ.
  const [look, setLook] = useState<'scheme' | 'real'>('scheme');
  const [selected, setSelected] = useState<string | null>(null);
  const [xray, setXray] = useState(false);
  const [charges, setCharges] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  const [explodeId, setExplodeId] = useState<string | null>(null);
  // Parts on the oscilloscope besides the source (at most two, like two probes).
  const [probes, setProbes] = useState<string[]>([]);
  const [spin, setSpin] = useState(false);
  const [ghost, setGhost] = useState<{ kind: BoardKind; slot: Slot } | null>(null);
  const [frame, setFrame] = useState(() => fitFrame(state));
  const three = view.ready && view.view === '3d' && view.quality !== '2d';

  const ok = !issues.some((i) => i.kind === 'impossible');
  const run = useMemo(() => (ok && state.on ? runBoard(state) : null), [state, ok]);
  const set = (p: Partial<BoardState>) => setState({ ...state, ...p });
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  // A burnt element stays burnt until «Заменить».
  useEffect(() => {
    const ids = issues.filter((i) => BURN_KEYS.has(i.key) && i.at).map((i) => i.at!);
    const add = ids.filter((id) => !state.burnt.includes(id));
    if (add.length) setState({ ...state, burnt: [...state.burnt, ...add] });
  }, [issues]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    camera.current?.spin?.(spin && three);
  }, [spin, three]);

  // In task mode the readings that give the asked value directly are masked.
  const hideI =
    hidden !== null && (hidden === 'I' || hidden === 'A' || /^I\d$/.test(hidden) || conceal('I'));
  const hideU =
    hidden !== null &&
    (hidden === 'U' || hidden === 'V' || hidden === 'eta' || /^U\d$/.test(hidden) || conceal('U'));
  const hideP = hidden !== null && (hidden === 'P' || /^P\d$/.test(hidden) || conceal('P'));
  const show = (name: string, unit: string, digits = 3) =>
    conceal(name)
      ? '?'
      : values[name] === undefined
        ? '—'
        : `${fine(values[name]!, digits)} ${unit}`;

  const loads = state.elements.filter(isLoad);
  const label = (e: BoardElement) => {
    if (isJumper(e)) return t('jumper');
    const n = loads.indexOf(e);
    const letter =
      e.kind === 'lamp' ? t('short.lamp') : e.kind === 'heater' ? t('short.heater') : 'R';
    return n >= 0 ? `${letter}${n + 1}` : t(`short.${e.kind}` as 'short.lamp');
  };

  const place = (slot: Slot, kind: BoardKind) => {
    const s = stateRef.current;
    const el = { id: nextId(s), kind, ...slot, rev: false, ...fresh(kind) } as BoardElement;
    setState({ ...s, elements: [...s.elements, el] });
    setSelected(el.id);
  };
  /** Jumper tool: the first tap picks a terminal, the second lays the wire (same one: cancel). */
  const onNode = (x: number, y: number) => {
    const from = jumperFrom;
    if (!from) return setJumperFrom({ x, y });
    setJumperFrom(null);
    if (from.x === x && from.y === y) return;
    const s = stateRef.current;
    const el: BoardElement = {
      id: nextId(s),
      kind: 'wire',
      x: from.x,
      y: from.y,
      dir: 'h',
      rev: false,
      x2: x,
      y2: y,
    };
    setState({ ...s, elements: [...s.elements, el] });
    setSelected(el.id);
  };
  const toolHint =
    tool === 'jumper' ? (jumperFrom ? t('hintJumperTo') : t('hintJumperFrom')) : null;
  /** A push button closes the circuit only while it is held. */
  const press = (id: string, down: boolean) => {
    const s = stateRef.current;
    const b = s.elements.find((e) => e.id === id);
    if (!b || b.kind !== 'button' || (b.closed === true) === down) return;
    const next = {
      ...s,
      elements: s.elements.map((e) => (e.id === id ? { ...e, closed: down } : e)),
    };
    stateRef.current = next;
    setState(next);
  };
  const move = (id: string, slot: Slot) => {
    const s = stateRef.current;
    setState({ ...s, elements: s.elements.map((e) => (e.id === id ? { ...e, ...slot } : e)) });
  };
  const sel = state.elements.find((e) => e.id === selected) ?? null;
  const patch = (p: Partial<BoardElement>) =>
    sel && set({ elements: state.elements.map((e) => (e.id === sel.id ? { ...e, ...p } : e)) });
  const select = (id: string | null) => {
    setSelected(id);
    if (id !== explodeId) setExplodeId(null);
  };

  // Steps of the experiment; the last two are things the student does with a glowing lamp.
  const steps = experimentSteps(state, run);
  const [did, setDid] = useState({ toggle: false, vary: false });
  const prev = useRef<{ state: BoardState; lit: boolean } | null>(null);
  useEffect(() => {
    const p = prev.current;
    if (p && p.lit) {
      const opened = state.elements.some(
        (e) =>
          e.kind === 'switch' &&
          e.closed === false &&
          p.state.elements.find((q) => q.id === e.id)?.closed !== false,
      );
      const varied = state.elements.some(
        (e) =>
          (e.kind === 'resistor' || e.kind === 'rheostat') &&
          p.state.elements.some(
            (q) => q.id === e.id && (q.R !== e.R || q.pos !== e.pos) && steps.lit,
          ),
      );
      if ((opened && !did.toggle) || (varied && !did.vary))
        setDid({ toggle: did.toggle || opened, vary: did.vary || varied });
    }
    prev.current = { state, lit: steps.lit };
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dragging a part from the palette onto the board (3D); a tap just picks the tool.
  const startDrag = (kind: BoardKind) => (ev: RPointerEvent<HTMLButtonElement>) => {
    if (!three || ev.button !== 0) return;
    const sx = ev.clientX;
    const sy = ev.clientY;
    let moved = false;
    let slot: Slot | null = null;
    const mv = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) < 8) return;
      moved = true;
      const pt = picker.current?.(e.clientX, e.clientY);
      slot = pt ? nearestSlot(pt[0], pt[1], freeSlots(stateRef.current)) : null;
      setGhost(slot ? { kind, slot } : null);
    };
    const up = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setGhost(null);
      if (moved && slot) {
        place(slot, kind);
        setTool('select');
      }
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const needle = (e: BoardElement): number | null => {
    if (e.kind !== 'ammeter' && e.kind !== 'voltmeter') return null;
    if (!run || state.burnt.includes(e.id)) return null;
    if ((e.kind === 'ammeter' && hideI) || (e.kind === 'voltmeter' && hideU)) return null;
    const spec = e.kind === 'ammeter' ? BOARD_AMMETER : BOARD_VOLTMETER;
    const max = spec.ranges[e.range ?? 1]?.max ?? 1;
    return meterValue(run, e) / max;
  };
  const caption3d = (e: BoardElement) => {
    if (e.kind === 'wire' && (e.material ?? 'ideal') === 'ideal') return '';
    // Over a glowing lamp: its live voltage and power, as in the owner's reference.
    if (e.kind === 'lamp' && run && !state.burnt.includes(e.id) && !(hideU || hideP || hideI))
      return `${label(e)} · ${fmtNum(Math.abs(voltage(run, e)), 3)} ${u('V')} · ${fmtNum(Math.abs(powerOf(run, e)), 3)} ${u('W')}`;
    return caption(e, run, label(e), hideI, hideU);
  };

  const src = state.elements.find(isSource);
  const E = src?.emf ?? 0;
  const r = src?.r ?? 0;
  const Rext = values.R;
  const animSpeed = paused ? 0 : speed;

  // Time runs for capacitors: they charge and discharge while the board is on, at the speed of
  // the animation (slow motion slows the charge too, pause stops it).
  const hasCap = state.elements.some((e) => e.kind === 'capacitor');
  useEffect(() => {
    if (!hasCap || !state.on || animSpeed === 0) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000) * animSpeed;
      last = now;
      const s = stateRef.current;
      const next = stepBoard(s, dt);
      if (next !== s) {
        stateRef.current = next;
        setState(next);
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [hasCap, state.on, animSpeed]); // eslint-disable-line react-hooks/exhaustive-deps
  const iconButton =
    'grid size-11 place-items-center rounded-full border border-border bg-surface/85 text-text backdrop-blur transition-colors duration-150 hover:bg-surface-muted aria-pressed:border-accent aria-pressed:text-accent';
  const chip = (on: boolean) =>
    cn(
      'inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm transition-colors duration-150',
      on
        ? 'border-accent bg-accent/15 font-semibold text-text'
        : 'border-border text-text-muted hover:bg-surface-muted',
    );

  const palette = (vertical: boolean) => (
    <div
      role="toolbar"
      aria-label={t('studio.palette')}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      className={cn(
        'flex gap-1.5 rounded-full border border-border/80 bg-bg/80 p-1.5 backdrop-blur-md',
        // A short scene scrolls the rail rather than letting it run off the bottom.
        vertical
          ? 'pointer-events-auto max-h-full min-h-0 flex-col overflow-y-auto'
          : 'w-fit max-w-full flex-row overflow-x-auto',
      )}
    >
      <button
        type="button"
        aria-pressed={tool === 'select'}
        aria-label={t('studio.pointer')}
        title={t('studio.pointer')}
        onClick={() => setTool('select')}
        className={cn(
          'grid size-11 shrink-0 place-items-center rounded-full transition-colors duration-150',
          tool === 'select' ? 'bg-text text-bg' : 'text-text hover:bg-surface-muted',
        )}
      >
        <MousePointer2 aria-hidden="true" size={18} />
      </button>
      {PALETTE.map((kd) => (
        <button
          key={kd}
          type="button"
          aria-pressed={tool === kd}
          aria-label={t(`kinds.${kd}`)}
          title={t(`kinds.${kd}`)}
          onPointerDown={startDrag(kd)}
          onClick={() => setTool(kd)}
          className={cn(
            'grid size-11 shrink-0 touch-none place-items-center rounded-full transition-colors duration-150',
            tool === kd ? 'bg-accent text-accent-contrast' : 'text-text hover:bg-surface-muted',
          )}
          data-testid={`palette-${kd}`}
        >
          <KindIcon kind={kd} />
        </button>
      ))}
      <button
        type="button"
        aria-pressed={tool === 'jumper'}
        aria-label={t('jumperTool')}
        title={t('jumperTool')}
        onClick={() => setTool('jumper')}
        className={cn(
          'grid size-11 shrink-0 place-items-center rounded-full transition-colors duration-150',
          tool === 'jumper' ? 'bg-accent text-accent-contrast' : 'text-text hover:bg-surface-muted',
        )}
        data-testid="palette-jumper"
      >
        <Cable aria-hidden="true" size={18} />
      </button>
    </div>
  );

  const selBurnt = sel ? state.burnt.includes(sel.id) : false;
  const ohmEl =
    sel && isLoad(sel) ? sel : (state.elements.find((e) => e.kind === 'lamp') ?? loads[0] ?? null);
  const lamp = state.elements.find((e) => e.kind === 'lamp' && !state.burnt.includes(e.id));
  const knob = sel?.kind === 'resistor' ? sel : state.elements.find((e) => e.kind === 'resistor');
  const curve =
    hidden === null && lamp && knob && state.on
      ? lampPowerCurve(state, lamp.id, knob.id, Math.max(30, 3 * (knob.R ?? 10)))
      : null;

  return (
    <>
      <LabStage
        label={t('studio.label')}
        testId="lab-studio"
        intro={kitFrame.header}
        toolbar={
          <>
            <ViewToggle
              view={view.view}
              canUse3d={view.webgl}
              onChange={view.choose}
              label={lt('view.label')}
            />
            <LabThemeToggle />
            <LabFullscreenToggle />
          </>
        }
        scene={
          <div className="min-w-0 overflow-clip rounded-[20px]">
            <div className="min-w-0">
              <div className="relative">
                {three ? (
                  <BoardScene3D
                    quality={view.quality === 'high' ? 'high' : 'low'}
                    onFps={view.reportFps}
                    onContextLost={view.lost}
                    height={SCENE_HEIGHT}
                    label={t('studio.scene3d')}
                    resetLabel={lt('view.resetCamera')}
                    state={state}
                    run={run}
                    selected={selected}
                    tool={tool}
                    jumperFrom={jumperFrom}
                    onNode={onNode}
                    onPress={press}
                    xray={xray}
                    charges={charges}
                    speed={animSpeed}
                    explodeId={explodeId}
                    ghost={ghost}
                    caption={caption3d}
                    partName={(p: PartKey) => t(`parts.${p}`)}
                    burntText={t('burnt')}
                    needle={needle}
                    onSelect={select}
                    onPlace={(s) => tool !== 'select' && tool !== 'jumper' && place(s, tool)}
                    onMove={move}
                    cameraRef={camera}
                    frame={frame}
                    onPicker={onPicker}
                  />
                ) : (
                  <div className="flex flex-col gap-3 p-1 pt-3 sm:p-4">
                    {palette(false)}
                    <Board
                      state={state}
                      run={run}
                      tool={tool}
                      selected={selected}
                      onSelect={select}
                      onPlace={(x, y, dir) =>
                        tool !== 'select' && tool !== 'jumper' && place({ x, y, dir }, tool)
                      }
                      jumperFrom={jumperFrom}
                      onNode={onNode}
                      onPress={press}
                      label={label}
                      hideI={hideI}
                      hideU={hideU}
                      sceneLabel={t('sceneLabel')}
                      burntText={t('burnt')}
                      look={look}
                    />
                  </div>
                )}
                {three ? (
                  <div className="pointer-events-none absolute top-4 bottom-4 left-4 flex flex-col max-md:hidden">
                    {palette(true)}
                  </div>
                ) : null}
                {three ? (
                  <>
                    <p className="pointer-events-none absolute bottom-4 left-20 max-w-xs text-xs text-text-muted max-sm:hidden">
                      {toolHint ?? (tool === 'select' ? t('studio.hint3d') : t('hintPlace'))}
                    </p>
                    <div
                      role="group"
                      aria-label={lt('workbench.navigation')}
                      className="absolute right-4 bottom-4 flex items-center gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => camera.current?.zoom(0.8)}
                        aria-label={lt('workbench.zoomIn')}
                        title={lt('workbench.zoomIn')}
                        className={iconButton}
                      >
                        <ZoomIn aria-hidden="true" size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => camera.current?.zoom(1.25)}
                        aria-label={lt('workbench.zoomOut')}
                        title={lt('workbench.zoomOut')}
                        className={iconButton}
                      >
                        <ZoomOut aria-hidden="true" size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSpin(!spin)}
                        aria-pressed={spin}
                        aria-label={t('studio.spin')}
                        title={t('studio.spin')}
                        className={iconButton}
                        data-testid="board-spin"
                      >
                        <Rotate3d aria-hidden="true" size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSpin(false);
                          camera.current?.reset();
                        }}
                        aria-label={lt('view.resetCamera')}
                        title={lt('view.resetCamera')}
                        className={iconButton}
                      >
                        <Scan aria-hidden="true" size={18} />
                      </button>
                    </div>
                  </>
                ) : null}
                {view.degraded ? (
                  <p className="absolute bottom-20 left-4 max-w-sm rounded-md bg-surface/90 px-3 py-2 text-xs text-text-muted">
                    {lt('view.degraded')}
                  </p>
                ) : null}
              </div>
              {three ? <div className="p-3 md:hidden">{palette(false)}</div> : null}
            </div>
          </div>
        }
        panel={{
          title: t('studio.inspector'),
          content: (
            <div className="flex flex-col gap-4" data-testid="board-inspector">
              {sel ? (
                <div className="flex flex-col gap-4" data-testid="board-selected">
                  <div>
                    <p className="text-lg font-semibold" id="board-sel">
                      {label(sel) === t(`kinds.${sel.kind}`) || isJumper(sel)
                        ? label(sel)
                        : `${label(sel)} · ${t(`kinds.${sel.kind}`)}`}
                    </p>
                    {selBurnt ? <p className="text-sm text-danger">{t('burnt')}</p> : null}
                  </div>
                  {sel.kind === 'switch' ? (
                    <button
                      type="button"
                      onClick={() => patch({ closed: sel.closed === false })}
                      className="inline-flex min-h-11 items-center justify-center rounded-full bg-accent px-5 font-semibold text-accent-contrast transition-colors duration-150 hover:bg-accent-hover"
                      data-testid="board-toggle"
                    >
                      {sel.closed === false ? t('studio.close') : t('studio.open')}
                    </button>
                  ) : null}
                  {sel.kind === 'button' ? (
                    <button
                      type="button"
                      aria-pressed={sel.closed === true}
                      onPointerDown={(ev) => {
                        ev.currentTarget.setPointerCapture?.(ev.pointerId);
                        press(sel.id, true);
                      }}
                      onPointerUp={() => press(sel.id, false)}
                      onPointerCancel={() => press(sel.id, false)}
                      onKeyDown={(ev) => {
                        if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) {
                          ev.preventDefault();
                          press(sel.id, true);
                        }
                      }}
                      onKeyUp={(ev) => {
                        if (ev.key === ' ' || ev.key === 'Enter') press(sel.id, false);
                      }}
                      onBlur={() => press(sel.id, false)}
                      onContextMenu={(ev) => ev.preventDefault()}
                      className="inline-flex min-h-11 touch-none items-center justify-center rounded-full bg-accent px-5 font-semibold text-accent-contrast transition-colors duration-150 select-none hover:bg-accent-hover aria-pressed:bg-accent-hover"
                      data-testid="board-press"
                    >
                      {sel.closed ? t('studio.pressed') : t('studio.press')}
                    </button>
                  ) : null}
                  <ElementFields e={sel} patch={patch} t={t} u={u} />
                  {run && !selBurnt ? (
                    <dl className="grid grid-cols-3 gap-2" data-testid="board-sel-values">
                      {(
                        [
                          [
                            'I',
                            hideI
                              ? '?'
                              : `${fine(Math.abs(isSource(sel) ? sourceCurrent(run, sel) : (run.I[sel.id] ?? 0)))} ${u('A')}`,
                            'text-warning',
                          ],
                          [
                            'U',
                            hideU ? '?' : `${fmtNum(Math.abs(voltage(run, sel)), 3)} ${u('V')}`,
                            'text-info',
                          ],
                          [
                            'P',
                            hideP || hideI || hideU
                              ? '?'
                              : `${fmtNum(Math.abs(powerOf(run, sel)), 3)} ${u('W')}`,
                            'text-success',
                          ],
                        ] as const
                      ).map(([q, v, tone]) => (
                        <div
                          key={q}
                          className="rounded-md border border-border/70 bg-surface px-2.5 py-2"
                        >
                          <dt className="text-xs text-text-muted">{t(`value.${q}`)}</dt>
                          <dd className={cn('font-num text-sm font-semibold', tone)}>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  {sel.kind === 'lamp' && run && !selBurnt && !(hideP || hideI || hideU) ? (
                    <p className="text-sm text-text-muted" data-testid="board-brightness">
                      {t('studio.brightness', {
                        p: fmtNum((100 * Math.abs(powerOf(run, sel))) / ratedPower(sel), 0),
                      })}
                    </p>
                  ) : null}
                  {sel.kind === 'resistor' ? (
                    <p className="text-sm text-text-muted">
                      {t('studio.bands', {
                        bands: resistorBands(sel.R ?? 10)
                          .map((b) => t(`bands.${b}`))
                          .join(', '),
                      })}
                    </p>
                  ) : null}
                  {sel.kind === 'battery' ? (
                    <p className="text-sm text-text-muted">{t('studio.polarity')}</p>
                  ) : null}
                  {isJumper(sel) ? (
                    <p className="text-sm text-text-muted">{t('jumperInfo')}</p>
                  ) : null}
                  {sel.kind === 'capacitor' ? (
                    <CapacitorInside
                      e={sel}
                      state={state}
                      t={t}
                      onDischarge={() => patch({ uc: 0 })}
                    />
                  ) : null}
                  {sel.kind === 'led' ? (
                    <p className="text-sm text-text-muted">
                      {t('studio.ledInfo', { u: fmtNum(ledVf(sel), 2) })}
                    </p>
                  ) : null}
                  {sel.kind === 'ammeter' || sel.kind === 'voltmeter' ? (
                    <MeterInside e={sel} t={t} u={u} />
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {three && EXPLODABLE.has(sel.kind) ? (
                      <button
                        type="button"
                        aria-pressed={explodeId === sel.id}
                        onClick={() => {
                          const on = explodeId !== sel.id;
                          setExplodeId(on ? sel.id : null);
                          if (on) {
                            // Come closer to see the parts.
                            const { at } = edgeFrame(sel);
                            setXray(false);
                            setSpin(false);
                            // A meter is small: come closer to see its mechanism.
                            const meter = sel.kind === 'ammeter' || sel.kind === 'voltmeter';
                            camera.current?.focus?.(
                              [at[0], meter ? 0.65 : 1.4, at[2]],
                              meter ? 3 : 5.2,
                            );
                          }
                        }}
                        className={chip(explodeId === sel.id)}
                        data-testid="board-explode"
                      >
                        {explodeId === sel.id ? t('studio.assemble') : t('studio.explode')}
                      </button>
                    ) : null}
                    {three ? (
                      <button
                        type="button"
                        onClick={() => {
                          const { at } = edgeFrame(sel);
                          setSpin(false);
                          camera.current?.focus?.([at[0], 0.7, at[2]], 4);
                        }}
                        className={chip(false)}
                      >
                        <Focus aria-hidden="true" size={16} />
                        {t('studio.focus')}
                      </button>
                    ) : null}
                    {isSource(sel) ||
                    sel.kind === 'ammeter' ||
                    sel.kind === 'voltmeter' ||
                    sel.kind === 'led' ? (
                      <button
                        type="button"
                        className={chip(false)}
                        onClick={() => patch({ rev: !sel.rev })}
                        data-testid="board-flip"
                      >
                        {t('flip')}
                      </button>
                    ) : null}
                    {sel.kind !== 'wire' && !isSource(sel) && hidden === null ? (
                      <button
                        type="button"
                        aria-pressed={probes.includes(sel.id)}
                        className={chip(probes.includes(sel.id))}
                        onClick={() =>
                          setProbes((p) =>
                            p.includes(sel.id)
                              ? p.filter((id) => id !== sel.id)
                              : [...p, sel.id].slice(-MAX_PROBES),
                          )
                        }
                        data-testid="board-probe"
                      >
                        <Activity aria-hidden="true" size={16} />
                        {probes.includes(sel.id) ? t('studio.probeRemove') : t('studio.probeAdd')}
                      </button>
                    ) : null}
                    {selBurnt ? (
                      <button
                        type="button"
                        className={chip(false)}
                        onClick={() => set({ burnt: state.burnt.filter((id) => id !== sel.id) })}
                        data-testid="board-replace"
                      >
                        {t('replace')}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={chip(false)}
                      onClick={() => {
                        set({
                          elements: state.elements.filter((e) => e.id !== sel.id),
                          burnt: state.burnt.filter((id) => id !== sel.id),
                        });
                        select(null);
                      }}
                      data-testid="board-delete"
                    >
                      {t('delete')}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-text-muted">{t('studio.nothing')}</p>
              )}
              <div className="mt-auto flex flex-col gap-2 border-t border-border/70 pt-4">
                <h3 className="text-sm font-semibold">{t('studio.parts')}</h3>
                {state.elements.length ? (
                  <ul className="flex max-h-56 flex-wrap gap-1.5 overflow-y-auto">
                    {state.elements
                      .filter((e) => e.kind !== 'wire')
                      .map((e) => (
                        <li key={e.id}>
                          <button
                            type="button"
                            aria-pressed={e.id === selected}
                            onClick={() => select(e.id === selected ? null : e.id)}
                            className={cn(
                              'min-h-9 rounded-full border px-3 text-sm',
                              e.id === selected
                                ? 'border-accent text-text'
                                : 'border-border text-text-muted hover:bg-surface-muted',
                              state.burnt.includes(e.id) && 'text-danger',
                            )}
                            data-part-kind={e.kind}
                          >
                            {label(e)}
                          </button>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <p className="text-sm text-text-muted">{t('studio.empty')}</p>
                )}
              </div>
            </div>
          ),
          showLabel: lt('showPanel'),
          hideLabel: lt('hidePanel'),
        }}
        notice={kitFrame.notice}
      >
        <div className="grid gap-4 lg:grid-cols-[21rem_minmax(0,1fr)]">
          {/* Experiment controls. */}
          <div
            role="group"
            aria-labelledby="board-controls"
            className="flex flex-col gap-4 rounded-lg border border-border/70 bg-surface p-4"
          >
            <h2 id="board-controls" className="text-sm font-semibold">
              {t('studio.controls')}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={cn(
                  'inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold transition-colors duration-150',
                  state.on
                    ? 'bg-accent text-accent-contrast hover:bg-accent-hover'
                    : 'border border-border hover:bg-surface-muted',
                )}
                onClick={() => set({ on: !state.on })}
                aria-pressed={state.on}
                data-testid="board-power"
              >
                {state.on ? t('off') : t('on')}
              </button>
              <button
                type="button"
                onClick={() => setPaused(!paused)}
                className={chip(false)}
                data-testid="board-pause"
              >
                {paused ? (
                  <Play aria-hidden="true" size={16} />
                ) : (
                  <Pause aria-hidden="true" size={16} />
                )}
                {paused ? lt('run') : lt('pause')}
              </button>
            </div>
            <div role="group" aria-label={t('studio.speed')} className="flex flex-col gap-1.5">
              <span className="text-xs text-text-muted">{t('studio.speed')}</span>
              <div className="flex gap-1.5">
                {SPEEDS.map((s) => (
                  <button
                    key={s.v}
                    type="button"
                    aria-pressed={speed === s.v}
                    onClick={() => setSpeed(s.v)}
                    className={cn(chip(speed === s.v), 'font-num px-3')}
                    data-testid={`board-${s.key}`}
                  >
                    {t(`studio.${s.key}`)}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {three ? (
                <button
                  type="button"
                  aria-pressed={xray}
                  onClick={() => {
                    setXray(!xray);
                    setExplodeId(null);
                  }}
                  className={chip(xray)}
                  data-testid="board-xray"
                >
                  {t('studio.xray')}
                </button>
              ) : null}
              <button
                type="button"
                aria-pressed={charges}
                onClick={() => setCharges(!charges)}
                className={chip(charges)}
                data-testid="board-charges"
              >
                {t('studio.charges')}
              </button>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Select
                label={t('tool')}
                value={tool}
                options={[
                  { value: 'select', label: t('select') },
                  ...BOARD_KINDS.map((kd) => ({ value: kd, label: t(`kinds.${kd}`) })),
                  { value: 'jumper', label: t('jumperTool') },
                ]}
                onChange={setTool}
                testId="board-tool"
              />
              {three ? null : (
                <Select
                  label={t('look')}
                  value={look}
                  options={[
                    { value: 'scheme', label: t('looks.scheme') },
                    { value: 'real', label: t('looks.real') },
                  ]}
                  onChange={setLook}
                  testId="board-look"
                />
              )}
              <span className="pb-3 text-xs text-text-muted" data-testid="board-count">
                {t('count', {
                  n: state.elements.length,
                  max: BOARD_LIMITS.elements,
                  s: state.elements.filter(isSource).length,
                  smax: BOARD_LIMITS.sources,
                })}
              </span>
            </div>
            <p className="text-xs text-text-muted">
              {toolHint ?? (tool === 'select' ? t('hintSelect') : t('hintPlace'))}
            </p>
            {hidden === null ? (
              <div className="flex flex-col gap-2 border-t border-border/70 pt-4">
                <h3 className="text-sm font-semibold">{t('studio.experiment')}</h3>
                <p className="text-xs text-text-muted">{t('studio.experimentLead')}</p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    className={chip(false)}
                    onClick={() => {
                      const next = { elements: [], on: true, burnt: [] };
                      setState(next);
                      setFrame(fitFrame(next));
                      setDid({ toggle: false, vary: false });
                      select(null);
                    }}
                    data-testid="board-empty"
                  >
                    {t('studio.fromScratch')}
                  </button>
                  <button
                    type="button"
                    className={chip(false)}
                    onClick={() => {
                      const next = lampCircuit();
                      setState(next);
                      setFrame(fitFrame(next));
                      select(null);
                    }}
                    data-testid="board-ready"
                  >
                    {t('studio.ready')}
                  </button>
                  <button
                    type="button"
                    className={chip(false)}
                    onClick={() => {
                      const next = rcCircuit();
                      setState(next);
                      setFrame(fitFrame(next));
                      select(null);
                    }}
                    data-testid="board-rc"
                  >
                    {t('studio.rcReady')}
                  </button>
                </div>
                <StepList steps={steps} did={did} t={t} />
              </div>
            ) : null}
          </div>

          {/* Live analytics. */}
          <div
            role="group"
            aria-labelledby="board-analytics"
            className="flex min-w-0 flex-col gap-4 rounded-lg border border-border/70 bg-surface p-4"
          >
            <h2 id="board-analytics" className="text-sm font-semibold">
              {t('studio.analytics')}
            </h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" data-testid="board-values">
              <Readout label={t('value.Isrc')} testId="readout-I">
                {hideI ? '?' : show('I', u('A'))}
              </Readout>
              <Readout label={t('value.Usrc')} testId="readout-U">
                {hideU ? '?' : show('U', u('V'))}
              </Readout>
              <Readout label={t('value.R')} testId="readout-R">
                {/* An open circuit: the model's U / I is astronomically large. */}
                {(values.R ?? 0) > 1e9 && !conceal('R') ? '∞' : show('R', u('Ohm'))}
              </Readout>
              <Readout label={t('value.Pext')} testId="readout-P">
                {hideP ? '?' : show('P', u('W'))}
              </Readout>
              <Readout label={t('value.eta')} testId="readout-eta">
                {hideU ? '?' : show('eta', '%', 1)}
              </Readout>
            </div>
            {hidden === null ? (
              <>
                <div className="grid gap-4 xl:grid-cols-2">
                  <Scope
                    channels={[
                      {
                        id: 'source',
                        name: t('studio.scopeSource'),
                        I: run && values.I !== undefined ? Math.abs(values.I) : 0,
                        U: run && values.U !== undefined ? Math.abs(values.U) : 0,
                      },
                      ...probes.flatMap((id) => {
                        const e = state.elements.find((x) => x.id === id);
                        if (!e) return [];
                        const off = !run || state.burnt.includes(id);
                        return [
                          {
                            id,
                            name: label(e),
                            I: off ? 0 : Math.abs(run.I[id] ?? 0),
                            U: off ? 0 : Math.abs(voltage(run, e)),
                          },
                        ];
                      }),
                    ]}
                    onRemove={(id) => setProbes((p) => p.filter((x) => x !== id))}
                    speed={animSpeed}
                    t={t}
                    u={u}
                  />
                  {curve && lamp && knob ? (
                    <GameChart
                      title={t('studio.chartLamp', { R: label(knob) })}
                      xLabel={`R, ${u('Ohm')}`}
                      yLabel={`P, ${u('W')}`}
                      series={curve}
                      xMax={curve[curve.length - 1]!.x}
                      yMax={Math.max(ratedPower(lamp) * 1.6, ...curve.map((p) => p.y)) * 1.05}
                      marker={
                        run && !state.burnt.includes(lamp.id)
                          ? { x: knob.R ?? 10, y: Math.abs(powerOf(run, lamp)) }
                          : undefined
                      }
                      description={t('studio.chartLampText')}
                    />
                  ) : null}
                </div>
                <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                  {ohmEl && run && !state.burnt.includes(ohmEl.id) ? (
                    <OhmCard e={ohmEl} name={label(ohmEl)} run={run} t={t} u={u} />
                  ) : null}
                  <Explanation
                    state={state}
                    run={run}
                    values={values}
                    issues={issues}
                    t={t}
                    u={u}
                  />
                </div>
              </>
            ) : null}
          </div>
        </div>
        {hidden === null && src && r > 0 && Rext !== undefined && values.I !== undefined ? (
          <section className="grid gap-6 lg:grid-cols-2">
            <GameChart
              title={t('chartP')}
              xLabel={`R, ${u('Ohm')}`}
              yLabel={`P, ${u('W')}`}
              series={Array.from({ length: 121 }, (_, i) => {
                const R = (Math.max(4 * r, 1.5 * Rext) * i) / 120;
                return { x: R, y: (E * E * R) / (R + r) ** 2 };
              })}
              xMax={Math.max(4 * r, 1.5 * Rext)}
              yMax={((E * E) / (4 * r)) * 1.15}
              marker={{ x: Rext, y: (E * E * Rext) / (Rext + r) ** 2 }}
              description={t('chartPText')}
            />
            <GameChart
              title={t('chartU')}
              xLabel={`I, ${u('A')}`}
              yLabel={`U, ${u('V')}`}
              series={[
                { x: 0, y: E },
                { x: E / r, y: 0 },
              ]}
              xMax={(E / r) * 1.05}
              yMax={E * 1.15}
              marker={{ x: values.I, y: values.U ?? 0 }}
              description={t('chartUText')}
            />
          </section>
        ) : null}
        {kitFrame.after}
      </LabStage>
    </>
  );
}

/** How a school meter works inside and its range (the parts are shown when it is taken apart). */
function MeterInside({ e, t, u }: { e: BoardElement; t: BoardT; u: (x: string) => string }) {
  const amm = e.kind === 'ammeter';
  const spec = amm ? BOARD_AMMETER : BOARD_VOLTMETER;
  const range = spec.ranges[e.range ?? 1] ?? spec.ranges[0]!;
  const unit = u(amm ? 'A' : 'V');
  const ideal = e.ideal !== false;
  const R = amm
    ? ideal
      ? t('studio.meterIdealA')
      : `${fmtNum(R_AMMETER, 1)} ${u('Ohm')}`
    : ideal
      ? t('studio.meterIdealV')
      : `${fmtNum(R_VOLTMETER, 0)} ${u('Ohm')}`;
  return (
    <div className="flex flex-col gap-1.5 text-sm text-text-muted" data-testid="board-meter-inside">
      <p>{t(amm ? 'studio.ammeterInside' : 'studio.voltmeterInside')}</p>
      <p className="font-num text-text">
        {t('studio.meterRange', {
          max: `${fmtNum(range.max, 2)} ${unit}`,
          div: `${fmtNum(range.division, 2)} ${unit}`,
          R,
        })}
      </p>
    </div>
  );
}

function StepList({
  steps,
  did,
  t,
}: {
  steps: ExperimentSteps;
  did: { toggle: boolean; vary: boolean };
  t: BoardT;
}) {
  const all = [
    ['battery', steps.battery],
    ['resistor', steps.resistor],
    ['lamp', steps.lamp],
    ['switch', steps.switch],
    ['closed', steps.closed],
    ['lit', steps.lit],
    ['toggle', did.toggle],
    ['vary', did.vary],
  ] as const;
  return (
    <ol className="flex flex-col gap-1.5" data-testid="board-steps">
      {all.map(([key, done]) => (
        <li
          key={key}
          className={cn('flex items-start gap-2 text-sm', done ? 'text-text' : 'text-text-muted')}
          data-done={done || undefined}
        >
          {done ? (
            <Check aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-success" />
          ) : (
            <Circle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
          )}
          <span>
            {t(`steps.${key}`)}
            <span className="sr-only">{done ? ` — ${t('steps.done')}` : ''}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Ohm's law for one part with its live numbers from the model. */
function OhmCard({
  e,
  name,
  run,
  t,
  u,
}: {
  e: BoardElement;
  name: string;
  run: NonNullable<ReturnType<typeof runBoard>>;
  t: BoardT;
  u: (x: string) => string;
}) {
  const I = Math.abs(run.I[e.id] ?? 0);
  const U = Math.abs(voltage(run, e));
  const R = I > 1e-9 ? U / I : null;
  return (
    <div
      className="flex flex-col justify-center gap-2 rounded-md border border-border/70 bg-bg px-4 py-3 text-center"
      data-testid="board-ohm"
    >
      <p className="text-xs text-text-muted">{t('studio.ohm', { name })}</p>
      <p className="font-num text-lg text-success">{'I = U / R'}</p>
      <p className="font-num text-sm text-text">
        {R === null
          ? `I = 0 ${u('A')}`
          : `${fmtNum(I, 3)} ${u('A')} = ${fmtNum(U, 3)} ${u('V')} / ${fmtNum(R, 3)} ${u('Ohm')}`}
      </p>
    </div>
  );
}

/** Small values (a capacitor's milliamperes) keep two more decimals instead of showing 0. */
const fine = (x: number, digits = 3) =>
  fmtNum(x, x !== 0 && Math.abs(x) < 0.01 ? digits + 2 : digits);

/** A capacitor in words: charging, discharging or holding its charge (model numbers). */
function capacitorLines(
  state: BoardState,
  run: ReturnType<typeof runBoard> | null,
  t: BoardT,
  u: (x: string) => string,
): string[] {
  const cap = state.elements.find((e) => e.kind === 'capacitor');
  if (!cap || !state.on) return [];
  const U = Math.abs(cap.uc ?? 0);
  const I = Math.abs(run?.I[cap.id] ?? 0);
  const tr = capacitorTransient(state, cap.id);
  // Within 0,5 % of where it is going the capacitor counts as settled (charged or empty).
  const settled =
    !tr || Math.abs(tr.final - (cap.uc ?? 0)) < Math.max(0.005 * Math.abs(tr.final), 1e-3);
  if (I > 1e-6 && tr && !settled) {
    const charging = Math.abs(tr.final) > U;
    return [
      t(charging ? 'explain.capCharging' : 'explain.capDischarging', {
        U: fmtNum(U, 3),
        Uf: fmtNum(Math.abs(tr.final), 3),
        I: fine(I),
        tau: fmtNum(tr.tau, 3),
        u: u('A'),
        v: u('V'),
      }),
    ];
  }
  if (U > 1e-3)
    return [
      t('explain.capFull', {
        U: fmtNum(U, 3),
        q: fmtNum(capacitance(cap) * U * 1000, 3),
        v: u('V'),
      }),
    ];
  return [];
}

/** Inspector of a capacitor: its charge and energy, the time constant, «Разрядить». */
function CapacitorInside({
  e,
  state,
  t,
  onDischarge,
}: {
  e: BoardElement;
  state: BoardState;
  t: BoardT;
  onDischarge: () => void;
}) {
  const U = e.uc ?? 0;
  const C = capacitance(e);
  const tr = state.on ? capacitorTransient(state, e.id) : null;
  return (
    <div className="flex flex-col gap-2" data-testid="board-cap">
      <p className="text-sm text-text-muted">
        {t('studio.capInfo', {
          q: fmtNum(C * Math.abs(U) * 1000, 3),
          W: fmtNum((C * U * U * 1000) / 2, 3),
        })}
      </p>
      <p className="text-sm text-text-muted">
        {tr && tr.tau > 0
          ? t('studio.capTau', { tau: fmtNum(tr.tau, 3), U: fmtNum(Math.abs(tr.final), 3) })
          : t('studio.capNoPath')}
      </p>
      {Math.abs(U) > 1e-6 ? (
        <button
          type="button"
          onClick={onDischarge}
          className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full border border-border px-4 text-sm text-text transition-colors duration-150 hover:bg-surface-muted"
          data-testid="board-discharge"
        >
          {t('studio.discharge')}
        </button>
      ) : null}
    </div>
  );
}

/** What happens in the circuit, in words, with the model's numbers. */
function Explanation({
  state,
  run,
  values,
  issues,
  t,
  u,
}: {
  state: BoardState;
  run: ReturnType<typeof runBoard> | null;
  values: Record<string, number>;
  issues: Issue[];
  t: BoardT;
  u: (x: string) => string;
}) {
  const src = state.elements.find(isSource);
  const lines: string[] = [];
  const caps = capacitorLines(state, run, t, u);
  if (!src) lines.push(...(caps.length ? caps : [t('explain.noSource')]));
  else if (!state.on) lines.push(t('explain.off'));
  else if (issues.some((i) => i.kind === 'impossible')) lines.push(t('explain.impossible'));
  else if (caps.length && (!run || values.I === undefined || Math.abs(values.I) < 1e-9))
    lines.push(...caps);
  else if (!run || values.I === undefined || Math.abs(values.I) < 1e-9) {
    lines.push(t('explain.open'));
    if (state.elements.some((e) => e.kind === 'switch' && e.closed === false))
      lines.push(t('explain.openSwitch'));
  } else {
    lines.push(
      t('explain.closed', {
        E: fmtNum(src.emf ?? 4.5, 3),
        I: fine(Math.abs(values.I)),
        u: u('A'),
        v: u('V'),
      }),
    );
    lines.push(t('explain.series'));
    lines.push(...caps);
    for (const lamp of state.elements.filter((e) => e.kind === 'lamp')) {
      if (state.burnt.includes(lamp.id)) {
        lines.push(t('explain.burnt'));
        continue;
      }
      const P = Math.abs(powerOf(run, lamp));
      const pct = (100 * P) / ratedPower(lamp);
      lines.push(
        t(pct >= 95 ? 'explain.lampFull' : pct >= 40 ? 'explain.lampBright' : 'explain.lampDim', {
          U: fmtNum(Math.abs(voltage(run, lamp)), 3),
          P: fmtNum(P, 3),
          pct: fmtNum(pct, 0),
        }),
      );
      break;
    }
    if (state.elements.some((e) => e.kind === 'resistor' || e.kind === 'rheostat'))
      lines.push(t('explain.resistor'));
    lines.push(t('explain.charges'));
  }
  return (
    <div className="flex flex-col gap-2" data-testid="board-explain">
      <h3 className="text-sm font-semibold">{t('studio.explainTitle')}</h3>
      {lines.map((l, i) => (
        <p key={i} className="text-sm text-text-muted">
          {l}
        </p>
      ))}
    </div>
  );
}

interface ScopeChannel {
  id: string;
  name: string;
  /** Current and voltage of the channel now, from the board model (0 when off or burnt). */
  I: number;
  U: number;
}
type ScopeSample = { x: number; I: number; U: number };
const SCOPE_TONES = ['info', 'success'] as const;

/**
 * Oscilloscope of the experiment (owner's request 14.12.2026): the current or the voltage of the
 * source and of up to two chosen parts over the time of the experiment; slow motion stretches
 * time. The board is a DC model, so the lines are steady and jump when the student closes the
 * switch, moves the rheostat or a part burns out. Values are the model's, sampled every 0,1 s.
 */
function Scope({
  channels,
  onRemove,
  speed,
  t,
  u,
}: {
  channels: ScopeChannel[];
  onRemove: (id: string) => void;
  speed: number;
  t: BoardT;
  u: (x: string) => string;
}) {
  const [q, setQ] = useState<'I' | 'U'>('I');
  const [log, setLog] = useState<Record<string, ScopeSample[]>>({});
  const now = useRef(channels);
  useEffect(() => {
    now.current = channels;
  }, [channels]);
  const clock = useRef(0);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const tick = (ms: number) => {
      const dt = Math.min(0.1, (ms - last) / 1000) * speed;
      last = ms;
      clock.current += dt;
      acc += dt;
      if (acc >= 0.1) {
        acc = 0;
        const x = clock.current;
        setLog((old) => {
          const next: Record<string, ScopeSample[]> = {};
          for (const c of now.current) {
            const kept = (old[c.id] ?? []).filter((p) => p.x > x - LOG_SPAN);
            next[c.id] = [...kept, { x, I: c.I, U: c.U }];
          }
          return next;
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [speed]);
  const latest = Math.max(0, ...Object.values(log).map((l) => l[l.length - 1]?.x ?? 0));
  const t0 = Math.max(0, latest - LOG_SPAN);
  const line = (c: ScopeChannel) => {
    const pts = (log[c.id] ?? []).map((p) => ({ x: p.x - t0, y: p[q] }));
    return pts.length > 1
      ? pts
      : [
          { x: 0, y: c[q] },
          { x: 0.01, y: c[q] },
        ];
  };
  const unit = u(q === 'I' ? 'A' : 'V');
  const lines = channels.map(line);
  const top = Math.max(q === 'I' ? 0.1 : 1, ...lines.flat().map((p) => p.y)) * 1.2;
  const [main, ...rest] = channels;
  return (
    <div className="flex flex-col gap-3 xl:col-span-2" data-testid="board-scope">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{t('studio.scope')}</span>
        <div className="ml-auto inline-flex rounded-full border border-border bg-surface p-0.5">
          {(['I', 'U'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={q === v}
              onClick={() => setQ(v)}
              className={cn(
                'min-h-9 min-w-11 rounded-full px-3 text-sm font-semibold transition-colors duration-150',
                q === v ? 'bg-ink text-ink-text' : 'text-text-muted hover:text-text',
              )}
              data-testid={`scope-${v}`}
            >
              {v === 'I' ? t('studio.scopeI') : t('studio.scopeU')}
            </button>
          ))}
        </div>
      </div>
      <ul
        className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2"
        data-testid="scope-channels"
      >
        {channels.map((c, i) => (
          <li
            key={c.id}
            className="flex items-start justify-between gap-2 rounded-md border border-border/70 bg-surface px-2.5 py-2"
            data-channel={c.id}
          >
            <span className="min-w-0">
              <span
                className={cn(
                  'block truncate text-xs font-medium',
                  i === 0 ? 'text-accent' : i === 1 ? 'text-info' : 'text-success',
                )}
              >
                {c.name}
              </span>
              <span className="font-num block text-sm">{`I ${fmtNum(c.I, 3)} ${u('A')}`}</span>
              <span className="font-num block text-sm">{`U ${fmtNum(c.U, 2)} ${u('V')}`}</span>
            </span>
            {i > 0 ? (
              <button
                type="button"
                onClick={() => onRemove(c.id)}
                aria-label={t('studio.probeRemoveNamed', { name: c.name })}
                className="-m-1 grid size-9 shrink-0 place-items-center rounded-full text-text-muted hover:bg-surface-muted hover:text-text"
              >
                <X aria-hidden="true" size={16} />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <GameChart
        title={t(q === 'I' ? 'studio.scopeTitleI' : 'studio.scopeTitleU')}
        xLabel={`t, ${u('s')}`}
        yLabel={`${q}, ${unit}`}
        series={lines[0]!}
        label={main!.name}
        more={rest.map((c, i) => ({
          points: lines[i + 1]!,
          tone: SCOPE_TONES[i]!,
          label: c.name,
        }))}
        xMax={LOG_SPAN}
        yMax={top}
        description={t('studio.scopeText')}
      />
      {channels.length === 1 ? (
        <p className="text-sm text-text-muted">{t('studio.scopeHint')}</p>
      ) : null}
    </div>
  );
}
