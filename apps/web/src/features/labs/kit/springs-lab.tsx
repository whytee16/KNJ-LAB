'use client';

import {
  bestRange,
  G_CHOICES,
  INSTRUMENTS,
  readInstrument,
  type InstrumentSpec,
} from '@knj/lab-kit';
import {
  activeSprings,
  coilRoom,
  forceFor,
  permanentSet,
  SPRING_CONNECTS,
  SPRING_K_MAX,
  SPRING_LOADS,
  springs,
  type SpringConnect,
  type SpringsState,
} from '@knj/physics';
import { fmtNum, GameChart, InstrumentDial, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Readout, Select } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.springs'>>;
type K = ReturnType<typeof useTranslations<'labs.kit'>>;

/** The kit dynamometer plus ranges for heavy loads (up to 1000 N). */
const DYNAMOMETER: InstrumentSpec = {
  ...INSTRUMENTS.dynamometer,
  ranges: [
    ...INSTRUMENTS.dynamometer.ranges,
    { max: 200, division: 2 },
    { max: 1000, division: 10 },
  ],
};
/** Weights on the stand: chips add these masses, kg. */
const WEIGHTS = [0.1, 0.2, 0.5, 1] as const;
const NO_SET = [0, 0, 0];

/** Ф-09 «Пружины и закон Гука» (lab specification, ADR-0017). */
export default function SpringsLab(props: KitViewProps<SpringsState>) {
  const t = useTranslations('labs.kit.springs');
  const k = useTranslations('labs.kit');
  return (
    <KitFrame
      lab={springs}
      {...props}
      render={({ state, setState, solution, conceal, mode }) => (
        <Scene
          state={state}
          setState={setState}
          values={solution.values}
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
  state: SpringsState;
  setState: (s: SpringsState) => void;
  values: Record<string, number>;
  conceal: (name: string) => boolean;
  free: boolean;
  t: T;
  k: K;
}) {
  const u = (x: string) => k(`units.${x}` as 'units.m');
  // A spring stretched past its elastic limit stays longer: the view remembers the largest set
  // until the springs are replaced.
  const [sets, setSets] = useState<number[]>(NO_SET);
  const set = (p: Partial<SpringsState>) => {
    setRange(null);
    const next = { ...state, ...p };
    setState(next);
    if (!next.limits || next.dir === 'compress') return;
    const v = springs.solve(next).values;
    const active = activeSprings(next);
    setSets((prev) => {
      const out = prev.map((old, i) => {
        const sp = active[i];
        const x = v[`dl${i + 1}`];
        return sp && x !== undefined ? Math.max(old, permanentSet(sp, x)) : old;
      });
      return out.some((x, i) => x !== prev[i]) ? out : prev;
    });
  };
  const list = activeSprings(state);
  const compress = state.dir === 'compress';
  const solved = values.F !== undefined;
  const ruined = sets.some((x) => x > 0);
  // What the ruler shows on a ruined spring: its stretch now, but never less than the set.
  const seen = list.map((_, i) => Math.max(values[`dl${i + 1}`] ?? 0, sets[i] ?? 0));
  const series = state.connect !== 'parallel';
  const setTotal = series ? seen.reduce((a, b) => a + b, 0) : Math.max(...seen);
  const natural = series ? list.reduce((a, sp) => a + sp.L0, 0) : list[0]!.L0;

  const [range, setRange] = useState<number | null>(null);
  const forceHidden = conceal('F') || conceal('m');
  const force = values.F ?? 0;
  const rng = range ?? bestRange(DYNAMOMETER, force);
  const dyn = readInstrument(DYNAMOMETER, forceHidden ? 0 : force, rng);

  // The picture would give a length away: then it is drawn without a scale.
  const lengthHidden = ['dl', 'dl1', 'dl2', 'L'].some(conceal);
  const readout = (key: string, unit: string, digits = 2) =>
    conceal(key)
      ? '?'
      : values[key] === undefined
        ? '—'
        : `${fmtNum(values[key]!, digits)} ${unit}`;
  const cm = (key: string) =>
    conceal(key)
      ? '?'
      : values[key] === undefined
        ? '—'
        : `${fmtNum(values[key]! * 100, 2)} ${u('cm')}`;

  const setSpring = (i: number, p: Partial<SpringsState['springs'][number]>) =>
    set({ springs: state.springs.map((sp, j) => (j === i ? { ...sp, ...p } : sp)) });
  const setConnect = (connect: SpringConnect) => {
    const need = connect === 'single' ? 1 : Math.max(2, state.springs.length);
    const extra = Array.from(
      { length: Math.max(0, need - state.springs.length) },
      () => state.springs[0]!,
    );
    set({ connect, springs: [...state.springs, ...extra] });
  };
  const setCount = (n: number) => {
    const extra = Array.from(
      { length: Math.max(0, n - state.springs.length) },
      () => state.springs[0]!,
    );
    set({ springs: [...state.springs, ...extra].slice(0, n) });
  };

  // F(Δl) of the whole system: a straight line up to the elastic limit, then a kink.
  const chartHidden = ['F', 'm', 'dl', 'k', 'k1', 'dl1', 'dl2', 'F1', 'F2', 'L'].some(conceal);
  const Xnow = values.dl ?? 0;
  const keq = values.k ?? 1;
  // Stretch of the whole system at which the first spring reaches its elastic limit.
  const limitX =
    state.connect === 'parallel'
      ? Math.min(...list.map((sp) => sp.dlMax))
      : Math.min(...list.map((sp) => sp.k * sp.dlMax)) / keq;
  const room =
    state.connect === 'parallel'
      ? Math.min(...list.map(coilRoom))
      : list.reduce((s, sp) => s + coilRoom(sp), 0);
  const Xmax = compress
    ? room
    : Math.max(1e-4, Xnow * 1.3, state.limits ? Math.min(limitX * 1.6, 100) : Xnow * 1.3 || 0.1);
  const pts = Array.from({ length: 81 }, (_, i) => {
    const x = (Xmax * i) / 80;
    return { x: x * 100, y: forceFor(list, state.connect, x, compress, state.limits) };
  });
  // Closed coils: the stop takes any extra force, the line goes straight up at the stop.
  if (compress && state.limits)
    pts.push({ x: Xmax * 100, y: Math.max(force, pts[pts.length - 1]!.y) * 1.25 });

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <Drawing state={state} values={values} sets={sets} hideScale={lengthHidden} t={t} />
        {free && state.load === 'mass' && !compress ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('weights')}>
            {WEIGHTS.map((w) => (
              <button
                key={w}
                type="button"
                className="min-h-11 rounded-md border border-border bg-bg px-3 text-sm hover:bg-surface"
                onClick={() => set({ m: Number((state.m + w).toFixed(3)) })}
                data-testid={`spring-add-${w * 1000}`}
              >
                {w < 1 ? `+${w * 1000} ${u('g')}` : `+${w} ${u('kg')}`}
              </button>
            ))}
            <button
              type="button"
              className="min-h-11 rounded-md border border-border bg-bg px-3 text-sm hover:bg-surface"
              onClick={() => set({ m: 0 })}
              data-testid="spring-unload"
            >
              {t('unload')}
            </button>
          </div>
        ) : null}
        {ruined ? (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-danger p-3 text-sm">
            <p data-testid="spring-ruined">
              {t('ruined', {
                list: sets
                  .flatMap((x, i) =>
                    x > 0 ? [t('ruinedOne', { n: i + 1, set: fmtNum(x * 100, 2) })] : [],
                  )
                  .join('; '),
              })}
            </p>
            <button
              type="button"
              className="min-h-11 rounded-md border border-border bg-bg px-3 hover:bg-surface"
              onClick={() => setSets(NO_SET)}
              data-testid="spring-replace"
            >
              {t('replace')}
            </button>
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <InstrumentDial
            name={t('dynamometer')}
            symbol="F"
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
          <Readout label={t('ruler')} testId="spring-ruler">
            {ruined && !compress && !lengthHidden
              ? `${fmtNum(setTotal * 100, 2)} ${u('cm')}`
              : cm('dl')}
          </Readout>
          <Readout label={t('length')} testId="spring-length">
            {ruined && !compress && !lengthHidden
              ? `${fmtNum((natural + setTotal) * 100, 2)} ${u('cm')}`
              : cm('L')}
          </Readout>
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="sp-params">
        <h2 id="sp-params" className="text-sm font-semibold">
          {t('params')}
        </h2>
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label={t('connect')}
            value={state.connect}
            options={SPRING_CONNECTS.map((c) => ({ value: c, label: t(`connects.${c}`) }))}
            onChange={setConnect}
            testId="spring-connect"
          />
          {state.connect !== 'single' ? (
            <Select
              label={t('count')}
              value={String(state.springs.length)}
              options={['2', '3'].map((n) => ({ value: n, label: n }))}
              onChange={(n) => setCount(Number(n))}
              testId="spring-count"
            />
          ) : null}
          <Select
            label={t('dir')}
            value={state.dir}
            options={(['stretch', 'compress'] as const).map((d) => ({
              value: d,
              label: t(`dirs.${d}`),
            }))}
            onChange={(dir) => set({ dir })}
            testId="spring-dir"
          />
          <Select
            label={t('load')}
            value={state.load}
            options={SPRING_LOADS.map((l) => ({ value: l, label: t(`loads.${l}`) }))}
            onChange={(load) => set({ load })}
            testId="spring-load"
          />
          {state.load === 'mass' ? (
            <Select
              label="g"
              value={String(state.g)}
              options={G_CHOICES.map((g) => ({
                value: String(g),
                label: `${fmtNum(g, 1)} ${u('mps2')}`,
              }))}
              onChange={(g) => set({ g: Number(g) })}
              testId="spring-g"
            />
          ) : null}
        </div>
        <p className="text-xs text-text-muted">{t(`connectHint.${state.connect}`)}</p>
        <div className="flex flex-wrap gap-2">
          {state.load === 'mass' ? (
            <NumField
              label={t('m')}
              unit={u('kg')}
              value={conceal('m') ? undefined : state.m}
              max={1e4}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ m: v })}
              testId="spring-m"
            />
          ) : null}
          {state.load === 'force' ? (
            <NumField
              label={t('F')}
              unit={u('N')}
              value={conceal('F') ? undefined : state.F}
              max={1e6}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ F: v })}
              testId="spring-F"
            />
          ) : null}
          {state.load === 'dl' || state.kUnknown ? (
            <NumField
              label={t('dl')}
              unit={u('cm')}
              value={conceal('dl') ? undefined : Number((state.dl * 100).toPrecision(6))}
              max={10_000}
              allowEmpty={false}
              onChange={(v) => v !== undefined && set({ dl: v / 100 })}
              testId="spring-dl"
            />
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          {list.map((sp, i) => (
            <fieldset
              key={i}
              className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2"
            >
              <legend className="px-1 text-xs text-text-muted">{t('spring', { n: i + 1 })}</legend>
              <NumField
                label={t('k')}
                unit={u('Nm')}
                value={
                  (i === 0 && state.kUnknown) || conceal(i === 0 ? 'k1' : 'k') ? undefined : sp.k
                }
                min={1}
                max={SPRING_K_MAX}
                allowEmpty={false}
                onChange={(v) =>
                  v !== undefined && !(i === 0 && state.kUnknown) && setSpring(i, { k: v })
                }
                testId={`spring-k${i + 1}`}
              />
              <NumField
                label={t('L0')}
                unit={u('cm')}
                value={Number((sp.L0 * 100).toPrecision(6))}
                min={1}
                max={1000}
                allowEmpty={false}
                onChange={(v) => v !== undefined && setSpring(i, { L0: v / 100 })}
                testId={`spring-L0-${i + 1}`}
              />
              {state.limits ? (
                <NumField
                  label={t('dlMax')}
                  unit={u('cm')}
                  value={Number((sp.dlMax * 100).toPrecision(6))}
                  min={0.1}
                  max={10_000}
                  allowEmpty={false}
                  onChange={(v) => v !== undefined && setSpring(i, { dlMax: v / 100 })}
                  testId={`spring-dlMax-${i + 1}`}
                />
              ) : null}
            </fieldset>
          ))}
        </div>
        {state.limits ? null : <p className="text-xs text-text-muted">{t('noLimits')}</p>}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t('results')}</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="spring-values">
          <Readout label={t('value.F')} testId="readout-F">
            {readout('F', u('N'))}
          </Readout>
          <Readout label={t('value.k')} testId="readout-k">
            {readout('k', u('Nm'))}
          </Readout>
          {values.k1 !== undefined ? (
            <Readout label={t('value.k1')} testId="readout-k1">
              {readout('k1', u('Nm'))}
            </Readout>
          ) : null}
          <Readout label={t('value.dl')} testId="readout-dl">
            {cm('dl')}
          </Readout>
          {list.length > 1
            ? list.map((_, i) => (
                <Readout
                  key={i}
                  label={t('value.each', { n: i + 1 })}
                  testId={`readout-spring-${i + 1}`}
                >
                  {conceal(`dl${i + 1}`) || conceal(`F${i + 1}`)
                    ? '?'
                    : `${fmtNum(values[`dl${i + 1}`]! * 100, 2)} ${u('cm')}, ${fmtNum(values[`F${i + 1}`]!, 2)} ${u('N')}`}
                </Readout>
              ))
            : null}
          <Readout label={t('value.E')} testId="readout-E">
            {readout('E', u('J'), 3)}
          </Readout>
          {values.W !== undefined ? (
            <Readout label={t('value.W')} testId="readout-W">
              {readout('W', u('J'), 3)}
            </Readout>
          ) : null}
        </div>
      </section>

      {solved && !chartHidden ? (
        <GameChart
          title={t('chart')}
          xLabel={`Δl, ${u('cm')}`}
          yLabel={`F, ${u('N')}`}
          series={pts}
          xMax={Xmax * 100}
          yMax={Math.max(1e-6, ...pts.map((p) => p.y), force)}
          marker={Xnow <= Xmax ? { x: Xnow * 100, y: force } : undefined}
          description={t(compress ? 'chartTextCompress' : 'chartText')}
        />
      ) : null}
    </div>
  );
}

// ---------- drawing

/** A zigzag spring from (x, y1) to (x, y2): the coils crowd together as it is compressed. */
function coil(x: number, y1: number, y2: number, w: number, turns = 10) {
  const n = turns * 2;
  const lead = Math.min(8, Math.abs(y2 - y1) * 0.1);
  const dir = y2 > y1 ? 1 : -1;
  const a = y1 + dir * lead;
  const b = y2 - dir * lead;
  const pts = [`${x},${y1}`, `${x},${a}`];
  for (let i = 0; i < n; i++) {
    const y = a + ((b - a) * (i + 0.5)) / n;
    pts.push(`${x + (i % 2 === 0 ? w : -w)},${y}`);
  }
  pts.push(`${x},${b}`, `${x},${y2}`);
  return pts.join(' ');
}

function Drawing({
  state,
  values,
  sets,
  hideScale,
  t,
}: {
  state: SpringsState;
  values: Record<string, number>;
  sets: number[];
  hideScale: boolean;
  t: T;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = 340;
  const list = activeSprings(state);
  const compress = state.dir === 'compress';
  const solved = values.F !== undefined;
  // Deformation of each spring as drawn: with a hidden length a neutral stretch, so the picture
  // does not give the answer away.
  const drawn = list.map((sp, i) => {
    if (!solved) return 0;
    if (hideScale) return sp.L0 * 0.3;
    const x = values[`dl${i + 1}`] ?? 0;
    return compress ? x : Math.max(x, sets[i] ?? 0);
  });
  const lengths = list.map((sp, i) => sp.L0 + (compress ? -1 : 1) * drawn[i]!);
  const series = state.connect !== 'parallel';
  const total = series ? lengths.reduce((s, x) => s + x, 0) : Math.max(...lengths);
  const natural = series
    ? list.reduce((s, sp) => s + sp.L0, 0)
    : Math.max(...list.map((sp) => sp.L0));
  // Pixels per metre: the free system fills about half of the height, a long stretch is drawn smaller.
  const span = H - 110;
  const PX = span / Math.max(natural * 1.8, total * 1.05);
  const cx = W / 2;
  const top = 26;
  const floor = H - 22;
  const broken = (i: number) =>
    !compress &&
    state.limits &&
    ((sets[i] ?? 0) > 0 || (values[`dl${i + 1}`] ?? 0) > list[i]!.dlMax);
  const tone = (i: number) => (broken(i) ? 'stroke-danger' : 'stroke-accent');
  const w = 12;
  const springEls: React.ReactNode[] = [];
  let endY: number;

  if (!compress) {
    // Hanging from the stand.
    if (series) {
      let y = top;
      list.forEach((_, i) => {
        const y2 = y + lengths[i]! * PX;
        springEls.push(
          <polyline
            key={i}
            points={coil(cx, y, y2, w)}
            className={`fill-none ${tone(i)}`}
            strokeWidth={2}
            data-testid={`spring-${i + 1}`}
            data-broken={broken(i) ? 'true' : undefined}
          />,
          <text
            key={`l${i}`}
            x={cx + w + 6}
            y={(y + y2) / 2 + 4}
            className="fill-text-muted text-xs"
          >
            {`k${'₁₂₃'[i]}`}
          </text>,
        );
        if (i < list.length - 1)
          springEls.push(<circle key={`j${i}`} cx={cx} cy={y2} r={3} className="fill-text" />);
        y = y2;
      });
      endY = y;
    } else {
      const gap = 34;
      const x0 = cx - (gap * (list.length - 1)) / 2;
      endY = top + total * PX;
      list.forEach((_, i) => {
        const x = x0 + i * gap;
        springEls.push(
          <polyline
            key={i}
            points={coil(x, top, top + lengths[i]! * PX, w * 0.8)}
            className={`fill-none ${tone(i)}`}
            strokeWidth={2}
            data-testid={`spring-${i + 1}`}
            data-broken={broken(i) ? 'true' : undefined}
          />,
          <line
            key={`c${i}`}
            x1={x}
            y1={top + lengths[i]! * PX}
            x2={x}
            y2={endY}
            className="stroke-text"
            strokeWidth={1.2}
          />,
        );
      });
      springEls.push(
        <rect
          key="bar"
          x={x0 - 10}
          y={endY - 2}
          width={gap * (list.length - 1) + 20}
          height={4}
          className="fill-text"
        />,
      );
    }
  } else {
    // Standing on the table, the load presses from above.
    if (series) {
      let y = floor;
      list.forEach((_, i) => {
        const y2 = y - lengths[i]! * PX;
        springEls.push(
          <polyline
            key={i}
            points={coil(cx, y, y2, w)}
            className="fill-none stroke-accent"
            strokeWidth={2}
            data-testid={`spring-${i + 1}`}
          />,
        );
        if (i < list.length - 1)
          springEls.push(<circle key={`j${i}`} cx={cx} cy={y2} r={3} className="fill-text" />);
        y = y2;
      });
      endY = y;
    } else {
      const gap = 34;
      const x0 = cx - (gap * (list.length - 1)) / 2;
      endY = floor - total * PX;
      list.forEach((_, i) => {
        const x = x0 + i * gap;
        springEls.push(
          <polyline
            key={i}
            points={coil(x, floor, floor - lengths[i]! * PX, w * 0.8)}
            className="fill-none stroke-accent"
            strokeWidth={2}
            data-testid={`spring-${i + 1}`}
          />,
        );
      });
      springEls.push(
        <rect
          key="bar"
          x={x0 - 10}
          y={endY - 2}
          width={gap * (list.length - 1) + 20}
          height={4}
          className="fill-text"
        />,
      );
    }
  }

  // The load: a weight, a hand with a force, or a hand that sets the stretch.
  const s = Math.max(22, Math.min(46, 18 + Math.cbrt(Math.max(state.m, 0.01)) * 18));
  let loadEl: React.ReactNode = null;
  if (state.load === 'mass' && state.m > 0) {
    const y = compress ? endY - s : endY;
    loadEl = (
      <g data-testid="spring-weight">
        {compress ? null : (
          <line x1={cx} y1={endY} x2={cx} y2={endY + 6} className="stroke-text" strokeWidth={1.6} />
        )}
        <rect
          x={cx - s / 2}
          y={compress ? y : y + 6}
          width={s}
          height={s}
          rx={3}
          className="fill-info"
        />
        <text
          x={cx + s / 2 + 8}
          y={(compress ? y : y + 6) + s / 2 + 4}
          className="fill-text text-xs font-semibold"
        >
          {`m = ${fmtNum(state.m, 3)}`}
        </text>
      </g>
    );
  } else if (state.load !== 'mass') {
    const len = 34;
    const y1 = endY;
    const y2 = compress ? endY - len : endY + len;
    loadEl = (
      <g data-testid="spring-hand">
        <line
          x1={cx}
          y1={y2}
          x2={cx}
          y2={y1}
          className="stroke-warning"
          strokeWidth={2.5}
          markerEnd="url(#sp-arrow)"
        />
        <circle cx={cx} cy={y2} r={7} className="fill-warning" />
        <text x={cx + 12} y={(y1 + y2) / 2 + 4} className="fill-text text-xs">
          {state.load === 'force' ? `F = ${fmtNum(state.F, 3)}` : t('hand')}
        </text>
      </g>
    );
  }

  // A ruler in centimetres next to the springs, its zero at the free end.
  const rx = cx - 90;
  const zero = compress ? floor - natural * PX : top + natural * PX;
  const step = PX * 0.01 >= 6 ? 0.01 : PX * 0.05 >= 6 ? 0.05 : PX * 0.1 >= 6 ? 0.1 : 1;
  const ticks: React.ReactNode[] = [];
  if (!hideScale) {
    // Ticks go down from the free end: the deformation is read off downwards.
    const n = Math.min(200, Math.floor((floor - zero) / (step * PX)));
    for (let i = 0; i <= n; i++) {
      const y = zero + i * step * PX;
      if (y < top || y > floor) continue;
      const major = i % (step === 0.01 ? 5 : 2) === 0;
      ticks.push(
        <g key={i}>
          <line
            x1={rx}
            y1={y}
            x2={rx + (major ? 12 : 6)}
            y2={y}
            className="stroke-text"
            strokeWidth={1}
          />
          {major ? (
            <text x={rx - 4} y={y + 4} textAnchor="end" className="fill-text-muted text-[10px]">
              {fmtNum(Math.abs(i * step * 100), 1)}
            </text>
          ) : null}
        </g>,
      );
    }
  }

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={t('sceneLabel')}
        data-testid="spring-scene"
      >
        <defs>
          <marker
            id="sp-arrow"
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
        {compress ? (
          <line
            x1={cx - 120}
            y1={floor}
            x2={cx + 120}
            y2={floor}
            className="stroke-text-muted"
            strokeWidth={4}
          />
        ) : (
          <>
            <line
              x1={cx - 70}
              y1={top}
              x2={cx + 70}
              y2={top}
              className="stroke-text-muted"
              strokeWidth={5}
            />
            <line
              x1={cx + 70}
              y1={top}
              x2={cx + 70}
              y2={floor}
              className="stroke-text-muted"
              strokeWidth={4}
            />
            <line
              x1={cx + 30}
              y1={floor}
              x2={cx + 110}
              y2={floor}
              className="stroke-text-muted"
              strokeWidth={4}
            />
          </>
        )}
        {hideScale ? null : (
          <g data-testid="spring-ruler-scale">
            <rect
              x={rx}
              y={top}
              width={14}
              height={floor - top}
              className="fill-bg stroke-border"
            />
            {ticks}
            <line
              x1={rx + 14}
              y1={zero}
              x2={cx - 16}
              y2={zero}
              className="stroke-text-muted"
              strokeDasharray="3 3"
            />
          </g>
        )}
        {springEls}
        {loadEl}
      </svg>
    </div>
  );
}
