'use client';

import { readInstrument } from '@knj/lab-kit';
import {
  BOARD_AMMETER,
  BOARD_GX,
  BOARD_GY,
  BOARD_VOLTMETER,
  meterValue,
  type BoardElement,
  type BoardKind,
  type BoardRun,
  type BoardState,
} from '@knj/physics';
import { fmtNum, useMeasuredWidth } from '@knj/ui/game';
import type { useTranslations } from 'next-intl';
import { glowOf } from './board-geometry';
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
}: {
  state: BoardState;
  run: BoardRun | null;
  tool: 'select' | BoardKind;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onPlace: (x: number, y: number, dir: 'h' | 'v') => void;
  label: (e: BoardElement) => string;
  hideI: boolean;
  hideU: boolean;
  sceneLabel: string;
  burntText: string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const cell = Math.min(110, (W - 96) / (BOARD_GX - 1));
  const ox = (W - cell * (BOARD_GX - 1)) / 2;
  const oy = 42;
  const H = oy * 2 + cell * (BOARD_GY - 1);
  const P = (x: number, y: number) => [ox + x * cell, oy + (BOARD_GY - 1 - y) * cell] as const;
  const taken = new Set(state.elements.map((e) => `${e.x},${e.y},${e.dir}`));
  const slots: { x: number; y: number; dir: 'h' | 'v' }[] = [];
  for (let x = 0; x < BOARD_GX; x++)
    for (let y = 0; y < BOARD_GY; y++) {
      if (x < BOARD_GX - 1 && !taken.has(`${x},${y},h`)) slots.push({ x, y, dir: 'h' });
      if (y < BOARD_GY - 1 && !taken.has(`${x},${y},v`)) slots.push({ x, y, dir: 'v' });
    }
  const used = new Set<string>();
  for (const e of state.elements) {
    used.add(`${e.x},${e.y}`);
    used.add(e.dir === 'h' ? `${e.x + 1},${e.y}` : `${e.x},${e.y + 1}`);
  }

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-manipulation"
        role="img"
        aria-label={sceneLabel}
        data-testid="board-scene"
      >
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
        {tool !== 'select'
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
        {state.elements.map((e) => {
          const [x1, y1] = P(e.x, e.y);
          const [x2, y2] = e.dir === 'h' ? P(e.x + 1, e.y) : P(e.x, e.y + 1);
          const burnt = state.burnt.includes(e.id);
          const I = run && !burnt ? (run.I[e.id] ?? 0) : 0;
          return (
            <g
              key={e.id}
              onClick={() => onSelect(e.id === selected ? null : e.id)}
              className="cursor-pointer"
              data-testid={`el-${e.id}`}
              data-kind={e.kind}
              data-burnt={burnt || undefined}
            >
              <Hit x1={x1} y1={y1} x2={x2} y2={y2} w={24} />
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
              {Math.abs(I) > 1e-6 ? <Flow x1={x1} y1={y1} x2={x2} y2={y2} I={I} /> : null}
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
                    : caption(e, run, label(e), hideI, hideU)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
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
    case 'capacitor':
      return 'C';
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
function Flow({
  x1,
  y1,
  x2,
  y2,
  I,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  I: number;
}) {
  const dur = Math.max(0.15, Math.min(4, 1.2 / Math.abs(I)));
  return (
    <line
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      className="stroke-warning"
      strokeWidth={3}
      strokeLinecap="round"
      strokeDasharray="0.1 14"
      pointerEvents="none"
      data-flow
    >
      <animate
        attributeName="stroke-dashoffset"
        from="0"
        to={I > 0 ? '-14.1' : '14.1'}
        dur={`${dur}s`}
        repeatCount="indefinite"
      />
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
    case 'capacitor':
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
        </>
      );
      break;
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
