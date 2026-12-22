'use client';

import {
  MOTION_MODES,
  solveWord,
  wordLab,
  WORD_SCENES,
  type WordScene,
  type WordState,
} from '@knj/algebra';
import { fmtNum, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { Readout, ToolButton } from './geometry/shared';
import { KitFrame, type KitViewProps } from './kit-frame';
import { NumField } from './num-field';

type T = ReturnType<typeof useTranslations<'labs.kit.word'>>;
type Motion = WordState['motion'];
type Work = WordState['work'];
type Mix = WordState['mixture'];
type Pct = WordState['percent'];

/** Ready-made situations of each scene (free mode). */
const PRESETS: Record<WordScene, Record<string, Partial<WordState>>> = {
  motion: {
    towards: { motion: { mode: 'towards', s: 280, v1: 60, v2: 80, delay: 0, u: 3, t: 1 } },
    late: { motion: { mode: 'towards', s: 340, v1: 60, v2: 80, delay: 1, u: 3, t: 1 } },
    apart: { motion: { mode: 'apart', s: 20, v1: 15, v2: 12, delay: 0, u: 3, t: 2 } },
    chase: { motion: { mode: 'chase', s: 0, v1: 12, v2: 36, delay: 2, u: 3, t: 2 } },
    river: { motion: { mode: 'river', s: 36, v1: 15, v2: 0, delay: 0, u: 3, t: 1 } },
  },
  work: {
    pipes: { work: { mode: 'times', a: 3, b: 6, drain: false, head: 0, job: 60, t: 1 } },
    drain: { work: { mode: 'times', a: 4, b: 12, drain: true, head: 0, job: 60, t: 2 } },
    teams: { work: { mode: 'times', a: 12, b: 6, drain: false, head: 3, job: 60, t: 3 } },
    rates: { work: { mode: 'rates', a: 12, b: 8, drain: false, head: 0, job: 100, t: 2 } },
  },
  mixture: {
    dilute: { mixture: { m1: 4, p1: 30, m2: 1, p2: 0, evap: 0, target: 10 } },
    mix: { mixture: { m1: 2, p1: 40, m2: 3, p2: 10, evap: 0, target: 20 } },
    evaporate: { mixture: { m1: 400, p1: 10, m2: 0, p2: 0, evap: 0, target: 20 } },
    alloy: { mixture: { m1: 10, p1: 20, m2: 0, p2: 0, evap: 0, target: 50 } },
  },
  percent: {
    chain: { percent: { mode: 'chain', c: 1000, p1: 20, p2: -20, years: 1, compound: true } },
    deposit: {
      percent: { mode: 'deposit', c: 100000, p1: 10, p2: 0, years: 3, compound: true },
    },
    reverse: { percent: { mode: 'reverse', c: 800, p1: -20, p2: 0, years: 1, compound: true } },
  },
};

/** Results of each scene in the order they are shown. */
function resultKeys(state: WordState): string[] {
  if (state.scene === 'motion') {
    const m = state.motion.mode;
    if (m === 'towards') return ['vRel', 'tMeet', 'xMeet', 'dist'];
    if (m === 'apart') return ['vRel', 'dist'];
    if (m === 'chase') return ['vRel', 'tCatch', 'tMeet', 'xCatch', 'dist'];
    return ['vDown', 'vUp', 'tDown', 'tUp', 'tRound', 'vAvg'];
  }
  if (state.scene === 'work')
    // With a drain the «share of the first» exceeds 100 %: it is not shown.
    return [
      'rJoint',
      ...(state.work.head > 0 ? ['tRest', 'tTotal'] : ['tJoint']),
      ...(state.work.drain ? [] : ['part1']),
      'done',
    ];
  if (state.scene === 'mixture')
    return ['substance', 'mass', 'q', 'addWater', 'evapNeed', 'addPure'];
  const m = state.percent.mode;
  if (m === 'chain') return state.percent.p2 !== 0 ? ['c1', 'c2', 'total'] : ['c1', 'total'];
  if (m === 'deposit') return ['final', 'interest'];
  return ['base'];
}

/** Input fields of each scene (what a task gives). */
function inputKeys(state: WordState): string[] {
  if (state.scene === 'motion') {
    const m = state.motion.mode;
    if (m === 'river') return ['s', 'v1', 'u'];
    return ['s', 'v1', 'v2', 'delay'];
  }
  if (state.scene === 'work')
    return state.work.mode === 'rates' ? ['a', 'b', 'job', 'head'] : ['a', 'b', 'head'];
  if (state.scene === 'mixture') return ['m1', 'p1', 'm2', 'p2', 'evap', 'target'];
  const m = state.percent.mode;
  if (m === 'chain') return ['c', 'p1', 'p2'];
  if (m === 'deposit') return ['c', 'p1', 'years'];
  return ['c', 'p1'];
}

/** М-14 «Текстовые задачи»: the situation of a word problem as a model (ADR-0017). */
export default function WordLab(props: KitViewProps<WordState>) {
  const t = useTranslations('labs.kit.word');
  return (
    <KitFrame
      lab={wordLab}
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
  state: WordState;
  setState: (s: WordState) => void;
  values: Record<string, number>;
  hidden: string | null;
  t: T;
}) {
  const sol = solveWord(state);
  const sub = state[state.scene] as Record<string, unknown>;
  const setSub = (p: Record<string, unknown>) =>
    setState({ ...state, [state.scene]: { ...sub, ...p } } as WordState);
  // In a task every result of the scene stays hidden until the answer is accepted: one result
  // gives another away (the meeting time and the meeting point).
  const show = (k: string) =>
    hidden !== null ? '?' : values[k] === undefined ? '—' : fmtNum(values[k]!, 4);
  const field = (k: string) =>
    (state.scene === 'work' && state.work.mode === 'rates' && (k === 'a' || k === 'b')
      ? `workRates.${k}`
      : `${state.scene}.${k}`) as Parameters<T>[0];
  const presetOf = Object.entries(PRESETS[state.scene]).find(
    ([, p]) => JSON.stringify(p[state.scene]) === JSON.stringify(sub),
  )?.[0];
  const mode = (sub.mode as string | undefined) ?? null;

  return (
    <div className="flex flex-col gap-5" data-testid="word-lab">
      {hidden === null ? (
        <>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('sceneLabel')}>
            {WORD_SCENES.map((s) => (
              <ToolButton
                key={s}
                active={state.scene === s}
                testId={`word-scene-${s}`}
                onClick={() => setState({ ...state, scene: s })}
              >
                {t(`scene.${s}`)}
              </ToolButton>
            ))}
          </div>
          <section className="flex flex-col gap-2" aria-label={t('presetsLabel')}>
            <h3 className="text-sm font-semibold">{t('presetsLabel')}</h3>
            <div className="flex flex-wrap gap-2">
              {Object.keys(PRESETS[state.scene]).map((k) => (
                <ToolButton
                  key={k}
                  active={presetOf === k}
                  testId={`word-preset-${k}`}
                  onClick={() =>
                    setState({
                      ...wordLab.defaultState(),
                      ...PRESETS[state.scene][k],
                      scene: state.scene,
                    })
                  }
                >
                  {t(`preset.${state.scene}.${k}` as Parameters<T>[0])}
                </ToolButton>
              ))}
            </div>
          </section>
          {state.scene === 'motion' ? (
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('modeLabel')}>
              {MOTION_MODES.map((m) => (
                <ToolButton
                  key={m}
                  active={mode === m}
                  testId={`word-mode-${m}`}
                  onClick={() => setSub({ mode: m })}
                >
                  {t(`motionMode.${m}`)}
                </ToolButton>
              ))}
            </div>
          ) : state.scene === 'work' ? (
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('modeLabel')}>
                {(['times', 'rates'] as const).map((m) => (
                  <ToolButton
                    key={m}
                    active={mode === m}
                    testId={`word-mode-${m}`}
                    onClick={() => setSub({ mode: m })}
                  >
                    {t(`workMode.${m}`)}
                  </ToolButton>
                ))}
              </div>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={state.work.drain}
                  onChange={(e) => setSub({ drain: e.target.checked })}
                  data-testid="word-drain"
                />
                {t('drain')}
              </label>
            </div>
          ) : state.scene === 'percent' ? (
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('modeLabel')}>
                {(['chain', 'deposit', 'reverse'] as const).map((m) => (
                  <ToolButton
                    key={m}
                    active={mode === m}
                    testId={`word-mode-${m}`}
                    onClick={() => setSub({ mode: m })}
                  >
                    {t(`percentMode.${m}`)}
                  </ToolButton>
                ))}
              </div>
              {state.percent.mode === 'deposit' ? (
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={state.percent.compound}
                    onChange={(e) => setSub({ compound: e.target.checked })}
                    data-testid="word-compound"
                  />
                  {t('compound')}
                </label>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      <p className="text-sm text-text-muted" data-testid="word-situation">
        {t(
          `situation.${state.scene === 'motion' ? state.motion.mode : state.scene === 'percent' ? state.percent.mode : state.scene}`,
        )}
      </p>

      {state.scene === 'motion' ? (
        <MotionView
          m={state.motion}
          sol={sol}
          hidden={hidden}
          t={t}
          onTime={(x) => setSub({ t: x })}
        />
      ) : state.scene === 'work' ? (
        <WorkView w={state.work} sol={sol} hidden={hidden} t={t} onTime={(x) => setSub({ t: x })} />
      ) : state.scene === 'mixture' ? (
        <MixView m={state.mixture} q={values.q} hidden={hidden} t={t} />
      ) : (
        <PctView p={state.percent} values={values} hidden={hidden} t={t} />
      )}

      <section className="flex flex-col gap-2" aria-labelledby="word-given">
        <h2 id="word-given" className="text-sm font-semibold">
          {t('givenTitle')}
        </h2>
        {hidden === null ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {inputKeys(state).map((k) => (
              <NumField
                key={k}
                label={t(`field.${field(k)}` as Parameters<T>[0])}
                value={sub[k] as number}
                allowEmpty={false}
                min={state.scene === 'percent' && (k === 'p1' || k === 'p2') ? -100 : 0}
                max={k === 'years' ? 50 : 1e6}
                onChange={(v) =>
                  v !== undefined && setSub({ [k]: k === 'years' ? Math.round(v) : v })
                }
                testId={`word-${k}`}
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="word-given-list">
            {inputKeys(state)
              .filter(
                (k) =>
                  k !== 'target' ||
                  hidden === 'addWater' ||
                  hidden === 'evapNeed' ||
                  hidden === 'addPure',
              )
              .filter((k) => !(['delay', 'head', 'evap', 'p2'].includes(k) && !sub[k]))
              .map((k) => (
                <Readout
                  key={k}
                  label={t(`field.${field(k)}` as Parameters<T>[0])}
                  testId={`word-given-${k}`}
                >
                  {fmtNum(sub[k] as number, 4)}
                </Readout>
              ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="word-results">
        <h2 id="word-results" className="text-sm font-semibold">
          {t('resultsTitle')}
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {resultKeys(state).map((k) => (
            <Readout key={k} label={t(`value.${k}` as Parameters<T>[0])} testId={`readout-${k}`}>
              {show(k)}
            </Readout>
          ))}
        </div>
      </section>
    </div>
  );
}

const ACC = 'stroke-accent';
const BLUE = '#2563a8';

function TimeSlider({
  value,
  max,
  onChange,
  t,
}: {
  value: number;
  max: number;
  onChange: (x: number) => void;
  t: T;
}) {
  const top = Math.max(max, value);
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span>{t('time', { t: fmtNum(value, 3) })}</span>
      <input
        type="range"
        min={0}
        max={top}
        step={top / 200}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--color-accent)]"
        data-testid="word-time"
      />
    </label>
  );
}

function MotionView({
  m,
  sol,
  hidden,
  t,
  onTime,
}: {
  m: Motion;
  sol: ReturnType<typeof solveWord>;
  hidden: string | null;
  t: T;
  onTime: (x: number) => void;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(560);
  const pos = sol.pos;
  const tEnd = Math.max(sol.tEnd, 0.1);
  const samples = Array.from({ length: 81 }, (_, i) => (tEnd * i) / 80);
  const xs = pos ? samples.flatMap((x) => pos(x)) : [0, m.s];
  const x0 = Math.min(0, ...xs);
  const x1 = Math.max(m.s, ...xs, x0 + 1);
  const pad = 28;
  const X = (x: number) => pad + ((x - x0) / (x1 - x0)) * (W - 2 * pad);
  const now = pos ? pos(Math.min(m.t, tEnd * 2)) : null;
  const meet = hidden === null ? (sol.values.tMeet ?? null) : null;
  // The chart x(t): time to the right, the distance from A up.
  const H = Math.round(Math.min(260, Math.max(180, W * 0.4)));
  const cx = (x: number) => 44 + (x / tEnd) * (W - 60);
  const cy = (x: number) => H - 28 - ((x - x0) / (x1 - x0)) * (H - 44);
  const path = (i: 0 | 1) =>
    pos ? samples.map((x, j) => `${j ? 'L' : 'M'}${cx(x)},${cy(pos(x)[i])}`).join('') : '';
  const second = m.mode === 'river' ? t('raft') : t('second');

  return (
    <div ref={ref} className="flex flex-col gap-3">
      <svg
        viewBox={`0 0 ${W} 90`}
        className="w-full rounded-md border border-border bg-surface"
        role="img"
        aria-label={t('roadLabel')}
        data-testid="word-road"
      >
        {m.mode === 'river' ? (
          <rect x={0} y={34} width={W} height={22} fill={BLUE} opacity={0.12} />
        ) : null}
        <line x1={X(x0)} x2={X(x1)} y1={45} y2={45} className="stroke-border" strokeWidth={3} />
        {[0, m.mode === 'chase' ? null : m.s].map((x, i) =>
          x === null ? null : (
            <g key={i}>
              <line x1={X(x)} x2={X(x)} y1={36} y2={54} className="stroke-text" strokeWidth={2} />
              <text x={X(x)} y={76} textAnchor="middle" className="fill-text text-sm font-semibold">
                {i ? 'B' : 'A'}
              </text>
            </g>
          ),
        )}
        {meet !== null && pos ? (
          <line
            x1={X(pos(meet)[0])}
            x2={X(pos(meet)[0])}
            y1={20}
            y2={60}
            className={ACC}
            strokeDasharray="4 3"
            data-testid="word-meet-mark"
          />
        ) : null}
        {now ? (
          <>
            <circle
              cx={X(now[0])}
              cy={45}
              r={8}
              className="fill-accent"
              data-testid="word-body-1"
            />
            <rect
              x={X(now[1]) - 7}
              y={38}
              width={14}
              height={14}
              rx={3}
              fill={BLUE}
              data-testid="word-body-2"
            />
          </>
        ) : null}
        <text x={8} y={18} className="fill-text text-xs">
          {t('legend', { first: t('first'), second })}
        </text>
      </svg>

      <TimeSlider value={m.t} max={tEnd} onChange={onTime} t={t} />

      {pos ? (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full rounded-md border border-border bg-surface"
          role="img"
          aria-label={t('chartLabel')}
          data-testid="word-chart"
        >
          <line x1={44} x2={W - 12} y1={H - 28} y2={H - 28} className="stroke-text" />
          <line x1={44} x2={44} y1={12} y2={H - 28} className="stroke-text" />
          <text x={W - 14} y={H - 10} textAnchor="end" className="fill-text text-xs">
            {t('axisT')}
          </text>
          <text x={40} y={20} textAnchor="end" className="fill-text text-xs">
            {t('axisX')}
          </text>
          <path d={path(0)} fill="none" className={ACC} strokeWidth={2.5} />
          <path d={path(1)} fill="none" stroke={BLUE} strokeWidth={2.5} />
          <line
            x1={cx(Math.min(m.t, tEnd))}
            x2={cx(Math.min(m.t, tEnd))}
            y1={12}
            y2={H - 28}
            className="stroke-text-muted"
            strokeDasharray="3 3"
          />
          {meet !== null ? (
            <circle
              cx={cx(meet)}
              cy={cy(pos(meet)[0])}
              r={5}
              className="fill-text"
              data-testid="word-meet-point"
            />
          ) : null}
        </svg>
      ) : null}
    </div>
  );
}

function WorkView({
  w,
  sol,
  hidden,
  t,
  onTime,
}: {
  w: Work;
  sol: ReturnType<typeof solveWord>;
  hidden: string | null;
  t: T;
  onTime: (x: number) => void;
}) {
  // The level is computed at the slider's time and shown even in a task: it is the situation, the
  // asked time is not marked.
  const job = w.mode === 'times' ? 1 : w.job;
  const r1 = w.mode === 'times' ? 1 / Math.max(w.a, 1e-9) : w.a;
  const r2 = (w.mode === 'times' ? 1 / Math.max(w.b, 1e-9) : w.b) * (w.drain ? -1 : 1);
  const head = Math.min(job, r1 * w.head);
  const done = Math.max(
    0,
    Math.min(job, w.t <= w.head ? r1 * w.t : head + (r1 + r2) * (w.t - w.head)),
  );
  const frac = done / job;
  const both = w.t > w.head;
  return (
    <div className="flex flex-col gap-3">
      <svg
        viewBox="0 0 320 200"
        className="mx-auto w-full max-w-md rounded-md border border-border bg-surface"
        role="img"
        aria-label={t('tankLabel')}
        data-testid="word-tank"
        data-level={Math.round(frac * 1000) / 10}
      >
        <rect
          x={110}
          y={40}
          width={100}
          height={130}
          className="fill-none stroke-text"
          strokeWidth={2}
        />
        <rect
          x={112}
          y={168 - 126 * frac}
          width={96}
          height={126 * frac}
          fill={BLUE}
          opacity={0.35}
        />
        <path d="M60,30 H120 V44" className="fill-none stroke-accent" strokeWidth={6} />
        <text x={60} y={22} className="fill-text text-xs">
          {t('first')}
        </text>
        {w.drain ? (
          <path
            d="M200,170 V182 H260"
            fill="none"
            stroke={BLUE}
            strokeWidth={6}
            opacity={both ? 1 : 0.3}
          />
        ) : (
          <path
            d="M260,30 H200 V44"
            fill="none"
            stroke={BLUE}
            strokeWidth={6}
            opacity={both ? 1 : 0.3}
          />
        )}
        <text x={220} y={w.drain ? 196 : 22} className="fill-text text-xs">
          {t('second')}
        </text>
        <text x={160} y={110} textAnchor="middle" className="fill-text text-sm font-semibold">
          {hidden === 'done' ? '?' : `${fmtNum(frac * 100, 3)} %`}
        </text>
      </svg>
      <TimeSlider value={w.t} max={Math.max(sol.tEnd, 1)} onChange={onTime} t={t} />
    </div>
  );
}

function Beaker({
  x,
  mass,
  p,
  top,
  label,
  testId,
}: {
  x: number;
  mass: number;
  p: number | null;
  top: number;
  label: string;
  testId: string;
}) {
  const h = top > 0 ? (120 * mass) / top : 0;
  const hs = p === null ? 0 : (h * p) / 100;
  return (
    <g data-testid={testId}>
      <rect
        x={x}
        y={30}
        width={70}
        height={124}
        className="fill-none stroke-text"
        strokeWidth={2}
      />
      <rect x={x + 2} y={152 - h} width={66} height={h} fill={BLUE} opacity={0.18} />
      <rect x={x + 2} y={152 - hs} width={66} height={hs} className="fill-accent" opacity={0.7} />
      <text x={x + 35} y={176} textAnchor="middle" className="fill-text text-xs">
        {label}
      </text>
    </g>
  );
}

function MixView({
  m,
  q,
  hidden,
  t,
}: {
  m: Mix;
  q: number | undefined;
  hidden: string | null;
  t: T;
}) {
  const M = m.m1 + m.m2 - m.evap;
  const top = Math.max(m.m1, m.m2, M, 1e-9);
  const qq = hidden === null && q !== undefined ? q : null;
  return (
    <svg
      viewBox="0 0 320 190"
      className="mx-auto w-full max-w-md rounded-md border border-border bg-surface"
      role="img"
      aria-label={t('mixLabel')}
      data-testid="word-mix"
    >
      <Beaker
        x={14}
        mass={m.m1}
        p={m.p1}
        top={top}
        label={`${fmtNum(m.m1, 4)} · ${fmtNum(m.p1, 3)} %`}
        testId="word-beaker-1"
      />
      <text x={96} y={95} className="fill-text text-lg">
        +
      </text>
      <Beaker
        x={112}
        mass={m.m2}
        p={m.p2}
        top={top}
        label={`${fmtNum(m.m2, 4)} · ${fmtNum(m.p2, 3)} %`}
        testId="word-beaker-2"
      />
      <text x={194} y={95} className="fill-text text-lg">
        =
      </text>
      <Beaker
        x={212}
        mass={Math.max(M, 0)}
        p={qq}
        top={top}
        label={`${hidden === 'mass' ? '?' : fmtNum(Math.max(M, 0), 4)} · ${qq === null ? '?' : fmtNum(qq, 3)} %`}
        testId="word-beaker-3"
      />
    </svg>
  );
}

function PctView({
  p,
  values,
  hidden,
  t,
}: {
  p: Pct;
  values: Record<string, number>;
  hidden: string | null;
  t: T;
}) {
  const known = hidden === null;
  const k1 = 1 + p.p1 / 100;
  const bars: { label: string; v: number | null }[] =
    p.mode === 'chain'
      ? [
          { label: t('bar.start'), v: p.c },
          { label: t('bar.after', { p: fmtNum(p.p1, 3) }), v: known ? (values.c1 ?? null) : null },
          ...(p.p2 !== 0
            ? [
                {
                  label: t('bar.after', { p: fmtNum(p.p2, 3) }),
                  v: known ? (values.c2 ?? null) : null,
                },
              ]
            : []),
        ]
      : p.mode === 'deposit'
        ? Array.from({ length: Math.min(p.years, 10) + 1 }, (_, i) => ({
            label: t('bar.year', { n: i }),
            v:
              i === 0 || known ? (p.compound ? p.c * k1 ** i : p.c * (1 + (p.p1 * i) / 100)) : null,
          }))
        : [
            { label: t('bar.before'), v: known ? (values.base ?? null) : null },
            { label: t('bar.after', { p: fmtNum(p.p1, 3) }), v: p.c },
          ];
  const top = Math.max(...bars.map((b) => b.v ?? 0), p.c, 1e-9);
  const w = 320 / bars.length;
  return (
    <svg
      viewBox="0 0 320 190"
      className="mx-auto w-full max-w-md rounded-md border border-border bg-surface"
      role="img"
      aria-label={t('barsLabel')}
      data-testid="word-bars"
    >
      {bars.map((b, i) => {
        const h = b.v === null ? 0 : (120 * b.v) / top;
        return (
          <g key={i} data-testid={`word-bar-${i}`}>
            {b.v === null ? (
              <rect
                x={i * w + w * 0.2}
                y={30}
                width={w * 0.6}
                height={122}
                className="fill-none stroke-border"
                strokeDasharray="4 3"
              />
            ) : (
              <rect
                x={i * w + w * 0.2}
                y={152 - h}
                width={w * 0.6}
                height={h}
                className={i ? 'fill-accent' : 'fill-text-muted'}
                opacity={0.75}
              />
            )}
            <text
              x={i * w + w / 2}
              y={b.v === null ? 96 : 146 - h}
              textAnchor="middle"
              className="fill-text text-xs"
            >
              {b.v === null ? '?' : fmtNum(b.v, 5)}
            </text>
            <text x={i * w + w / 2} y={172} textAnchor="middle" className="fill-text text-xs">
              {b.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
