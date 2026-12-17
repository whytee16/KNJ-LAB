'use client';

import { readInstrument } from '@knj/lab-kit';
import {
  BOARD_AMMETER,
  BOARD_GX,
  BOARD_GY,
  BOARD_VOLTMETER,
  isJumper,
  LED_VF,
  meterValue,
  nodeA,
  nodeB,
  type BoardElement,
  type BoardKind,
  type BoardRun,
  type BoardState,
} from '@knj/physics';
import { fmtNum, useMeasuredWidth } from '@knj/ui/game';
import type { useTranslations } from 'next-intl';
import { glowOf, LED_COLOR } from './board-geometry';
import { Select } from './geometry/shared';
import { NumField } from './num-field';

export type BoardT = ReturnType<typeof useTranslations<'labs.kit.board'>>;

/** Ф-30 «Свободная плата»: the flat board with school symbols and the shared part fields. */

export function ElementFields({
  e,
  patch,
  t,
  u,
}: {
  e: BoardElement;
  patch: (p: Partial<BoardElement>) => void;
  t: BoardT;
  u: (x: string) => string;
}) {
  const num = (
    key: keyof BoardElement,
    unit: string,
    min: number,
    max: number,
    value: number,
    scale = 1,
  ) => (
    <NumField
      key={key}
      label={t(`field.${key}` as 'field.R')}
      unit={unit}
      value={Math.round(value * scale * 1e6) / 1e6}
      min={min}
      max={max}
      allowEmpty={false}
      onChange={(v) => v !== undefined && patch({ [key]: v / scale })}
      testId={`board-f-${key}`}
    />
  );
  const range = (ranges: { max: number }[], unit: string) => (
    <Select
      label={t('field.range')}
      value={String(e.range ?? 1)}
      options={ranges.map((x, i) => ({ value: String(i), label: `${fmtNum(x.max, 2)} ${unit}` }))}
      onChange={(v) => patch({ range: Number(v) })}
      testId="board-f-range"
    />
  );
  const ideal = (
    <Select
      label={t('field.ideal')}
      value={e.ideal === false ? 'real' : 'ideal'}
      options={[
        { value: 'ideal', label: t('ideal') },
        { value: 'real', label: e.kind === 'ammeter' ? t('realA') : t('realV') },
      ]}
      onChange={(v) => patch({ ideal: v === 'ideal' })}
      testId="board-f-ideal"
    />
  );
  return (
    <div className="flex flex-wrap items-end gap-2">
      {e.kind === 'battery' ? (
        <>
          {num('emf', u('V'), 0, 250, e.emf ?? 4.5)}
          {num('r', u('Ohm'), 0, 100, e.r ?? 0)}
        </>
      ) : null}
      {e.kind === 'resistor' ? (
        <>
          {num('R', u('Ohm'), 0.1, 1e6, e.R ?? 10)}
          <NumField
            label={t('field.pmax')}
            unit={u('W')}
            value={e.pmax}
            min={0.25}
            max={1e4}
            onChange={(pmax) => patch({ pmax })}
            testId="board-f-pmax"
          />
        </>
      ) : null}
      {e.kind === 'rheostat' ? (
        <>
          {num('R', u('Ohm'), 1, 1000, e.R ?? 20)}
          {num('pos', '%', 0, 100, e.pos ?? 0.5, 100)}
        </>
      ) : null}
      {e.kind === 'lamp' ? (
        <>
          {num('un', u('V'), 0.5, 1000, e.un ?? 3.5)}
          {num('in', u('A'), 0.01, 100, e.in ?? 0.28)}
        </>
      ) : null}
      {e.kind === 'heater' ? (
        <>
          {num('un', u('V'), 0.5, 1000, e.un ?? 12)}
          {num('pn', u('W'), 1, 1e5, e.pn ?? 24)}
        </>
      ) : null}
      {e.kind === 'fuse' ? num('imax', u('A'), 0.5, 10, e.imax ?? 2) : null}
      {e.kind === 'switch' ? (
        <Select
          label={t('field.closed')}
          value={e.closed === false ? 'open' : 'closed'}
          options={[
            { value: 'closed', label: t('closed') },
            { value: 'open', label: t('open') },
          ]}
          onChange={(v) => patch({ closed: v === 'closed' })}
          testId="board-f-closed"
        />
      ) : null}
      {e.kind === 'led' ? (
        <Select
          label={t('field.color')}
          value={e.color ?? 'red'}
          options={(['red', 'green', 'blue'] as const).map((c) => ({
            value: c,
            label: t(`colors.${c}`, { u: fmtNum(LED_VF[c], 2) }),
          }))}
          onChange={(color) => patch({ color })}
          testId="board-f-color"
        />
      ) : null}
      {e.kind === 'ammeter' ? (
        <>
          {range(BOARD_AMMETER.ranges, u('A'))}
          {ideal}
        </>
      ) : null}
      {e.kind === 'voltmeter' ? (
        <>
          {range(BOARD_VOLTMETER.ranges, u('V'))}
          {ideal}
        </>
      ) : null}
      {e.kind === 'wire' ? (
        <>
          <Select
            label={t('field.material')}
            value={e.material ?? 'ideal'}
            options={(['ideal', 'copper', 'aluminium', 'nickelin', 'nichrome'] as const).map(
              (m) => ({
                value: m,
                label: t(`materials.${m}`),
              }),
            )}
            onChange={(material) => patch({ material })}
            testId="board-f-material"
          />
          {e.material && e.material !== 'ideal' ? (
            <>
              {num('l', u('m'), 0.01, 1000, e.l ?? 1)}
              {num('S', 'мм²', 0.01, 100, e.S ?? 1)}
            </>
          ) : null}
        </>
      ) : null}
      {e.kind === 'capacitor' ? num('C', 'мкФ', 0.001, 1e6, e.C ?? 1e-4, 1e6) : null}
    </div>
  );
}

// ---------- the board

export function Board({
  state,
  run,
  tool,
  selected,
  onSelect,
  onPlace,
  label,
  hideI,
  hideU,
  sceneLabel,
  burntText,
  look,
  jumperFrom = null,
  onNode,
  onPress,
}: {
  state: BoardState;
  run: BoardRun | null;
  tool: 'select' | 'jumper' | BoardKind;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onPlace: (x: number, y: number, dir: 'h' | 'v') => void;
  /** Jumper tool: the terminal where the new jumper starts, and a tap on a terminal. */
  jumperFrom?: { x: number; y: number } | null;
  onNode?: (x: number, y: number) => void;
  /** A push button held down on the board and let go. */
  onPress?: (id: string, down: boolean) => void;
  label: (e: BoardElement) => string;
  hideI: boolean;
  hideU: boolean;
  sceneLabel: string;
  burntText: string;
  look: 'scheme' | 'real';
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const cell = Math.min(110, (W - 96) / (BOARD_GX - 1));
  const ox = (W - cell * (BOARD_GX - 1)) / 2;
  const oy = 42;
  const H = oy * 2 + cell * (BOARD_GY - 1);
  const P = (x: number, y: number) => [ox + x * cell, oy + (BOARD_GY - 1 - y) * cell] as const;
  const taken = new Set(
    state.elements.filter((e) => !isJumper(e)).map((e) => `${e.x},${e.y},${e.dir}`),
  );
  const slots: { x: number; y: number; dir: 'h' | 'v' }[] = [];
  for (let x = 0; x < BOARD_GX; x++)
    for (let y = 0; y < BOARD_GY; y++) {
      if (x < BOARD_GX - 1 && !taken.has(`${x},${y},h`)) slots.push({ x, y, dir: 'h' });
      if (y < BOARD_GY - 1 && !taken.has(`${x},${y},v`)) slots.push({ x, y, dir: 'v' });
    }
  const used = new Set<string>();
  for (const e of state.elements) {
    used.add(nodeA(e));
    used.add(nodeB(e));
  }
  const edges = state.elements.filter((e) => !isJumper(e));
  const jumpers = state.elements.filter(isJumper);

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-manipulation"
        role="img"
        aria-label={sceneLabel}
        data-testid="board-scene"
        data-look={look}
      >
        {look === 'real' ? (
          <rect
            x={ox - cell * 0.35}
            y={oy - cell * 0.3}
            width={cell * (BOARD_GX - 1) + cell * 0.7}
            height={cell * (BOARD_GY - 1) + cell * 0.6}
            rx={10}
            className="fill-success/10 stroke-success/40"
          />
        ) : null}
        {Array.from({ length: BOARD_GX * BOARD_GY }, (_, i) => {
          const x = i % BOARD_GX;
          const y = Math.floor(i / BOARD_GX);
          const [px, py] = P(x, y);
          return (
            <circle
              key={i}
              cx={px}
              cy={py}
              r={used.has(`${x},${y}`) ? 3 : 1.6}
              className={used.has(`${x},${y}`) ? 'fill-text' : 'fill-text-muted'}
            />
          );
        })}
        {tool !== 'select' && tool !== 'jumper'
          ? slots.map((s) => {
              const [x1, y1] = P(s.x, s.y);
              const [x2, y2] = s.dir === 'h' ? P(s.x + 1, s.y) : P(s.x, s.y + 1);
              return (
                <g
                  key={`${s.x},${s.y},${s.dir}`}
                  onClick={() => onPlace(s.x, s.y, s.dir)}
                  className="cursor-pointer"
                  data-testid={`slot-${s.x}-${s.y}-${s.dir}`}
                >
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    className="stroke-border"
                    strokeDasharray="3 5"
                  />
                  <Hit x1={x1} y1={y1} x2={x2} y2={y2} w={22} />
                </g>
              );
            })
          : null}
        {edges.map((e) => {
          const [x1, y1] = P(e.x, e.y);
          const [x2, y2] = e.dir === 'h' ? P(e.x + 1, e.y) : P(e.x, e.y + 1);
          const burnt = state.burnt.includes(e.id);
          const I = run && !burnt ? (run.I[e.id] ?? 0) : 0;
          return (
            <g
              key={e.id}
              // A button is held to press it, so a tap on it never deselects it.
              onClick={() => onSelect(e.kind !== 'button' && e.id === selected ? null : e.id)}
              onPointerDown={
                e.kind === 'button' && onPress
                  ? () => {
                      onPress(e.id, true);
                      const up = () => {
                        onPress(e.id, false);
                        window.removeEventListener('pointerup', up);
                        window.removeEventListener('pointercancel', up);
                      };
                      window.addEventListener('pointerup', up);
                      window.addEventListener('pointercancel', up);
                    }
                  : undefined
              }
              className="cursor-pointer"
              data-testid={`el-${e.id}`}
              data-kind={e.kind}
              data-burnt={burnt || undefined}
            >
              <Hit
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                // Tall parts (a button's cap moves when pressed, an LED's arrows) get a wider target.
                w={e.kind === 'button' || e.kind === 'led' ? Math.max(24, cell * 0.6) : 24}
              />
              {look === 'real' ? (
                <Real
                  e={e}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  L={cell}
                  selected={e.id === selected}
                  burnt={burnt}
                  glow={glowOf(e, run, burnt)}
                  needle={needleOf(e, run, burnt, hideI, hideU)}
                />
              ) : (
                <Symbol
                  e={e}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  L={cell}
                  selected={e.id === selected}
                  burnt={burnt}
                  glow={glowOf(e, run, burnt)}
                />
              )}
              {/* No charge crosses a capacitor: it only gathers on the plates. */}
              {Math.abs(I) > 1e-6 && e.kind !== 'capacitor' ? (
                <Flow x1={x1} y1={y1} x2={x2} y2={y2} I={I} />
              ) : null}
              <text
                // Captions go outwards on the edges of the board, so neighbours do not overlap.
                x={(x1 + x2) / 2 + (e.dir === 'h' ? 0 : e.x === 0 ? -cell * 0.18 : cell * 0.18)}
                y={(y1 + y2) / 2 + (e.dir === 'h' ? (e.y === 0 ? cell * 0.32 : -cell * 0.2) : 4)}
                textAnchor={e.dir === 'h' ? 'middle' : e.x === 0 ? 'end' : 'start'}
                className={`${cell < 70 ? 'text-[9px]' : 'text-[11px]'} ${burnt ? 'fill-danger' : 'fill-text'}`}
              >
                {e.kind === 'wire' && (e.material ?? 'ideal') === 'ideal'
                  ? ''
                  : burnt
                    ? burntText
                    : e.kind === 'capacitor'
                      ? // Its voltage on a second line, clear of the neighbouring column.
                        caption(e, run, label(e), hideI, hideU)
                          .split(' · ')
                          .map((line, k) => (
                            <tspan
                              key={k}
                              x={
                                (x1 + x2) / 2 +
                                (e.dir === 'h' ? 0 : e.x === 0 ? -cell * 0.18 : cell * 0.18)
                              }
                              dy={k === 0 ? (e.dir === 'v' ? '-0.4em' : 0) : '1.2em'}
                            >
                              {line}
                            </tspan>
                          ))
                      : caption(e, run, label(e), hideI, hideU)}
              </text>
            </g>
          );
        })}
        {jumpers.map((e) => {
          const [x1, y1] = P(e.x, e.y);
          const [x2, y2] = P(e.x2, e.y2);
          const d = jumperD(x1, y1, x2, y2, cell);
          const burnt = state.burnt.includes(e.id);
          const I = run && !burnt ? (run.I[e.id] ?? 0) : 0;
          const sel = e.id === selected;
          const tone = burnt
            ? 'stroke-danger'
            : sel
              ? 'stroke-accent'
              : look === 'real'
                ? 'stroke-danger'
                : 'stroke-text';
          return (
            <g
              key={e.id}
              onClick={() => onSelect(sel ? null : e.id)}
              className="cursor-pointer"
              data-testid={`el-${e.id}`}
              data-kind={e.kind}
              data-jumper=""
              data-burnt={burnt || undefined}
            >
              <path d={d} fill="none" stroke="transparent" strokeWidth={20} />
              <path
                d={d}
                fill="none"
                className={tone}
                strokeWidth={look === 'real' ? (sel ? 4.5 : 3.5) : sel ? 2.4 : 1.8}
                strokeLinecap="round"
              />
              {[
                [x1, y1],
                [x2, y2],
              ].map(([cx, cy], k) => (
                <circle key={k} cx={cx} cy={cy} r={look === 'real' ? 4 : 3} className="fill-text" />
              ))}
              {Math.abs(I) > 1e-6 ? <Flow d={d} I={I} /> : null}
            </g>
          );
        })}
        {tool === 'jumper' && onNode
          ? Array.from({ length: BOARD_GX * BOARD_GY }, (_, i) => {
              const x = i % BOARD_GX;
              const y = Math.floor(i / BOARD_GX);
              const [px, py] = P(x, y);
              const from = jumperFrom?.x === x && jumperFrom.y === y;
              return (
                <g
                  key={`n${i}`}
                  onClick={() => onNode(x, y)}
                  className="cursor-pointer"
                  data-testid={`node-${x}-${y}`}
                  data-from={from || undefined}
                >
                  <circle cx={px} cy={py} r={14} fill="transparent" />
                  <circle
                    cx={px}
                    cy={py}
                    r={from ? 8 : 6}
                    className={from ? 'fill-accent/25 stroke-accent' : 'fill-none stroke-accent/60'}
                    strokeWidth={from ? 2.4 : 1.4}
                    strokeDasharray={from ? undefined : '2 3'}
                  />
                </g>
              );
            })
          : null}
      </svg>
    </div>
  );
}

/**
 * A jumper on the flat board: a quadratic arch from terminal 1 to terminal 2, bent sideways so
 * it does not hide the parts on the edges it runs along.
 */
function jumperD(x1: number, y1: number, x2: number, y2: number, cell: number): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const k = Math.max(cell * 0.28, len * 0.18);
  const cx = (x1 + x2) / 2 - (dy / len) * k;
  const cy = (y1 + y2) / 2 + (dx / len) * k;
  return `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
}

/** A transparent tap target around an edge (a bare line has an empty box). */
function Hit({ x1, y1, x2, y2, w }: { x1: number; y1: number; x2: number; y2: number; w: number }) {
  return (
    <rect
      x={Math.min(x1, x2) - (x1 === x2 ? w / 2 : 0)}
      y={Math.min(y1, y2) - (y1 === y2 ? w / 2 : 0)}
      width={Math.abs(x2 - x1) || w}
      height={Math.abs(y2 - y1) || w}
      fill="transparent"
    />
  );
}

export function caption(
  e: BoardElement,
  run: BoardRun | null,
  name: string,
  hideI: boolean,
  hideU: boolean,
): string {
  const f = (x: number) => fmtNum(x, 3);
  switch (e.kind) {
    case 'battery':
      return `ε ${f(e.emf ?? 4.5)} В${(e.r ?? 0) > 0 ? `, r ${f(e.r!)}` : ''}`;
    case 'resistor':
      return `${name} ${f(e.R ?? 10)} Ом`;
    case 'rheostat':
      return `${name} ${f((e.R ?? 20) * (e.pos ?? 0.5))} Ом`;
    case 'lamp':
      return `${name} ${f(e.un ?? 3.5)} В ${f(e.in ?? 0.28)} А`;
    case 'heater':
      return `${name} ${f(e.pn ?? 24)} Вт`;
    case 'fuse':
      return `${f(e.imax ?? 2)} А`;
    case 'switch':
      return e.closed === false ? 'K ⌐' : 'K';
    case 'capacitor': {
      const U = Math.abs(e.uc ?? 0);
      return `${name} ${f((e.C ?? 1e-4) * 1e6)} мкФ${U > 1e-3 ? ` · ${f(U)} В` : ''}`;
    }
    case 'led':
    case 'button':
      return name;
    case 'wire':
      return `${f(((e.material === 'copper' ? 0.017 : e.material === 'aluminium' ? 0.028 : e.material === 'nickelin' ? 0.42 : 1.1) * (e.l ?? 1)) / (e.S ?? 1))} Ом`;
    case 'ammeter':
    case 'voltmeter': {
      if ((e.kind === 'ammeter' && hideI) || (e.kind === 'voltmeter' && hideU)) return '?';
      if (!run) return e.kind === 'ammeter' ? 'A' : 'V';
      const spec = e.kind === 'ammeter' ? BOARD_AMMETER : BOARD_VOLTMETER;
      const rd = readInstrument(spec, meterValue(run, e), e.range ?? 1);
      if (rd.overflow) return 'OL';
      if (rd.reversed) return '←0';
      return `${fmtNum(rd.shown, 3)} ${e.kind === 'ammeter' ? 'А' : 'В'}`;
    }
  }
}

/** Charges moving along an element: speed ∝ current, from «+» to «−». */
function Flow(
  props: ({ x1: number; y1: number; x2: number; y2: number } | { d: string }) & { I: number },
) {
  const { I } = props;
  const dur = Math.max(0.15, Math.min(4, 1.2 / Math.abs(I)));
  const anim = (
    <animate
      attributeName="stroke-dashoffset"
      from="0"
      to={I > 0 ? '-14.1' : '14.1'}
      dur={`${dur}s`}
      repeatCount="indefinite"
    />
  );
  const look = {
    className: 'stroke-warning',
    strokeWidth: 3,
    strokeLinecap: 'round' as const,
    strokeDasharray: '0.1 14',
    pointerEvents: 'none' as const,
    'data-flow': true,
  };
  return 'd' in props ? (
    <path d={props.d} fill="none" {...look}>
      {anim}
    </path>
  ) : (
    <line x1={props.x1} y1={props.y1} x2={props.x2} y2={props.y2} {...look}>
      {anim}
    </line>
  );
}

/** School (ГОСТ-style) symbol of an element along its edge. */
function Symbol({
  e,
  x1,
  y1,
  x2,
  y2,
  L,
  selected,
  burnt,
  glow,
}: {
  e: BoardElement;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  L: number;
  selected: boolean;
  burnt: boolean;
  glow: number;
}) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const h = L / 2;
  const tone = burnt ? 'stroke-danger' : selected ? 'stroke-accent' : 'stroke-text';
  const sw = selected ? 2.4 : 1.8;
  const lead = (gap: number) => (
    <>
      <line x1={-h} y1={0} x2={-gap} y2={0} className={tone} strokeWidth={sw} />
      <line x1={gap} y1={0} x2={h} y2={0} className={tone} strokeWidth={sw} />
    </>
  );
  // «+» at a (local −h) unless rev.
  const plus = e.rev ? 1 : -1;
  let body: React.ReactNode;
  switch (e.kind) {
    case 'wire':
      body =
        (e.material ?? 'ideal') === 'ideal' ? (
          <line x1={-h} y1={0} x2={h} y2={0} className={tone} strokeWidth={sw} />
        ) : (
          <>
            {lead(L * 0.22)}
            <path
              d={`M ${-L * 0.22} 0 ${Array.from({ length: 6 }, (_, i) => `L ${-L * 0.22 + ((i + 0.5) * L * 0.44) / 6} ${i % 2 ? 5 : -5}`).join(' ')} L ${L * 0.22} 0`}
              fill="none"
              className={tone}
              strokeWidth={sw}
            />
          </>
        );
      break;
    case 'resistor':
    case 'rheostat':
    case 'heater':
      body = (
        <>
          {lead(L * 0.22)}
          <rect
            x={-L * 0.22}
            y={-L * 0.07}
            width={L * 0.44}
            height={L * 0.14}
            fill="var(--bg, transparent)"
            className={`${tone} ${e.kind === 'heater' && glow > 0 ? 'fill-danger/30' : ''}`}
            strokeWidth={sw}
            fillOpacity={e.kind === 'heater' ? glow : 1}
          />
          {e.kind === 'rheostat' ? (
            <line
              x1={-L * 0.2}
              y1={L * 0.14}
              x2={L * 0.2}
              y2={-L * 0.14}
              className={tone}
              strokeWidth={1.4}
            />
          ) : null}
        </>
      );
      break;
    case 'lamp':
      body = (
        <>
          {lead(L * 0.14)}
          <circle r={L * 0.2} className="fill-warning" opacity={0.15 + 0.8 * glow} />
          <circle r={L * 0.14} fill="none" className={tone} strokeWidth={sw} />
          <line
            x1={-L * 0.1}
            y1={-L * 0.1}
            x2={L * 0.1}
            y2={L * 0.1}
            className={tone}
            strokeWidth={sw}
          />
          <line
            x1={-L * 0.1}
            y1={L * 0.1}
            x2={L * 0.1}
            y2={-L * 0.1}
            className={tone}
            strokeWidth={sw}
          />
        </>
      );
      break;
    case 'battery':
      body = (
        <>
          {lead(L * 0.05)}
          <line
            x1={plus * L * 0.05}
            y1={-L * 0.16}
            x2={plus * L * 0.05}
            y2={L * 0.16}
            className={tone}
            strokeWidth={1.6}
          />
          <line
            x1={-plus * L * 0.05}
            y1={-L * 0.08}
            x2={-plus * L * 0.05}
            y2={L * 0.08}
            className={tone}
            strokeWidth={4}
          />
          <text
            x={plus * L * 0.14}
            y={-L * 0.12}
            textAnchor="middle"
            className="fill-text text-[11px]"
            transform={`rotate(${-ang} ${plus * L * 0.14} ${-L * 0.12})`}
          >
            +
          </text>
        </>
      );
      break;
    case 'capacitor': {
      // Signs on the plates while it holds a charge: «+» at the higher potential.
      const uc = e.uc ?? 0;
      const p = uc >= 0 ? -1 : 1;
      body = (
        <>
          {lead(L * 0.04)}
          <line
            x1={-L * 0.04}
            y1={-L * 0.13}
            x2={-L * 0.04}
            y2={L * 0.13}
            className={tone}
            strokeWidth={2}
          />
          <line
            x1={L * 0.04}
            y1={-L * 0.13}
            x2={L * 0.04}
            y2={L * 0.13}
            className={tone}
            strokeWidth={2}
          />
          {Math.abs(uc) > 1e-3
            ? ([p, -p] as const).map((sx, i) => (
                <text
                  key={i}
                  x={sx * L * 0.1}
                  y={-L * 0.15}
                  textAnchor="middle"
                  className={`${i === 0 ? 'fill-danger' : 'fill-info'} text-[11px] font-semibold`}
                  transform={`rotate(${-ang} ${sx * L * 0.1} ${-L * 0.15})`}
                  data-charge={i === 0 ? '+' : '-'}
                >
                  {i === 0 ? '+' : '−'}
                </text>
              ))
            : null}
        </>
      );
      break;
    }
    case 'switch':
      body = (
        <>
          {lead(L * 0.16)}
          <circle cx={-L * 0.16} r={2.5} className="fill-text" />
          <circle cx={L * 0.16} r={2.5} className="fill-text" />
          <line
            x1={-L * 0.16}
            y1={0}
            x2={e.closed === false ? L * 0.12 : L * 0.16}
            y2={e.closed === false ? -L * 0.16 : 0}
            className={tone}
            strokeWidth={sw}
          />
        </>
      );
      break;
    case 'led': {
      // Triangle points along the forward current (anode → cathode), bar at the cathode.
      const d = e.rev ? -1 : 1;
      const k = L * 0.11;
      const c = LED_COLOR[e.color ?? 'red'];
      body = (
        <>
          {lead(k)}
          <path
            d={`M ${-d * k} ${-k} L ${-d * k} ${k} L ${d * k} 0 Z`}
            className={tone}
            strokeWidth={sw}
            fill={glow > 0.02 ? c : 'none'}
            fillOpacity={0.3 + 0.7 * glow}
          />
          <line x1={d * k} y1={-k} x2={d * k} y2={k} className={tone} strokeWidth={sw} />
          {[-0.2, 0.25].map((x, i) => (
            <g
              key={i}
              className={glow > 0.02 ? undefined : tone}
              stroke={glow > 0.02 ? c : undefined}
            >
              <line
                x1={x * L * 0.5}
                y1={-k * 1.1}
                x2={x * L * 0.5 + k * 0.6}
                y2={-k * 1.9}
                strokeWidth={1.2}
              />
              <path
                d={`M ${x * L * 0.5 + k * 0.6} ${-k * 1.9} l ${-k * 0.35} ${k * 0.05} M ${x * L * 0.5 + k * 0.6} ${-k * 1.9} l ${-k * 0.05} ${k * 0.35}`}
                strokeWidth={1.2}
                fill="none"
              />
            </g>
          ))}
        </>
      );
      break;
    }
    case 'button': {
      const y = e.closed ? 0 : -L * 0.1;
      body = (
        <>
          {lead(L * 0.16)}
          <circle cx={-L * 0.16} r={2.5} className="fill-text" />
          <circle cx={L * 0.16} r={2.5} className="fill-text" />
          <line x1={-L * 0.19} y1={y} x2={L * 0.19} y2={y} className={tone} strokeWidth={sw} />
          <line x1={0} y1={y} x2={0} y2={y - L * 0.14} className={tone} strokeWidth={sw} />
          <line
            x1={-L * 0.06}
            y1={y - L * 0.14}
            x2={L * 0.06}
            y2={y - L * 0.14}
            className={tone}
            strokeWidth={sw}
          />
        </>
      );
      break;
    }
    case 'fuse':
      body = (
        <>
          {lead(L * 0.16)}
          <rect
            x={-L * 0.16}
            y={-L * 0.06}
            width={L * 0.32}
            height={L * 0.12}
            fill="none"
            className={tone}
            strokeWidth={sw}
          />
          <line x1={-L * 0.16} y1={0} x2={L * 0.16} y2={0} className={tone} strokeWidth={1} />
        </>
      );
      break;
    case 'ammeter':
    case 'voltmeter':
      body = (
        <>
          {lead(L * 0.14)}
          <circle r={L * 0.14} className={`${tone} fill-surface`} strokeWidth={sw} />
          <text
            y={4}
            textAnchor="middle"
            className="fill-text text-xs font-semibold"
            transform={`rotate(${-ang})`}
          >
            {e.kind === 'ammeter' ? 'A' : 'V'}
          </text>
          <text
            x={plus * L * 0.2}
            y={-L * 0.08}
            textAnchor="middle"
            className="fill-text text-[10px]"
            transform={`rotate(${-ang} ${plus * L * 0.2} ${-L * 0.08})`}
          >
            +
          </text>
        </>
      );
      break;
  }
  return (
    <g transform={`translate(${mx} ${my}) rotate(${ang})`} opacity={burnt ? 0.6 : 1}>
      {body}
      {burnt ? (
        <g className="stroke-danger" strokeWidth={2}>
          <line x1={-L * 0.12} y1={-L * 0.12} x2={L * 0.12} y2={L * 0.12} />
          <line x1={-L * 0.12} y1={L * 0.12} x2={L * 0.12} y2={-L * 0.12} />
        </g>
      ) : null}
    </g>
  );
}

/** Needle of a dial meter as a fraction of the range (−0.08…1.08), or null when hidden or off. */
function needleOf(
  e: BoardElement,
  run: BoardRun | null,
  burnt: boolean,
  hideI: boolean,
  hideU: boolean,
): number | null {
  if (e.kind !== 'ammeter' && e.kind !== 'voltmeter') return null;
  if ((e.kind === 'ammeter' && hideI) || (e.kind === 'voltmeter' && hideU)) return null;
  if (!run || burnt) return 0;
  const spec = e.kind === 'ammeter' ? BOARD_AMMETER : BOARD_VOLTMETER;
  const max = spec.ranges[e.range ?? 1]?.max ?? spec.ranges[0]!.max;
  const v = meterValue(run, e) * (e.rev ? -1 : 1);
  return Math.max(-0.08, Math.min(1.08, v / max));
}

/** Colour bands of a resistor by its value (two digits and a multiplier). */
const BAND = [
  '#000000',
  '#7a4a1f',
  '#d03030',
  '#e07a1f',
  '#e0c020',
  '#2e9a3e',
  '#2e5fd0',
  '#7a3fb8',
  '#808080',
  '#f0f0f0',
];
function bands(R: number): string[] {
  if (!(R > 0)) return [BAND[0]!, BAND[0]!, BAND[0]!];
  const exp = Math.floor(Math.log10(R)) - 1;
  const two = Math.round(R / 10 ** exp);
  const d1 = Math.min(9, Math.floor(two / 10));
  const d2 = two % 10;
  return [BAND[d1]!, BAND[d2]!, BAND[Math.max(0, Math.min(9, exp))]!];
}

/** The «real board» look (owner's decision): parts as they look on a school lab table. */
function Real({
  e,
  x1,
  y1,
  x2,
  y2,
  L,
  selected,
  burnt,
  glow,
  needle,
}: {
  e: BoardElement;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  L: number;
  selected: boolean;
  burnt: boolean;
  glow: number;
  needle: number | null;
}) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const h = L / 2;
  const ring = selected ? 'stroke-accent' : 'stroke-text/60';
  const plus = e.rev ? 1 : -1;
  const lead = (gap: number, tone = 'stroke-danger') => (
    <>
      <line
        x1={-h}
        y1={0}
        x2={-gap}
        y2={0}
        className={tone}
        strokeWidth={4}
        strokeLinecap="round"
      />
      <line x1={gap} y1={0} x2={h} y2={0} className={tone} strokeWidth={4} strokeLinecap="round" />
    </>
  );
  const upright = (node: React.ReactNode, x = 0, y = 0) => (
    <g transform={`translate(${x} ${y}) rotate(${-ang})`}>{node}</g>
  );
  let body: React.ReactNode;
  switch (e.kind) {
    case 'wire':
      body =
        (e.material ?? 'ideal') === 'ideal' ? (
          <line
            x1={-h}
            y1={0}
            x2={h}
            y2={0}
            className="stroke-danger"
            strokeWidth={4}
            strokeLinecap="round"
          />
        ) : (
          <>
            {lead(L * 0.3)}
            <path
              d={`M ${-L * 0.3} 0 ${Array.from({ length: 9 }, (_, i) => `Q ${-L * 0.3 + ((i + 0.5) * L * 0.6) / 9} ${i % 2 ? 7 : -7} ${-L * 0.3 + ((i + 1) * L * 0.6) / 9} 0`).join(' ')}`}
              fill="none"
              className="stroke-warning"
              strokeWidth={2}
            />
          </>
        );
      break;
    case 'resistor': {
      const [b1, b2, b3] = bands(e.R ?? 10);
      body = (
        <>
          {lead(L * 0.2, 'stroke-text-muted')}
          <rect
            x={-L * 0.2}
            y={-L * 0.075}
            width={L * 0.4}
            height={L * 0.15}
            rx={L * 0.06}
            fill="#d9c49a"
            className={ring}
            strokeWidth={1.2}
          />
          {[b1, b2, b3].map((c, i) => (
            <rect
              key={i}
              x={-L * 0.12 + i * L * 0.07}
              y={-L * 0.075}
              width={L * 0.035}
              height={L * 0.15}
              fill={c}
            />
          ))}
        </>
      );
      break;
    }
    case 'rheostat':
    case 'heater': {
      const hot = e.kind === 'heater' ? glow : 0;
      body = (
        <>
          {lead(L * 0.26, 'stroke-text-muted')}
          <rect
            x={-L * 0.26}
            y={-L * 0.1}
            width={L * 0.52}
            height={L * 0.2}
            rx={4}
            className={`fill-surface ${ring}`}
            strokeWidth={1.2}
          />
          {Array.from({ length: 12 }, (_, i) => (
            <line
              key={i}
              x1={-L * 0.23 + (i * L * 0.46) / 11}
              y1={-L * 0.08}
              x2={-L * 0.23 + (i * L * 0.46) / 11}
              y2={L * 0.08}
              className={hot > 0.05 ? 'stroke-danger' : 'stroke-warning'}
              strokeWidth={1.6}
              opacity={0.5 + 0.5 * hot}
            />
          ))}
          {e.kind === 'rheostat' ? (
            <rect
              x={-L * 0.26 + (e.pos ?? 0.5) * L * 0.52 - 4}
              y={-L * 0.16}
              width={8}
              height={L * 0.1}
              rx={2}
              className="fill-text"
            />
          ) : null}
        </>
      );
      break;
    }
    case 'lamp':
      body = (
        <>
          {lead(L * 0.1, 'stroke-text-muted')}
          {upright(
            <>
              <circle cy={-L * 0.06} r={L * 0.24} className="fill-warning" opacity={0.6 * glow} />
              <circle
                cy={-L * 0.06}
                r={L * 0.13}
                className={`fill-surface ${ring}`}
                strokeWidth={1.4}
                fillOpacity={0.8}
              />
              <path
                d={`M ${-L * 0.05} ${-L * 0.03} q ${L * 0.025} ${-L * 0.06} ${L * 0.05} 0 q ${L * 0.025} ${-L * 0.06} ${L * 0.05} 0`}
                fill="none"
                className={glow > 0.05 ? 'stroke-warning' : 'stroke-text-muted'}
                strokeWidth={1.4}
              />
              <rect
                x={-L * 0.07}
                y={L * 0.06}
                width={L * 0.14}
                height={L * 0.1}
                rx={2}
                className="fill-text-muted"
              />
            </>,
          )}
        </>
      );
      break;
    case 'battery':
      body = (
        <>
          {lead(L * 0.22, 'stroke-text-muted')}
          <rect
            x={-L * 0.22}
            y={-L * 0.1}
            width={L * 0.44}
            height={L * 0.2}
            rx={L * 0.04}
            className={`fill-info ${ring}`}
            strokeWidth={1.2}
          />
          <rect
            x={plus * L * 0.22 - (plus < 0 ? 4 : 0)}
            y={-L * 0.04}
            width={4}
            height={L * 0.08}
            className="fill-text-muted"
          />
          {upright(
            <text y={4} textAnchor="middle" className="fill-surface text-[11px] font-semibold">
              {'+'}
            </text>,
            plus * L * 0.14,
            0,
          )}
        </>
      );
      break;
    case 'capacitor':
      body = (
        <>
          {lead(L * 0.12, 'stroke-text-muted')}
          {upright(
            <rect
              x={-L * 0.09}
              y={-L * 0.14}
              width={L * 0.18}
              height={L * 0.26}
              rx={L * 0.05}
              className={`fill-info/70 ${ring}`}
              strokeWidth={1.2}
            />,
          )}
        </>
      );
      break;
    case 'switch':
      body = (
        <>
          {lead(L * 0.18)}
          <rect
            x={-L * 0.22}
            y={-L * 0.05}
            width={L * 0.44}
            height={L * 0.1}
            rx={3}
            className="fill-text-muted/40"
          />
          <circle cx={-L * 0.16} r={3.5} className="fill-text" />
          <circle cx={L * 0.16} r={3.5} className="fill-text" />
          <line
            x1={-L * 0.16}
            y1={0}
            x2={e.closed === false ? L * 0.08 : L * 0.16}
            y2={e.closed === false ? -L * 0.2 : 0}
            className={selected ? 'stroke-accent' : 'stroke-text'}
            strokeWidth={4}
            strokeLinecap="round"
          />
        </>
      );
      break;
    case 'led': {
      const c = LED_COLOR[e.color ?? 'red'];
      const d = e.rev ? -1 : 1;
      body = (
        <>
          {lead(L * 0.14)}
          <rect
            x={-L * 0.15}
            y={-L * 0.11}
            width={L * 0.3}
            height={L * 0.22}
            rx={4}
            className={`fill-text/80 ${ring}`}
            strokeWidth={1.2}
          />
          <circle cx={-d * L * 0.1} cy={L * 0.07} r={2.2} fill="#d63a2c" />
          {glow > 0.02 ? <circle r={L * 0.2} fill={c} opacity={0.25 * glow} /> : null}
          <circle
            r={L * 0.075}
            fill={burnt ? '#3a3633' : c}
            fillOpacity={0.45 + 0.55 * glow}
            className={ring}
            strokeWidth={1}
          />
        </>
      );
      break;
    }
    case 'button':
      body = (
        <>
          {lead(L * 0.16)}
          <rect
            x={-L * 0.16}
            y={-L * 0.13}
            width={L * 0.32}
            height={L * 0.26}
            rx={4}
            className={`fill-text/80 ${ring}`}
            strokeWidth={1.2}
          />
          <circle r={L * (e.closed ? 0.075 : 0.09)} fill="#c8302a" />
        </>
      );
      break;
    case 'fuse':
      body = (
        <>
          {lead(L * 0.18)}
          <rect
            x={-L * 0.18}
            y={-L * 0.06}
            width={L * 0.36}
            height={L * 0.12}
            rx={L * 0.06}
            className={`fill-surface ${ring}`}
            fillOpacity={0.6}
            strokeWidth={1.2}
          />
          <rect
            x={-L * 0.18}
            y={-L * 0.06}
            width={L * 0.06}
            height={L * 0.12}
            className="fill-text-muted"
          />
          <rect
            x={L * 0.12}
            y={-L * 0.06}
            width={L * 0.06}
            height={L * 0.12}
            className="fill-text-muted"
          />
          <line
            x1={-L * 0.12}
            y1={0}
            x2={L * 0.12}
            y2={0}
            className="stroke-text-muted"
            strokeWidth={1}
          />
        </>
      );
      break;
    case 'ammeter':
    case 'voltmeter': {
      const r = L * 0.2;
      const a = needle === null ? null : (-150 + 120 * needle) * (Math.PI / 180);
      body = (
        <>
          {lead(r * 0.9, 'stroke-text-muted')}
          {upright(
            <>
              <rect
                x={-r}
                y={-r}
                width={2 * r}
                height={2 * r}
                rx={6}
                className={`fill-surface ${ring}`}
                strokeWidth={1.4}
              />
              <path
                d={`M ${r * 0.75 * Math.cos((-150 * Math.PI) / 180)} ${r * 0.75 * Math.sin((-150 * Math.PI) / 180) + r * 0.45} A ${r * 0.75} ${r * 0.75} 0 0 1 ${r * 0.75 * Math.cos((-30 * Math.PI) / 180)} ${r * 0.75 * Math.sin((-30 * Math.PI) / 180) + r * 0.45}`}
                fill="none"
                className="stroke-text-muted"
                strokeWidth={1}
              />
              {a === null ? (
                <text y={r * 0.2} textAnchor="middle" className="fill-text text-xs font-semibold">
                  {'?'}
                </text>
              ) : (
                <line
                  x1={0}
                  y1={r * 0.45}
                  x2={r * 0.8 * Math.cos(a)}
                  y2={r * 0.45 + r * 0.8 * Math.sin(a)}
                  className="stroke-danger"
                  strokeWidth={1.6}
                  data-needle={needle}
                />
              )}
              <text
                y={r * 0.85}
                textAnchor="middle"
                className="fill-text text-[10px] font-semibold"
              >
                {e.kind === 'ammeter' ? 'A' : 'V'}
              </text>
            </>,
          )}
        </>
      );
      break;
    }
  }
  return (
    <g transform={`translate(${mx} ${my}) rotate(${ang})`} opacity={burnt ? 0.55 : 1}>
      {body}
      {burnt ? (
        <g className="stroke-danger" strokeWidth={2}>
          <line x1={-L * 0.12} y1={-L * 0.12} x2={L * 0.12} y2={L * 0.12} />
          <line x1={-L * 0.12} y1={L * 0.12} x2={L * 0.12} y2={-L * 0.12} />
        </g>
      ) : null}
    </g>
  );
}
