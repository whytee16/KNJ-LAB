'use client';

import {
  dependents,
  GEOMETRY_ASKS,
  type Figure2D,
  type Object2D,
  type PlaneSolution,
  type PlaneState,
  type P2,
} from '@knj/geometry';
import { Button } from '@knj/ui';
import { niceStep, useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { NumField } from '../num-field';
import { ExactValue, nextId, nextName, Readout, Select, subName, ToolButton } from './shared';

type T = ReturnType<typeof useTranslations<'labs.kit.geometry'>>;

type ToolId =
  | 'move'
  | 'point'
  | 'seg'
  | 'line'
  | 'mid'
  | 'altitude'
  | 'median'
  | 'bisector'
  | 'perp'
  | 'par'
  | 'pbis'
  | 'circle'
  | 'circle3'
  | 'length'
  | 'angle'
  | 'dist'
  | 'area';

/** How many points a tool takes and what it builds from them. */
const TOOLS: Record<
  Exclude<ToolId, 'move' | 'point'>,
  { picks: number; build: (p: string[], s: PlaneState, used: string[]) => Object2D }
> = {
  seg: { picks: 2, build: (p, s) => ({ id: nextId(s.objects), t: 'seg', p: [p[0]!, p[1]!] }) },
  line: { picks: 2, build: (p, s) => ({ id: nextId(s.objects), t: 'line', p: [p[0]!, p[1]!] }) },
  mid: {
    picks: 2,
    build: (p, s, used) => ({
      id: nextId(s.objects),
      t: 'mid',
      name: nextName(used),
      p: [p[0]!, p[1]!],
    }),
  },
  altitude: {
    picks: 3,
    build: (p, s, used) => ({
      id: nextId(s.objects),
      t: 'foot',
      kind: 'altitude',
      name: used.includes('H') ? nextName(used) : 'H',
      from: p[0]!,
      p: [p[1]!, p[2]!],
    }),
  },
  median: {
    picks: 3,
    build: (p, s, used) => ({
      id: nextId(s.objects),
      t: 'foot',
      kind: 'median',
      name: nextName(used),
      from: p[0]!,
      p: [p[1]!, p[2]!],
    }),
  },
  bisector: {
    picks: 3,
    build: (p, s, used) => ({
      id: nextId(s.objects),
      t: 'foot',
      kind: 'bisector',
      name: nextName(used),
      from: p[0]!,
      p: [p[1]!, p[2]!],
    }),
  },
  perp: {
    picks: 3,
    build: (p, s) => ({ id: nextId(s.objects), t: 'perp', from: p[0]!, p: [p[1]!, p[2]!] }),
  },
  par: {
    picks: 3,
    build: (p, s) => ({ id: nextId(s.objects), t: 'par', from: p[0]!, p: [p[1]!, p[2]!] }),
  },
  pbis: { picks: 2, build: (p, s) => ({ id: nextId(s.objects), t: 'pbis', p: [p[0]!, p[1]!] }) },
  circle: {
    picks: 2,
    build: (p, s) => ({ id: nextId(s.objects), t: 'circle', kind: 'through', p: [p[0]!, p[1]!] }),
  },
  circle3: {
    picks: 3,
    build: (p, s) => ({
      id: nextId(s.objects),
      t: 'circle',
      kind: 'three',
      p: [p[0]!, p[1]!, p[2]!],
    }),
  },
  length: {
    picks: 2,
    build: (p, s) => ({ id: nextId(s.objects), t: 'measure', kind: 'length', p: [p[0]!, p[1]!] }),
  },
  angle: {
    picks: 3,
    build: (p, s) => ({
      id: nextId(s.objects),
      t: 'measure',
      kind: 'angle',
      p: [p[0]!, p[1]!, p[2]!],
    }),
  },
  dist: {
    picks: 3,
    build: (p, s) => ({
      id: nextId(s.objects),
      t: 'measure',
      kind: 'dist',
      p: [p[0]!, p[1]!, p[2]!],
    }),
  },
  area: { picks: 12, build: (p, s) => ({ id: nextId(s.objects), t: 'measure', kind: 'area', p }) },
};
const TOOL_ORDER: ToolId[] = [
  'move',
  'point',
  'seg',
  'line',
  'mid',
  'altitude',
  'median',
  'bisector',
  'perp',
  'par',
  'pbis',
  'circle',
  'circle3',
  'length',
  'angle',
  'dist',
  'area',
];

/** Fields of each figure in the editor; optional ones may be left empty. */
const FIELDS: Record<Exclude<Figure2D['kind'], 'triangle'>, string[]> = {
  rectangle: ['a', 'b'],
  square: ['a'],
  parallelogram: ['a', 'b', 'angle'],
  rhombus: ['a', 'angle', 'd1', 'd2'],
  trapezoid: ['a', 'b', 'c', 'd', 'h'],
  regular: ['n', 'a'],
  circle: ['R'],
};
const OPTIONAL: Partial<Record<Figure2D['kind'], string[]>> = {
  rhombus: ['a', 'angle', 'd1', 'd2'],
  trapezoid: ['c', 'd', 'h'],
};

const KINDS: (Figure2D['kind'] | 'none')[] = [
  'triangle',
  'rectangle',
  'square',
  'parallelogram',
  'rhombus',
  'trapezoid',
  'regular',
  'circle',
  'none',
];

const DEFAULTS: Record<Figure2D['kind'], Figure2D> = {
  triangle: { kind: 'triangle', given: { a: 5, b: 4, c: 3 } },
  rectangle: { kind: 'rectangle', a: 6, b: 4 },
  square: { kind: 'square', a: 4 },
  parallelogram: { kind: 'parallelogram', a: 6, b: 4, angle: 60 },
  rhombus: { kind: 'rhombus', a: 5, angle: 60 },
  trapezoid: { kind: 'trapezoid', a: 8, b: 4, c: 3 },
  regular: { kind: 'regular', n: 6, a: 3 },
  circle: { kind: 'circle', R: 3 },
};

/** Keys of a figure that are worth showing (in the order of the asks). */
const SHOWN: Record<Figure2D['kind'], string[]> = {
  triangle: [
    'a',
    'b',
    'c',
    'A',
    'B',
    'C',
    'perimeter',
    'area',
    'R',
    'r',
    'hA',
    'hB',
    'hC',
    'mA',
    'mB',
    'mC',
    'lA',
    'lB',
    'lC',
  ],
  rectangle: ['a', 'b', 'perimeter', 'area', 'd1', 'R'],
  square: ['a', 'perimeter', 'area', 'd1', 'R', 'r'],
  parallelogram: ['a', 'b', 'angle', 'h', 'perimeter', 'area', 'd1', 'd2'],
  rhombus: ['a', 'angle', 'h', 'perimeter', 'area', 'd1', 'd2', 'r'],
  trapezoid: ['a', 'b', 'c', 'd', 'h', 'midline', 'perimeter', 'area', 'd1', 'd2'],
  regular: ['a', 'angle', 'perimeter', 'area', 'R', 'r'],
  circle: ['R', 'length', 'area'],
};

export function PlanePanel({
  plane,
  solution,
  grid,
  hidden,
  onChange,
  onGrid,
  onLift,
  issueAt,
  hiddenValue,
  t,
}: {
  hiddenValue?: number;
  plane: PlaneState;
  solution: PlaneSolution;
  grid: boolean;
  hidden: string | null;
  onChange: (p: PlaneState) => void;
  onGrid: (g: boolean) => void;
  /** Absent in plane-only labs (М-08): no «lift to 3D» buttons. */
  onLift?: (kind: 'prism' | 'pyramid') => void;
  issueAt: Set<string>;
  t: T;
}) {
  const [tool, setTool] = useState<ToolId>('move');
  const [picks, setPicks] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<{
    label: string;
    points: string[];
    objects: string[];
  } | null>(null);
  const used = Object.keys(solution.points);
  const fig = plane.figure;

  const add = (o: Object2D) => onChange({ ...plane, objects: [...plane.objects, o] });

  function pick(name: string) {
    if (tool === 'move' || tool === 'point') return;
    const spec = TOOLS[tool];
    const next = [...picks, name];
    // Area: the polygon closes when its first point is tapped again.
    if (tool === 'area') {
      if (picks.length >= 3 && name === picks[0]) {
        add(spec.build(picks, plane, used));
        setPicks([]);
      } else if (!picks.includes(name)) setPicks(next);
      return;
    }
    if (next.length < spec.picks) setPicks(next);
    else {
      add(spec.build(next, plane, used));
      setPicks([]);
    }
  }

  function placePoint(p: P2) {
    const name = nextName(used);
    onChange({ ...plane, points: [...plane.points, { name, x: round(p[0]), y: round(p[1]) }] });
  }

  function remove(target: { point?: string; object?: string }, label: string) {
    const gone = dependents(plane, target);
    const extra = gone.points.length + gone.objects.length - 1;
    if (extra > 0 && !confirm) {
      setConfirm({ label, ...gone });
      return;
    }
    doRemove(gone);
  }
  function doRemove(gone: { points: string[]; objects: string[] }) {
    onChange({
      ...plane,
      points: plane.points.filter((p) => !gone.points.includes(p.name)),
      objects: plane.objects.filter((o) => !gone.objects.includes(o.id)),
    });
    setConfirm(null);
  }

  const lift =
    fig &&
    ['triangle', 'rectangle', 'square', 'rhombus', 'parallelogram', 'regular'].includes(fig.kind);

  return (
    <div className="flex flex-col gap-4">
      <FigureEditor
        plane={plane}
        solution={solution}
        onChange={(p) => {
          setPicks([]);
          onChange(p);
        }}
        t={t}
      />
      <Canvas2D
        solution={solution}
        grid={grid}
        tool={tool}
        picks={picks}
        issueAt={issueAt}
        onPick={pick}
        onPlace={placePoint}
        onDrag={(name, p) =>
          onChange({
            ...plane,
            points: plane.points.map((q) =>
              q.name === name ? { name, x: round(p[0]), y: round(p[1]) } : q,
            ),
          })
        }
        label={t('canvasLabel')}
      />
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={grid}
            onChange={(e) => onGrid(e.target.checked)}
          />
          {t('grid')}
        </label>
        {lift && onLift ? (
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() => onLift('prism')}
              data-testid="lift-prism"
            >
              {t('liftPrism')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() => onLift('pyramid')}
              data-testid="lift-pyramid"
            >
              {t('liftPyramid')}
            </Button>
          </>
        ) : null}
      </div>

      <section className="flex flex-col gap-2" aria-label={t('toolsTitle')}>
        <h3 className="text-sm font-semibold">{t('toolsTitle')}</h3>
        <div className="flex flex-wrap gap-2" role="toolbar" aria-label={t('toolsTitle')}>
          {TOOL_ORDER.map((id) => (
            <ToolButton
              key={id}
              active={tool === id}
              onClick={() => {
                setTool(id);
                setPicks([]);
              }}
              testId={`tool-${id}`}
            >
              {t(`tool.${id}`)}
            </ToolButton>
          ))}
        </div>
        <p className="text-sm text-text-muted" aria-live="polite" data-testid="tool-hint">
          {t(`hint.${tool}`)}
          {picks.length ? ` ${t('picked', { p: picks.map(subName).join(', ') })}` : ''}
        </p>
        {fig && fig.kind !== 'circle' ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() =>
                add({
                  id: nextId(plane.objects),
                  t: 'circle',
                  kind: 'in',
                  p: figureVertices(solution),
                })
              }
              data-testid="figure-incircle"
            >
              {t('figureIncircle')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() =>
                add({
                  id: nextId(plane.objects),
                  t: 'circle',
                  kind: 'circum',
                  p: figureVertices(solution),
                })
              }
              data-testid="figure-circumcircle"
            >
              {t('figureCircumcircle')}
            </Button>
          </div>
        ) : null}
        <IntersectForm plane={plane} solution={solution} used={used} onAdd={add} t={t} />
        <ClaimForm plane={plane} used={used} onAdd={add} t={t} />
      </section>

      {confirm ? (
        <div
          role="alertdialog"
          className="flex flex-col gap-2 rounded-md border border-warning p-3"
          data-testid="delete-confirm"
        >
          <p className="text-sm">
            {t('deleteAlso', {
              what: confirm.label,
              list: [...confirm.points, ...confirm.objects.map((id) => objectLabel(plane, id, t))]
                .map(subName)
                .join(', '),
            })}
          </p>
          <div className="flex gap-2">
            <Button type="button" size="sm" className="min-h-11" onClick={() => doRemove(confirm)}>
              {t('deleteConfirm')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() => setConfirm(null)}
            >
              {t('cancel')}
            </Button>
          </div>
        </div>
      ) : null}

      <ObjectList plane={plane} solution={solution} t={t} onRemove={remove} />

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t('results')}</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="geo-values">
          {(fig ? SHOWN[fig.kind] : [])
            .filter((k) => solution.values[k] !== undefined)
            .map((k) => (
              <Readout key={k} label={t(`value.${k}` as 'value.a')} testId={`value-${k}`}>
                {hidden === k ? (
                  '?'
                ) : (
                  <ExactValue
                    value={solution.values[k]!}
                    unit={GEOMETRY_ASKS[k]?.unit === 'deg' ? '°' : undefined}
                  />
                )}
              </Readout>
            ))}
          {plane.objects
            .filter((o) => solution.measures[o.id] !== undefined)
            .map((o) => (
              <Readout key={o.id} label={objectLabel(plane, o.id, t)} testId={`measure-${o.id}`}>
                {masked(solution.measures[o.id]!, hiddenValue) ? (
                  '?'
                ) : (
                  <ExactValue
                    value={solution.measures[o.id]!}
                    unit={o.t === 'measure' && o.kind === 'angle' ? '°' : undefined}
                  />
                )}
              </Readout>
            ))}
          {plane.objects
            .filter((o) => solution.claims[o.id])
            .map((o) => {
              const c = solution.claims[o.id]!;
              return (
                <Readout
                  key={o.id}
                  label={objectLabel(plane, o.id, t)}
                  tone={c.ok ? 'ok' : 'bad'}
                  testId={`claim-${o.id}`}
                >
                  {t(`claim.${c.key.replace('geo.claim.', '')}` as 'claim.ok', fmtVars(c.vars))}
                </Readout>
              );
            })}
        </div>
      </section>
    </div>
  );
}

/** In task mode a measure equal to the asked quantity shows «?» until the answer is checked. */
export const masked = (v: number, hidden?: number) =>
  hidden !== undefined && Math.abs(v - hidden) <= 1e-6 * Math.max(1, Math.abs(hidden));

const round = (x: number) => Math.round(x * 100) / 100;
const fmtVars = (v?: Record<string, number | string>) =>
  Object.fromEntries(
    Object.entries(v ?? {}).map(([k, x]) => [
      k,
      typeof x === 'number' ? String(x).replace('.', ',') : x,
    ]),
  );

function figureVertices(sol: PlaneSolution): string[] {
  return Object.values(sol.points)
    .filter((p) => p.role === 'fixed' && p.name !== 'O')
    .map((p) => p.name);
}

export function objectLabel(plane: PlaneState, id: string, t: T): string {
  const o = plane.objects.find((x) => x.id === id);
  if (!o) return id;
  const P = (ps: string[]) => ps.map(subName).join('');
  switch (o.t) {
    case 'seg':
    case 'line':
    case 'ray':
      return t(`obj.${o.t}`, { p: P(o.p) });
    case 'poly':
      return P(o.p);
    case 'mid':
      return t('obj.mid', { name: o.name, p: P(o.p) });
    case 'foot':
      return t(`obj.${o.kind}`, { from: subName(o.from), name: o.name, p: P(o.p) });
    case 'center':
      return t('obj.center', { name: o.name });
    case 'circle':
      return t(`obj.circle_${o.kind}`, { p: P(o.p) });
    case 'perp':
    case 'par':
      return t(`obj.${o.t}`, { from: subName(o.from), p: P(o.p) });
    case 'pbis':
      return t('obj.pbis', { p: P(o.p) });
    case 'inter':
      return t('obj.inter', { name: o.name });
    case 'measure':
      return t(`obj.m_${o.kind}`, { p: P(o.p) });
    case 'claim':
      return t(`obj.claim_${o.kind}`, { seg: P(o.seg), from: subName(o.from), p: P(o.p) });
  }
}

function FigureEditor({
  plane,
  solution,
  onChange,
  t,
}: {
  plane: PlaneState;
  solution: PlaneSolution;
  onChange: (p: PlaneState) => void;
  t: T;
}) {
  const fig = plane.figure;
  const kind = fig?.kind ?? 'none';
  const setFig = (f: Figure2D | null) =>
    onChange({
      ...plane,
      figure: f,
      objects: fig?.kind === f?.kind ? plane.objects : [],
      free: fig?.kind === f?.kind ? plane.free : {},
      variant: 0,
    });
  const num = (
    label: string,
    value: number | undefined,
    set: (v: number | undefined) => void,
    key: string,
    max = 1e4,
  ) => (
    <NumField
      key={key}
      label={label}
      value={value}
      onChange={set}
      max={max}
      testId={`fig-${key}`}
    />
  );
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label={t('figure')}
          value={kind}
          options={KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
          onChange={(k) => setFig(k === 'none' ? null : DEFAULTS[k])}
          testId="figure-kind"
        />
        {fig?.kind === 'triangle' ? (
          <Select
            label={t('rightAngle')}
            value={fig.right ?? 'none'}
            options={(['none', 'A', 'B', 'C'] as const).map((v) => ({
              value: v,
              label: v === 'none' ? t('noRight') : `∠${v} = 90°`,
            }))}
            onChange={(v) =>
              setFig({ ...fig, ...(v === 'none' ? { right: undefined } : { right: v }) })
            }
            testId="figure-right"
          />
        ) : null}
      </div>
      {fig ? (
        <p className="text-xs text-text-muted">{t(`conditionsHint.${fig.kind}`)}</p>
      ) : (
        <p className="text-xs text-text-muted">{t('freeSheet')}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {fig?.kind === 'triangle'
          ? (['a', 'b', 'c', 'A', 'B', 'C'] as const).map((k) =>
              num(
                t(`cond.${k}`),
                fig.right === k ? 90 : fig.given[k],
                (v) => {
                  const given = { ...fig.given };
                  if (v === undefined) delete given[k];
                  else given[k] = v;
                  setFig({ ...fig, given });
                },
                k,
                k === k.toUpperCase() ? 179 : 1e4,
              ),
            )
          : null}
        {fig && fig.kind !== 'triangle'
          ? FIELDS[fig.kind].map((k) =>
              num(
                t(`cond2.${k}` as 'cond2.a'),
                (fig as unknown as Record<string, number | undefined>)[k],
                (v) => {
                  const next = { ...fig } as unknown as Record<string, unknown>;
                  if (v === undefined) {
                    if (!OPTIONAL[fig.kind]?.includes(k)) return;
                    delete next[k];
                  } else next[k] = k === 'n' ? Math.max(3, Math.min(12, Math.round(v))) : v;
                  // Trapezoid: legs, or the height of an isosceles one — not both.
                  if (fig.kind === 'trapezoid' && k === 'h' && v !== undefined) {
                    delete next.c;
                    delete next.d;
                  }
                  if (fig.kind === 'trapezoid' && (k === 'c' || k === 'd') && v !== undefined)
                    delete next.h;
                  setFig(next as unknown as Figure2D);
                },
                k,
                k === 'angle' ? 179 : k === 'n' ? 12 : 1e4,
              ),
            )
          : null}
      </div>
      {solution.freeKeys.map((k) => (
        <label key={k} className="flex flex-col gap-1 text-sm">
          <span>
            {t('freeParam', { key: k.length === 1 && k === k.toUpperCase() ? `∠${k}` : k })}
          </span>
          <input
            type="range"
            min={k === k.toUpperCase() ? 1 : 0.5}
            max={k === k.toUpperCase() ? 179 : 20}
            step={k === k.toUpperCase() ? 1 : 0.1}
            value={solution.values[k] ?? 0}
            onChange={(e) =>
              onChange({ ...plane, free: { ...plane.free, [k]: Number(e.target.value) } })
            }
            className="min-h-11"
            data-testid={`free-${k}`}
          />
        </label>
      ))}
      {solution.variants === 2 ? (
        <div className="flex gap-2" role="radiogroup" aria-label={t('variant')}>
          {[0, 1].map((i) => (
            <ToolButton
              key={i}
              active={plane.variant === i}
              onClick={() => onChange({ ...plane, variant: i })}
              testId={`variant-${i}`}
            >
              {t('variantN', { n: i + 1 })}
            </ToolButton>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function IntersectForm({
  plane,
  solution,
  used,
  onAdd,
  t,
}: {
  plane: PlaneState;
  solution: PlaneSolution;
  used: string[];
  onAdd: (o: Object2D) => void;
  t: T;
}) {
  const curves = plane.objects.filter(
    (o) =>
      (o.t === 'seg' ||
        o.t === 'line' ||
        o.t === 'perp' ||
        o.t === 'par' ||
        o.t === 'pbis' ||
        o.t === 'circle' ||
        o.t === 'foot') &&
      !solution.broken.includes(o.id),
  );
  const options = [
    ...(plane.figure?.kind === 'circle' ? [{ value: 'figure', label: t('kind.circle') }] : []),
    ...curves.map((o) => ({ value: o.id, label: objectLabel(plane, o.id, t) })),
  ];
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  if (options.length < 2) return null;
  const A = options.some((o) => o.value === a) ? a : options[0]!.value;
  const B = options.some((o) => o.value === b) ? b : options[1]!.value;
  return (
    <details className="rounded-md border border-border p-2">
      <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
        {t('intersect')}
      </summary>
      <div className="flex flex-wrap items-end gap-2 pt-2">
        <Select label={t('first')} value={A} options={options} onChange={setA} testId="inter-a" />
        <Select label={t('second')} value={B} options={options} onChange={setB} testId="inter-b" />
        {[0, 1].map((k) => (
          <Button
            key={k}
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            disabled={A === B}
            onClick={() =>
              onAdd({
                id: nextId(plane.objects),
                t: 'inter',
                name: nextName(used),
                a: A,
                b: B,
                k: k as 0 | 1,
              })
            }
            data-testid={`inter-add-${k}`}
          >
            {t('interPoint', { n: k + 1 })}
          </Button>
        ))}
      </div>
    </details>
  );
}

function ClaimForm({
  plane,
  used,
  onAdd,
  t,
}: {
  plane: PlaneState;
  used: string[];
  onAdd: (o: Object2D) => void;
  t: T;
}) {
  const [kind, setKind] = useState<'altitude' | 'median' | 'bisector'>('altitude');
  const [names, setNames] = useState<string[]>(['', '', '', '']);
  if (used.length < 3) return null;
  const opt = used.map((n) => ({ value: n, label: subName(n) }));
  const val = (i: number) =>
    used.includes(names[i]!) ? names[i]! : used[Math.min(i, used.length - 1)]!;
  const set = (i: number) => (v: string) => setNames(names.map((x, j) => (j === i ? v : x)));
  return (
    <details className="rounded-md border border-border p-2">
      <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
        {t('claimTitle')}
      </summary>
      <p className="pt-2 text-xs text-text-muted">{t('claimHint')}</p>
      <div className="flex flex-wrap items-end gap-2 pt-2">
        <Select
          label={t('claimKind')}
          value={kind}
          options={(['altitude', 'median', 'bisector'] as const).map((k) => ({
            value: k,
            label: t(`tool.${k}`),
          }))}
          onChange={setKind}
          testId="claim-kind"
        />
        <Select
          label={t('claimFrom')}
          value={val(0)}
          options={opt}
          onChange={set(0)}
          testId="claim-from"
        />
        <Select
          label={t('claimEnd')}
          value={val(1)}
          options={opt}
          onChange={set(1)}
          testId="claim-end"
        />
        <Select
          label={t('claimSide1')}
          value={val(2)}
          options={opt}
          onChange={set(2)}
          testId="claim-p"
        />
        <Select
          label={t('claimSide2')}
          value={val(3)}
          options={opt}
          onChange={set(3)}
          testId="claim-q"
        />
        <Button
          type="button"
          size="sm"
          className="min-h-11"
          onClick={() =>
            onAdd({
              id: nextId(plane.objects, 'c'),
              t: 'claim',
              kind,
              seg: [val(0), val(1)],
              from: val(0),
              p: [val(2), val(3)],
            })
          }
          data-testid="claim-add"
        >
          {t('claimCheck')}
        </Button>
      </div>
    </details>
  );
}

function ObjectList({
  plane,
  solution,
  onRemove,
  t,
}: {
  plane: PlaneState;
  solution: PlaneSolution;
  onRemove: (x: { point?: string; object?: string }, label: string) => void;
  t: T;
}) {
  if (!plane.objects.length && !plane.points.length) return null;
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold">
        {t('objects', { n: plane.objects.length, max: 80 })}
      </h3>
      <ul className="flex flex-col gap-1" data-testid="geo-objects">
        {plane.points.map((p) => (
          <li
            key={p.name}
            className="flex items-center justify-between gap-2 rounded-md border border-border px-2"
          >
            <span className="text-sm">{t('obj.point', { name: subName(p.name) })}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11"
              aria-label={t('remove', { what: p.name })}
              onClick={() => onRemove({ point: p.name }, p.name)}
            >
              {'✕'}
            </Button>
          </li>
        ))}
        {plane.objects.map((o) => (
          <li
            key={o.id}
            className="flex items-center justify-between gap-2 rounded-md border border-border px-2"
            data-broken={solution.broken.includes(o.id) || undefined}
          >
            <span className="text-sm">
              {objectLabel(plane, o.id, t)}
              {solution.broken.includes(o.id) ? (
                <span className="text-danger"> · {t('broken')}</span>
              ) : null}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11"
              aria-label={t('remove', { what: objectLabel(plane, o.id, t) })}
              onClick={() => onRemove({ object: o.id }, objectLabel(plane, o.id, t))}
              data-testid={`remove-${o.id}`}
            >
              {'✕'}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- drawing

function Canvas2D({
  solution,
  grid,
  tool,
  picks,
  issueAt,
  onPick,
  onPlace,
  onDrag,
  label,
}: {
  solution: PlaneSolution;
  grid: boolean;
  tool: ToolId;
  picks: string[];
  issueAt: Set<string>;
  onPick: (n: string) => void;
  onPlace: (p: P2) => void;
  onDrag: (name: string, p: P2) => void;
  label: string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  // While a point is dragged the view box stays as it was, so the point follows the finger.
  const [drag, setDrag] = useState<{ name: string; box: Box } | null>(null);
  const pts = Object.values(solution.points);
  const xs = pts.map((p) => p.p[0]);
  const ys = pts.map((p) => p.p[1]);
  for (const d of solution.drawn)
    if (d.kind === 'circle' && d.r) {
      xs.push(d.pts[0]![0] - d.r, d.pts[0]![0] + d.r);
      ys.push(d.pts[0]![1] - d.r, d.pts[0]![1] + d.r);
    }
  const live: Box = {
    minX: Math.min(0, ...xs) - 1,
    maxX: Math.max(6, ...xs) + 1,
    minY: Math.min(0, ...ys) - 1,
    maxY: Math.max(4, ...ys) + 1,
  };
  const box = drag ? drag.box : live;
  const H = Math.min(Math.round(W * 0.8), 520);
  const k = Math.min((W - 16) / (box.maxX - box.minX), (H - 16) / (box.maxY - box.minY));
  const ox = (W - k * (box.maxX - box.minX)) / 2;
  const oy = (H - k * (box.maxY - box.minY)) / 2;
  const sx = (x: number) => ox + (x - box.minX) * k;
  const sy = (y: number) => H - oy - (y - box.minY) * k;
  const S = (p: P2) => `${sx(p[0])},${sy(p[1])}`;
  const toWorld = (e: ReactPointerEvent<SVGSVGElement>): P2 => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    return [(x - ox) / k + box.minX, (H - oy - y) / k + box.minY];
  };
  const nearest = (p: P2): string | null => {
    let best: string | null = null;
    let bd = 24 / k;
    for (const q of pts) {
      const d = Math.hypot(q.p[0] - p[0], q.p[1] - p[1]);
      if (d < bd) {
        bd = d;
        best = q.name;
      }
    }
    return best;
  };
  const step = niceStep(box.maxX - box.minX, W < 420 ? 6 : 12);
  const gridLines: number[][] = [];
  if (grid) {
    for (let x = Math.ceil(box.minX / step) * step; x <= box.maxX; x += step)
      gridLines.push([sx(x), 0, sx(x), H]);
    for (let y = Math.ceil(box.minY / step) * step; y <= box.maxY; y += step)
      gridLines.push([0, sy(y), W, sy(y)]);
  }
  const far = (a: P2, b: P2, kind: 'line' | 'ray' | 'seg'): [P2, P2] => {
    if (kind === 'seg') return [a, b];
    const d: P2 = [b[0] - a[0], b[1] - a[1]];
    const L = (4 * Math.max(box.maxX - box.minX, box.maxY - box.minY)) / Math.hypot(d[0], d[1]);
    return [
      kind === 'line' ? [a[0] - d[0] * L, a[1] - d[1] * L] : a,
      [a[0] + d[0] * L, a[1] + d[1] * L],
    ];
  };

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-none select-none"
        role="img"
        aria-label={label}
        data-testid="plane-canvas"
        onPointerDown={(e) => {
          const p = toWorld(e);
          const n = nearest(p);
          if (tool === 'move') {
            if (n && solution.points[n]?.role === 'free') {
              setDrag({ name: n, box: live });
              e.currentTarget.setPointerCapture(e.pointerId);
            }
          } else if (tool === 'point') onPlace(p);
          else if (n) onPick(n);
        }}
        onPointerMove={(e) => {
          if (drag) onDrag(drag.name, toWorld(e));
        }}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
      >
        <defs>
          <clipPath id="plane-clip">
            <rect x={0} y={0} width={W} height={H} />
          </clipPath>
        </defs>
        <g clipPath="url(#plane-clip)">
          {gridLines.map(([x1, y1, x2, y2], i) => (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              className="stroke-border"
              strokeWidth={1}
            />
          ))}
          {solution.drawn.map((d, i) => {
            const cls = issueAt.has(d.id)
              ? 'stroke-danger'
              : d.accent
                ? 'stroke-accent'
                : 'stroke-text';
            if (d.kind === 'poly')
              return (
                <polygon
                  key={i}
                  points={d.pts.map(S).join(' ')}
                  className={`${cls} ${d.accent ? 'fill-none' : 'fill-accent/5'}`}
                  strokeWidth={2}
                />
              );
            if (d.kind === 'circle')
              return (
                <circle
                  key={i}
                  cx={sx(d.pts[0]![0])}
                  cy={sy(d.pts[0]![1])}
                  r={d.r! * k}
                  className={`${cls} fill-none`}
                  strokeWidth={2}
                />
              );
            if (d.kind === 'extension')
              return (
                <line
                  key={i}
                  x1={sx(d.pts[0]![0])}
                  y1={sy(d.pts[0]![1])}
                  x2={sx(d.pts[1]![0])}
                  y2={sy(d.pts[1]![1])}
                  className="stroke-text-muted"
                  strokeDasharray="6 5"
                  strokeWidth={1.5}
                />
              );
            if (d.kind === 'rightMark') {
              const [F, V, B] = d.pts as [P2, P2, P2];
              const u = unit(V, F);
              const w = unit(B, F);
              const s = 10 / k;
              const p1: P2 = [F[0] + u[0] * s, F[1] + u[1] * s];
              const p2: P2 = [F[0] + (u[0] + w[0]) * s, F[1] + (u[1] + w[1]) * s];
              const p3: P2 = [F[0] + w[0] * s, F[1] + w[1] * s];
              return (
                <polyline
                  key={i}
                  points={[p1, p2, p3].map(S).join(' ')}
                  className="fill-none stroke-text-muted"
                  strokeWidth={1.2}
                />
              );
            }
            const [a, b] = far(
              d.pts[0]!,
              d.pts[1]!,
              d.kind === 'seg' ? 'seg' : d.kind === 'ray' ? 'ray' : 'line',
            );
            return (
              <line
                key={i}
                x1={sx(a[0])}
                y1={sy(a[1])}
                x2={sx(b[0])}
                y2={sy(b[1])}
                className={cls}
                strokeWidth={d.kind === 'seg' ? 2 : 1.5}
                strokeDasharray={d.kind === 'line' ? '0' : undefined}
              />
            );
          })}
          {pts.map((p) => {
            const picked = picks.includes(p.name);
            return (
              <g key={p.name} data-testid={`pt-${p.name}`}>
                <circle
                  cx={sx(p.p[0])}
                  cy={sy(p.p[1])}
                  r={p.role === 'free' ? 7 : 4.5}
                  className={
                    picked
                      ? 'fill-accent stroke-accent'
                      : p.role === 'free'
                        ? 'fill-surface stroke-accent'
                        : 'fill-text stroke-text'
                  }
                  strokeWidth={2}
                />
                <text
                  x={sx(p.p[0]) + 8}
                  y={sy(p.p[1]) - 8}
                  className="fill-text text-sm font-semibold"
                >
                  {subName(p.name)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };

function unit(a: P2, b: P2): P2 {
  const d: P2 = [a[0] - b[0], a[1] - b[1]];
  const l = Math.hypot(d[0], d[1]) || 1;
  return [d[0] / l, d[1] / l];
}
