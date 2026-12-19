'use client';

import {
  bestRange,
  G_CHOICES,
  INSTRUMENTS,
  readInstrument,
  type InstrumentSpec,
} from '@knj/lab-kit';
import {
  HAND_SCHEMES,
  MASS_MAX,
  MASS_MIN,
  MASSIVE_PULLEY_SCHEMES,
  PULLEY_SCHEMES,
  pulleys,
  pulleyStateAt,
  pulleyTensionAt,
  runPulleys,
  STRENGTHS,
  type PulleyRun,
  type PulleyScheme,
  type PulleysState,
} from '@knj/physics';
import {
  fmtNum,
  GameChart,
  InstrumentDial,
  LabSpeed,
  useMeasuredWidth,
  LabCard,
  LabCards,
} from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { useModelTime } from '../use-model-time';
import { Readout, Select } from './geometry/shared';
import { KitFrame, KitStage, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.pulleys'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

/** The dynamometer of the kit plus ranges for heavy loads (up to 100 kg). */
const DYNAMOMETER: InstrumentSpec = {
  ...INSTRUMENTS.dynamometer,
  ranges: [
    ...INSTRUMENTS.dynamometer.ranges,
    { max: 200, division: 2 },
    { max: 1000, division: 10 },
  ],
};
const TWO_LOADS: readonly PulleyScheme[] = ['atwood', 'table', 'incline', 'movableAtwood'];

/** Ф-08 «Блоки и нити, машина Атвуда» (lab specification, ADR-0017). */
export default function PulleysLab(props: KitViewProps<PulleysState>) {
  const t = useTranslations('labs.kit.pulleys');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      framed={false}
      lab={pulleys}
      {...props}
      render={({ state, setState, solution, hidden, conceal, mode }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
          hidden={hidden}
          conceal={conceal}
          free={mode === 'free'}
          t={t}
          k={k}
        />
      )}
    />
  );
}

function Scene({
  state,
  setState,
  values,
  conceal,
  free,
  t,
  k,
}: {
  state: PulleysState;
  setState: (s: PulleysState) => void;
  values: Record<string, number>;
  hidden: string | null;
  conceal: (name: string) => boolean;
  free: boolean;
  t: T;
  k: K;
}) {
  const run = useMemo(() => runPulleys(state), [state]);
  const duration = run.duration;
  const [speed, setSpeed] = useState(1);
  const time = useModelTime(duration, 'start', speed);
  useEffect(() => time.restart(duration), [duration]); // eslint-disable-line react-hooks/exhaustive-deps
  const tau = time.tau;
  const T1 = pulleyTensionAt(run, 'r1', tau);
  const [range, setRange] = useState<number | null>(null);
  const autoRange = bestRange(DYNAMOMETER, run.start?.T.r1 ?? 0);
  const rng = range ?? autoRange;
  // In task mode the asked tension is not read off the dynamometer either.
  const tensionHidden = conceal('T');
  const dyn = readInstrument(DYNAMOMETER, tensionHidden ? 0 : T1, rng);
  const set = (p: Partial<PulleysState>) => {
    setRange(null);
    setState({ ...state, ...p });
  };
  const hand = HAND_SCHEMES.includes(state.scheme);
  const readout = (key: string, unit: string) =>
    conceal(key) ? '?' : values[key] === undefined ? '—' : `${fmtNum(values[key]!, 2)} ${unit}`;
  const u = (x: string) => k(`units.${x}` as 'units.m');
  const loads = run.sys.bodies.filter((b) => b.kind === 'load' || b.kind === 'block');
  const pts = (id: string) =>
    Array.from({ length: 61 }, (_, i) => {
      const x = (duration * i) / 60;
      return { x, y: pulleyStateAt(run, id, x).q };
    });
  const tPts = Array.from({ length: 121 }, (_, i) => {
    const x = (duration * i) / 120;
    return { x, y: tensionHidden ? 0 : pulleyTensionAt(run, 'r1', x) };
  });
  const allQ = loads.flatMap((b) => pts(b.id).map((p) => p.y));

  return (
    <KitStage
      scene={
        <section className="flex flex-col gap-3">
          <Drawing state={state} run={run} tau={tau} label={t('sceneLabel')} t={t} />
          <LabSpeed
            speed={speed}
            onSpeed={setSpeed}
            running={time.running}
            onToggle={() => (time.running ? time.stop() : time.run())}
            labels={{ play: k('time.play'), pause: k('time.pause'), speed: k('time.speed') }}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <InstrumentDial
              name={t('dynamometer')}
              symbol="T"
              unit={u('N')}
              max={DYNAMOMETER.ranges[rng]!.max}
              reading={dyn}
              ranges={DYNAMOMETER.ranges.map((r) => r.max)}
              range={rng}
              onRange={setRange}
              digits={2}
              labels={{
                overflow: k('instrument.overflow'),
                burnt: k('instrument.burnt'),
                reversed: k('instrument.reversed'),
                range: k('instrument.range'),
              }}
            />
            <Readout label={t('stopwatch')} testId="pulley-time">
              {fmtNum(tau, 2)} {u('s')}
            </Readout>
            <Readout label={t('accelerometer')} testId="pulley-accel">
              {conceal('a')
                ? '?'
                : `${fmtNum(Math.abs(pulleyStateAt(run, loads[0]?.id ?? '', tau).a), 2)} ${u('mps2')}`}
            </Readout>
          </div>
        </section>
      }
      panel={
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="pl-params">
            <h2 id="pl-params" className="text-sm font-semibold">
              {t('params')}
            </h2>
            <div className="flex flex-wrap items-end gap-3">
              <Select
                label={t('scheme')}
                value={state.scheme}
                options={PULLEY_SCHEMES.map((s) => ({ value: s, label: t(`schemes.${s}`) }))}
                onChange={(scheme) => set({ scheme })}
                testId="pulley-scheme"
              />
              <Select
                label="g"
                value={String(state.g)}
                options={G_CHOICES.map((g) => ({
                  value: String(g),
                  label: `${fmtNum(g, 1)} ${u('mps2')}`,
                }))}
                onChange={(g) => set({ g: Number(g) })}
                testId="pulley-g"
              />
              {free ? (
                <Select
                  label={t('strength')}
                  value={state.strength === undefined ? 'inf' : String(state.strength)}
                  options={[
                    { value: 'inf', label: t('unbreakable') },
                    ...STRENGTHS.map((s) => ({ value: String(s), label: `${s} ${u('N')}` })),
                  ]}
                  onChange={(v) => set({ strength: v === 'inf' ? undefined : Number(v) })}
                  testId="pulley-strength"
                />
              ) : null}
            </div>
            <p className="text-xs text-text-muted">{t(`schemeHint.${state.scheme}`)}</p>
            <div className="flex flex-wrap gap-2">
              <NumField
                label={
                  TWO_LOADS.includes(state.scheme) &&
                  state.scheme !== 'atwood' &&
                  state.scheme !== 'movableAtwood'
                    ? t('m1Block')
                    : t('m1')
                }
                unit={u('kg')}
                value={state.m1}
                min={MASS_MIN}
                max={MASS_MAX}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ m1: v })}
                testId="pulley-m1"
              />
              {TWO_LOADS.includes(state.scheme) ? (
                <NumField
                  label={t('m2')}
                  unit={u('kg')}
                  value={state.m2}
                  min={MASS_MIN}
                  max={MASS_MAX}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ m2: v })}
                  testId="pulley-m2"
                />
              ) : null}
              {hand ? (
                <NumField
                  label={t('F')}
                  unit={u('N')}
                  value={state.F}
                  max={5000}
                  onChange={(F) => set({ F })}
                  testId="pulley-F"
                />
              ) : null}
              {state.scheme === 'polyspast' ? (
                <NumField
                  label={t('n')}
                  value={state.n}
                  min={2}
                  max={6}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ n: Math.round(v) })}
                  testId="pulley-n"
                />
              ) : null}
              {state.scheme === 'table' || state.scheme === 'incline' ? (
                <NumField
                  label="μ"
                  value={state.mu}
                  max={1}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ mu: v })}
                  testId="pulley-mu"
                />
              ) : null}
              {state.scheme === 'incline' ? (
                <NumField
                  label={t('angle')}
                  unit="°"
                  value={state.angle}
                  max={89}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ angle: v })}
                  testId="pulley-angle"
                />
              ) : null}
              <NumField
                label={t('drop')}
                unit={u('m')}
                value={state.drop}
                max={10}
                allowEmpty={false}
                onChange={(v) => v !== undefined && set({ drop: v })}
                testId="pulley-drop"
              />
              {hand ? (
                <NumField
                  label={t('lift')}
                  unit={u('m')}
                  value={state.lift}
                  max={100}
                  onChange={(lift) => set({ lift })}
                  testId="pulley-lift"
                />
              ) : null}
              {MASSIVE_PULLEY_SCHEMES.includes(state.scheme) ? (
                <NumField
                  label={t('pulleyMass')}
                  unit={u('kg')}
                  value={state.pulleyMass}
                  max={100}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && set({ pulleyMass: v })}
                  testId="pulley-mass"
                />
              ) : null}
            </div>
            {hand ? <p className="text-xs text-text-muted">{t('handHint')}</p> : null}
          </section>
        </div>
      }
      cards={
        <LabCards>
          <LabCard>
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">{t('results')}</h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="pulley-values">
                <Readout label={t('value.a')} testId="readout-a">
                  {readout('a', u('mps2'))}
                </Readout>
                {values.a2 !== undefined ? (
                  <Readout label={t('value.a2')} testId="readout-a2">
                    {readout('a2', u('mps2'))}
                  </Readout>
                ) : null}
                <Readout label={t('value.T')} testId="readout-T">
                  {readout('T', u('N'))}
                </Readout>
                {values.T2 !== undefined ? (
                  <Readout label={t('value.T2')} testId="readout-T2">
                    {readout('T2', u('N'))}
                  </Readout>
                ) : null}
                {values.friction !== undefined ? (
                  <Readout label={t('value.friction')} testId="readout-friction">
                    {readout('friction', u('N'))}
                  </Readout>
                ) : null}
                {values.Feq !== undefined ? (
                  <>
                    <Readout label={t('value.Feq')} testId="readout-Feq">
                      {readout('Feq', u('N'))}
                    </Readout>
                    <Readout label={t('value.gain')} testId="readout-gain">
                      {conceal('gain') ? '?' : `${fmtNum(values.gain!, 2)}`}
                    </Readout>
                  </>
                ) : null}
                {values.handPath !== undefined ? (
                  <>
                    <Readout label={t('value.handPath')} testId="readout-handPath">
                      {readout('handPath', u('m'))}
                    </Readout>
                    <Readout label={t('value.work')} testId="readout-work">
                      {readout('work', u('J'))}
                    </Readout>
                  </>
                ) : null}
                {values.path !== undefined ? (
                  <Readout
                    label={t('value.path', { t: fmtNum(state.time!, 2) })}
                    testId="readout-path"
                  >
                    {readout('path', u('m'))}
                  </Readout>
                ) : null}
              </div>
            </section>
          </LabCard>
          {duration > 0 ? (
            <LabCard>
              <section className="grid gap-6 lg:grid-cols-2">
                <GameChart
                  title={t('chartX')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`x, ${u('m')}`}
                  series={loads[0] ? pts(loads[0].id) : []}
                  label={t('load', { n: 1 })}
                  more={loads.slice(1).map((b) => ({
                    points: pts(b.id),
                    tone: 'info' as const,
                    label: t('load', { n: b.n }),
                  }))}
                  xMax={duration}
                  yMax={Math.max(1e-6, ...allQ)}
                  yMin={Math.min(0, ...allQ)}
                  marker={
                    loads[0] ? { x: tau, y: pulleyStateAt(run, loads[0].id, tau).q } : undefined
                  }
                  description={t('chartXText')}
                />
                <GameChart
                  title={t('chartT')}
                  xLabel={`t, ${u('s')}`}
                  yLabel={`T, ${u('N')}`}
                  series={tPts}
                  xMax={duration}
                  yMax={Math.max(1e-6, ...tPts.map((p) => p.y))}
                  marker={{ x: tau, y: tensionHidden ? 0 : T1 }}
                  description={t('chartTText')}
                />
              </section>
            </LabCard>
          ) : null}
        </LabCards>
      }
    ></KitStage>
  );
}

// ---------- drawing

function Drawing({
  state,
  run,
  tau,
  label,
  t,
}: {
  state: PulleysState;
  run: PulleyRun;
  tau: number;
  label: string;
  t: T;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = 320;
  // Up to 90 px per metre; a long drop is drawn smaller so the floor stays in the picture.
  const PX = Math.min(70, 100 / Math.max(state.drop, 0.3));
  const q = (id: string) => pulleyStateAt(run, id, tau).q * PX;
  const clampY = (y: number) => Math.min(H - 16, Math.max(ceil + 16, y));
  const cut = (r: string) => run.broken.includes(r) && tau >= 0;
  const cx = W / 2;
  const R = 24;
  const ceil = 14;
  const floorY = (top: number) => top + state.drop * PX;
  // Loads start low enough that the highest point the model allows (1,2 m up) stays below a pulley.
  const base = 50 + R + 6 + 1.2 * PX;
  const loadBox = (
    x: number,
    y: number,
    n: 1 | 2,
    m: number,
    testId: string,
    side: 'left' | 'right' = 'right',
  ) => {
    const s = Math.max(22, Math.min(40, 16 + Math.cbrt(m) * 6));
    return (
      <g data-testid={testId}>
        <rect
          x={x - s / 2}
          y={y}
          width={s}
          height={s}
          rx={3}
          className={n === 1 ? 'fill-accent' : 'fill-info'}
        />
        <text
          x={side === 'right' ? x + s / 2 + 6 : x - s / 2 - 6}
          y={y + s / 2 + 4}
          textAnchor={side === 'right' ? 'start' : 'end'}
          className="fill-text text-xs font-semibold"
        >
          {`m${n === 1 ? '₁' : '₂'} = ${fmtNum(m, 2)}`}
        </text>
      </g>
    );
  };
  const rope = (x1: number, y1: number, x2: number, y2: number, id = 'r1', key?: string) =>
    cut(id) ? null : (
      <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} className="stroke-text" strokeWidth={1.6} />
    );
  const pulley = (x: number, y: number, key?: string) => (
    <g key={key}>
      <circle cx={x} cy={y} r={R} className="fill-surface stroke-text" strokeWidth={2} />
      <circle cx={x} cy={y} r={3} className="fill-text" />
    </g>
  );
  const hook = (x: number, y: number) => (
    <line x1={x} y1={ceil} x2={x} y2={y} className="stroke-text" strokeWidth={2} />
  );
  const handMark = (x: number, y: number, up: boolean) => (
    <g data-testid="pulley-hand">
      <circle cx={x} cy={y} r={7} className="fill-warning" />
      <line
        x1={x}
        y1={y}
        x2={x}
        y2={y + (up ? -26 : 26)}
        className="stroke-warning"
        strokeWidth={2.5}
        markerEnd="url(#pl-arrow)"
      />
      <text x={x + 10} y={y + 4} className="fill-text text-xs">
        {state.F === undefined ? t('handHolds') : `F = ${fmtNum(state.F, 2)}`}
      </text>
    </g>
  );
  const floor = (y: number, x1: number, x2: number) => (
    <line x1={x1} y1={y} x2={x2} y2={y} className="stroke-text-muted" strokeWidth={3} />
  );

  let body: React.ReactNode = null;
  switch (state.scheme) {
    case 'atwood': {
      const py = 50;
      const y1 = base + q('L1');
      const y2 = base + q('L2');
      body = (
        <>
          {hook(cx, py)}
          {rope(cx - R, py, cx - R, y1)}
          {rope(cx + R, py, cx + R, y2, run.sys.ropes.length > 1 ? 'r2' : 'r1')}
          {pulley(cx, py)}
          {loadBox(cx - R, y1, 1, state.m1, 'load-1', 'left')}
          {loadBox(cx + R, y2, 2, state.m2, 'load-2')}
          {floor(floorY(base) + 40, cx - 90, cx + 90)}
        </>
      );
      break;
    }
    case 'fixed': {
      const py = 50;
      const y1 = base + q('L1');
      const yh = clampY(base + 20 + (state.F === undefined ? -q('L1') : q('hand')));
      body = (
        <>
          {hook(cx, py)}
          {rope(cx - R, py, cx - R, y1)}
          {rope(cx + R, py, cx + R, yh)}
          {pulley(cx, py)}
          {loadBox(cx - R, y1, 1, state.m1, 'load-1', 'left')}
          {handMark(cx + R, yh, false)}
          {floor(floorY(base) + 40, cx - 90, cx + 90)}
        </>
      );
      break;
    }
    case 'movable':
    case 'polyspast': {
      // A fixed block on top, the movable block with the load below; the free end goes to the hand.
      const n = state.scheme === 'movable' ? 2 : state.n;
      const top = 44;
      const yl = 150 + q('L1');
      const lines = Array.from({ length: n }, (_, i) => cx - 30 + (60 * i) / (n - 1));
      const yh = clampY(150 + (state.F === undefined ? n * q('L1') : q('hand')));
      body = (
        <>
          {hook(cx, top)}
          <rect
            x={cx - 40}
            y={top}
            width={80}
            height={12}
            rx={3}
            className="fill-surface stroke-text"
            strokeWidth={2}
          />
          {lines.map((x, i) => rope(x, top + 12, x, yl, 'r1', `l${i}`))}
          {rope(cx + 40, top + 6, cx + 70, yh, 'r1', 'tail')}
          <rect
            x={cx - 40}
            y={yl}
            width={80}
            height={10}
            rx={3}
            className="fill-surface stroke-text"
            strokeWidth={2}
          />
          {rope(cx, yl + 10, cx, yl + 18, 'r1', 'hook')}
          {loadBox(cx, yl + 18, 1, state.m1, 'load-1')}
          {handMark(cx + 70, yh, false)}
          <text x={cx - 44} y={yl - 4} textAnchor="end" className="fill-text-muted text-xs">
            {t('segmentsN', { n })}
          </text>
          {floor(floorY(150) + 64, cx - 90, cx + 90)}
        </>
      );
      break;
    }
    case 'movableAtwood': {
      // Load 1 on a movable pulley: one end at the ceiling, the other over the fixed pulley.
      const fx = cx + 40;
      const mx = fx - 2 * R;
      const py = 50;
      const yp = 140 + q('L1');
      const y2 = 150 + q('L2');
      body = (
        <>
          {hook(fx, py)}
          {rope(mx - R, ceil, mx - R, yp)}
          {rope(mx + R, yp, mx + R, py)}
          {rope(fx + R, py, fx + R, y2)}
          {pulley(fx, py)}
          {pulley(mx, yp)}
          {rope(mx, yp, mx, yp + R + 8, 'r1', 'h')}
          {loadBox(mx, yp + R + 8, 1, state.m1, 'load-1', 'left')}
          {loadBox(fx + R, y2, 2, state.m2, 'load-2')}
          {floor(floorY(150) + 60, cx - 130, cx + 130)}
        </>
      );
      break;
    }
    case 'table':
    case 'incline': {
      const a = state.scheme === 'table' ? 0 : (state.angle * Math.PI) / 180;
      const s = 32;
      // u: along the surface towards the pulley; n: the outward normal (up from the surface).
      const [ux, uy] = [Math.cos(a), -Math.sin(a)];
      const [nx, ny] = [-Math.sin(a), -Math.cos(a)];
      const px = Math.min(cx + 110, W - 80);
      const py = 70;
      // The rope runs s/2 above the surface and leaves the pulley at its top: the surface lies
      // s/2 below that tangent line.
      const S0x = px + (R - s / 2) * nx;
      const S0y = py + (R - s / 2) * ny;
      const edge = R + 4;
      const Ex = S0x - edge * ux;
      const Ey = S0y - edge * uy;
      const len = Math.min(240, (H - 30 - Ey) / Math.max(Math.sin(a), 1e-6), cx + 60);
      const Fx = Ex - len * ux;
      const Fy = Ey - len * uy;
      const along = edge + 110 - q('B1'); // from S0 to the front of the block
      const Bx = S0x - along * ux;
      const By = S0y - along * uy;
      const y2 = 120 + q('L2');
      const deg = (-a * 180) / Math.PI;
      body = (
        <>
          {state.scheme === 'table' ? (
            <>
              <rect
                x={Fx}
                y={Ey}
                width={Ex - Fx}
                height={10}
                className="fill-surface-muted stroke-text-muted"
              />
              <line
                x1={Fx + 10}
                y1={Ey + 10}
                x2={Fx + 10}
                y2={H - 10}
                className="stroke-text-muted"
                strokeWidth={4}
              />
              <line
                x1={Ex - 10}
                y1={Ey + 10}
                x2={Ex - 10}
                y2={H - 10}
                className="stroke-text-muted"
                strokeWidth={4}
              />
            </>
          ) : (
            <polygon
              points={`${Fx},${Fy} ${Ex},${Ey} ${Ex},${Fy}`}
              className="fill-surface-muted stroke-text-muted"
            />
          )}
          <line x1={Ex} y1={Ey} x2={px} y2={py} className="stroke-text-muted" strokeWidth={3} />
          <g transform={`translate(${Bx} ${By}) rotate(${deg})`} data-testid="block-1">
            <rect x={-s} y={-s} width={s} height={s} rx={3} className="fill-accent" />
          </g>
          <text
            x={Bx - (s / 2) * ux + 1.4 * s * nx}
            y={By - (s / 2) * uy + 1.4 * s * ny - 4}
            textAnchor="middle"
            className="fill-text text-xs font-semibold"
          >
            {`m₁ = ${fmtNum(state.m1, 2)}`}
          </text>
          {rope(Bx + (s / 2) * nx, By + (s / 2) * ny, px + R * nx, py + R * ny)}
          {rope(px + R, py, px + R, y2, run.sys.ropes.length > 1 ? 'r2' : 'r1')}
          {pulley(px, py)}
          {loadBox(px + R, y2, 2, state.m2, 'load-2')}
          {state.mu > 0 ? (
            <text
              x={Fx + 6}
              y={state.scheme === 'table' ? Ey - 8 : Fy - 8}
              className="fill-text-muted text-xs"
            >
              {`μ = ${fmtNum(state.mu, 2)}`}
            </text>
          ) : null}
        </>
      );
      break;
    }
  }

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={label}
        data-testid="pulley-scene"
      >
        <defs>
          <marker
            id="pl-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" className="fill-warning" />
          </marker>
        </defs>
        {state.scheme === 'table' || state.scheme === 'incline' ? null : (
          <line x1={0} y1={ceil} x2={W} y2={ceil} className="stroke-text-muted" strokeWidth={4} />
        )}
        {body}
      </svg>
    </div>
  );
}
