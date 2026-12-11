'use client';

import {
  GEOMETRY_ASKS,
  netOf,
  projectSpace,
  VIEWS,
  type BaseSpec,
  type Object3D,
  type P2,
  type SolidSpec,
  type SpaceSolution,
  type SpaceState,
  type View,
} from '@knj/geometry';
import { Button } from '@knj/ui';
import { useMeasuredWidth } from '@knj/ui/game';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { NumField } from '../num-field';
import { masked } from './plane-panel';
import { ExactValue, nextId, nextName, Readout, Select, subName, ToolButton } from './shared';

type T = ReturnType<typeof useTranslations<'labs.kit.geometry'>>;

type Kind = SolidSpec['kind'] | 'none';
const KINDS: Kind[] = [
  'cube',
  'cuboid',
  'prism',
  'pyramid',
  'frustum',
  'cylinder',
  'cone',
  'tcone',
  'sphere',
  'trihedral',
  'none',
];
const BASES: BaseSpec['type'][] = ['regular', 'rect', 'triangle', 'rhombus', 'parallelogram'];

const BASE_DEFAULT: Record<BaseSpec['type'], BaseSpec> = {
  regular: { type: 'regular', n: 4, a: 4 },
  rect: { type: 'rect', a: 4, b: 3 },
  triangle: { type: 'triangle', given: { a: 5, b: 4, c: 3 } },
  rhombus: { type: 'rhombus', a: 4, angle: 60 },
  parallelogram: { type: 'parallelogram', a: 5, b: 3, angle: 60 },
};

const DEFAULTS: Record<SolidSpec['kind'], SolidSpec> = {
  cube: { kind: 'cube', a: 4 },
  cuboid: { kind: 'cuboid', a: 4, b: 3, c: 2 },
  prism: { kind: 'prism', base: { type: 'regular', n: 3, a: 4 }, h: 5 },
  pyramid: { kind: 'pyramid', base: { type: 'regular', n: 4, a: 4 }, h: 3, apex: 'center' },
  frustum: { kind: 'frustum', n: 4, a1: 6, a2: 3, h: 4 },
  cylinder: { kind: 'cylinder', r: 2, h: 5 },
  cone: { kind: 'cone', r: 3, h: 4 },
  tcone: { kind: 'tcone', r1: 3, r2: 1.5, h: 4 },
  sphere: { kind: 'sphere', R: 3 },
  trihedral: { kind: 'trihedral', alpha: 60, beta: 60, gamma: 60 },
};

/** Numeric fields of a solid (not of its base); pyramid height is one of three. */
const FIELDS: Record<SolidSpec['kind'], string[]> = {
  cube: ['a'],
  cuboid: ['a', 'b', 'c'],
  prism: ['h'],
  pyramid: [],
  frustum: ['n', 'a1', 'a2', 'h'],
  cylinder: ['r', 'h'],
  cone: ['r', 'h', 'l'],
  tcone: ['r1', 'r2', 'h'],
  sphere: ['R'],
  trihedral: ['alpha', 'beta', 'gamma'],
};

const SHOWN = [
  'volume',
  'surface',
  'baseArea',
  'lateral',
  'height',
  'edge',
  'apothem',
  'diagonal',
  'slant',
  'axial',
  'angleEdgeBase',
  'angleFaceBase',
  'dihedral',
  'sphereR',
  'inR',
  'sectionArea',
];

const MEASURE_PICKS: Record<Extract<Object3D, { t: 'measure' }>['kind'], number> = {
  length: 2,
  angle: 3,
  distLine: 3,
  distPlane: 4,
  skew: 4,
  lineToPlane: 5,
  dihedral: 4,
};

export function SpacePanel({
  space,
  solution,
  axes,
  hidden,
  onChange,
  onAxes,
  issueAt,
  hiddenValue,
  t,
}: {
  hiddenValue?: number;
  space: SpaceState;
  solution: SpaceSolution;
  axes: boolean;
  hidden: string | null;
  onChange: (s: SpaceState) => void;
  onAxes: (a: boolean) => void;
  issueAt: Set<string>;
  t: T;
}) {
  const [view, setView] = useState<View>(VIEWS.iso);
  const [net, setNet] = useState(false);
  const add = (o: Object3D) => onChange({ ...space, objects: [...space.objects, o] });
  const names = Object.keys(solution.points);

  return (
    <div className="flex flex-col gap-4">
      <SolidEditor space={space} onChange={onChange} t={t} />
      {net && solution.poly ? (
        <NetView solution={solution} label={t('netLabel')} />
      ) : (
        <Canvas3D
          solution={solution}
          view={view}
          setView={setView}
          axes={axes}
          issueAt={issueAt}
          label={t('solidLabel')}
        />
      )}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('viewTitle')}>
        {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((k) => (
          <ToolButton
            key={k}
            active={!net && view.yaw === VIEWS[k].yaw && view.pitch === VIEWS[k].pitch}
            onClick={() => {
              setNet(false);
              setView(VIEWS[k]);
            }}
            testId={`view-${k}`}
          >
            {t(`view.${k}`)}
          </ToolButton>
        ))}
        {solution.poly ? (
          <ToolButton active={net} onClick={() => setNet(!net)} testId="view-net">
            {t('view.net')}
          </ToolButton>
        ) : null}
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={axes}
            onChange={(e) => onAxes(e.target.checked)}
          />
          {t('axes')}
        </label>
      </div>
      <p className="text-xs text-text-muted">{t('rotateHint')}</p>

      {solution.poly || solution.round ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t('toolsTitle')}</h3>
          {solution.poly ? <PointOnEdge names={names} space={space} onAdd={add} t={t} /> : null}
          {solution.poly ? (
            <PicksForm
              title={t('tool3.seg')}
              n={2}
              names={names}
              testId="seg3"
              onAdd={(p) => add({ id: nextId(space.objects), t: 'seg', p: [p[0]!, p[1]!] })}
              t={t}
            />
          ) : null}
          {solution.poly ? (
            <PicksForm
              title={t('tool3.section')}
              n={3}
              names={names}
              testId="section"
              onAdd={(p) =>
                add({ id: nextId(space.objects), t: 'section', p: [p[0]!, p[1]!, p[2]!] })
              }
              t={t}
            />
          ) : null}
          <MeasureForm names={names} space={space} onAdd={add} t={t} />
          <div className="flex flex-wrap gap-2">
            {(['circum', 'in'] as const).map((k) => (
              <Button
                key={k}
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                onClick={() => add({ id: nextId(space.objects), t: 'sphere', kind: k })}
                data-testid={`sphere-${k}`}
                disabled={space.objects.some((o) => o.t === 'sphere' && o.kind === k)}
              >
                {t(`tool3.sphere_${k}`)}
              </Button>
            ))}
          </div>
        </section>
      ) : null}

      {space.objects.length ? (
        <section className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">
            {t('objects', { n: space.objects.length, max: 40 })}
          </h3>
          <ul className="flex flex-col gap-1" data-testid="geo3-objects">
            {space.objects.map((o) => (
              <li
                key={o.id}
                className="flex items-center justify-between gap-2 rounded-md border border-border px-2"
              >
                <span className="text-sm">
                  {label3(o, t)}
                  {solution.measures[o.id] !== undefined ? (
                    <>
                      {' = '}
                      {masked(solution.measures[o.id]!, hiddenValue) ? (
                        '?'
                      ) : (
                        <ExactValue
                          value={solution.measures[o.id]!}
                          unit={
                            o.t === 'measure' &&
                            (o.kind === 'angle' ||
                              o.kind === 'lineToPlane' ||
                              o.kind === 'dihedral')
                              ? '°'
                              : undefined
                          }
                        />
                      )}
                    </>
                  ) : null}
                  {solution.broken.includes(o.id) ? (
                    <span className="text-danger"> · {t('broken')}</span>
                  ) : null}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-11"
                  aria-label={t('remove', { what: label3(o, t) })}
                  data-testid={`remove3-${o.id}`}
                  onClick={() => {
                    // A point on an edge takes the constructions built on it.
                    const gone = new Set([o.id]);
                    const lost = o.t === 'on' ? o.name : null;
                    onChange({
                      ...space,
                      objects: space.objects.filter(
                        (x) =>
                          !gone.has(x.id) &&
                          !(lost && 'p' in x && (x.p as string[]).includes(lost)),
                      ),
                    });
                  }}
                >
                  {'✕'}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t('results')}</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="geo3-values">
          {SHOWN.filter((k) => solution.values[k] !== undefined).map((k) => (
            <Readout key={k} label={t(`value3.${k}` as 'value3.volume')} testId={`value-${k}`}>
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
          {solution.height ? (
            <Readout label={t('heightFoot')} testId="height-where">
              {t(`where.${solution.height.where}`)}
            </Readout>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function label3(o: Object3D, t: T): string {
  const P = (ps: readonly string[]) => ps.map(subName).join('');
  switch (o.t) {
    case 'on':
      return t('obj3.on', { name: subName(o.name), p: P(o.p), k: String(o.k).replace('.', ',') });
    case 'seg':
      return t('obj.seg', { p: P(o.p) });
    case 'section':
      return t('obj3.section', { p: P(o.p) });
    case 'sphere':
      return t(`tool3.sphere_${o.kind}`);
    case 'measure':
      return t(`obj3.m_${o.kind}`, { p: P(o.p) });
  }
}

function SolidEditor({
  space,
  onChange,
  t,
}: {
  space: SpaceState;
  onChange: (s: SpaceState) => void;
  t: T;
}) {
  const s = space.solid;
  const kind: Kind = s?.kind ?? 'none';
  const set = (next: SolidSpec | null) =>
    onChange({ solid: next, objects: s?.kind === next?.kind ? space.objects : [] });
  const field = (
    k: string,
    value: number | undefined,
    onVal: (v: number | undefined) => void,
    max = 1e4,
  ) => (
    <NumField
      key={k}
      label={t(`cond3.${k}` as 'cond3.a')}
      value={value}
      onChange={onVal}
      max={max}
      testId={`solid-${k}`}
    />
  );
  const setNum = (k: string, optional: boolean) => (v: number | undefined) => {
    if (!s) return;
    const next = { ...s } as unknown as Record<string, unknown>;
    if (v === undefined) {
      if (!optional) return;
      delete next[k];
    } else next[k] = k === 'n' ? Math.max(3, Math.min(12, Math.round(v))) : v;
    set(next as unknown as SolidSpec);
  };
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-3">
        <Select
          label={t('solid')}
          value={kind}
          options={KINDS.map((k) => ({ value: k, label: t(`kind3.${k}`) }))}
          onChange={(k) => set(k === 'none' ? null : DEFAULTS[k])}
          testId="solid-kind"
        />
        {s && (s.kind === 'prism' || s.kind === 'pyramid') ? (
          <Select
            label={t('base')}
            value={s.base.type}
            options={BASES.map((b) => ({ value: b, label: t(`baseKind.${b}`) }))}
            onChange={(b) => set({ ...s, base: BASE_DEFAULT[b] })}
            testId="solid-base"
          />
        ) : null}
        {s?.kind === 'pyramid' ? (
          <Select
            label={t('apex')}
            value={s.apex === 'point' ? 'center' : s.apex}
            options={(['center', 'in', 'vertex'] as const).map((a) => ({
              value: a,
              label: t(`apexKind.${a}`),
            }))}
            onChange={(a) => set({ ...s, apex: a, ...(a === 'vertex' ? { vertex: 0 } : {}) })}
            testId="solid-apex"
          />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {s && (s.kind === 'prism' || s.kind === 'pyramid') ? (
          <BaseFields base={s.base} onChange={(base) => set({ ...s, base })} t={t} />
        ) : null}
        {s
          ? FIELDS[s.kind].map((k) =>
              field(
                k,
                (s as unknown as Record<string, number | undefined>)[k],
                setNum(k, s.kind === 'cone' && k !== 'r'),
                s.kind === 'trihedral' ? 179 : k === 'n' ? 12 : 1e4,
              ),
            )
          : null}
        {s?.kind === 'pyramid' ? (
          <>
            {(['h', 'edge', 'apothem'] as const).map((k) =>
              field(k, s[k], (v) => {
                // One of height, lateral edge, apothem fixes the pyramid; the others are computed.
                const next: SolidSpec = { ...s, h: undefined, edge: undefined, apothem: undefined };
                if (v === undefined) return;
                set({ ...next, [k]: v });
              }),
            )}
          </>
        ) : null}
      </div>
      {s?.kind === 'pyramid' ? <p className="text-xs text-text-muted">{t('pyramidHint')}</p> : null}
    </section>
  );
}

function BaseFields({
  base,
  onChange,
  t,
}: {
  base: BaseSpec;
  onChange: (b: BaseSpec) => void;
  t: T;
}) {
  const f = (k: string, v: number | undefined, set: (v: number | undefined) => void, max = 1e4) => (
    <NumField
      key={k}
      label={t(`cond3.base_${k}` as 'cond3.base_a')}
      value={v}
      onChange={set}
      max={max}
      testId={`base-${k}`}
    />
  );
  switch (base.type) {
    case 'regular':
      return (
        <>
          {f(
            'n',
            base.n,
            (v) =>
              v !== undefined && onChange({ ...base, n: Math.max(3, Math.min(12, Math.round(v))) }),
            12,
          )}
          {f('a', base.a, (v) => v !== undefined && onChange({ ...base, a: v }))}
        </>
      );
    case 'rect':
      return (
        <>
          {f('a', base.a, (v) => v !== undefined && onChange({ ...base, a: v }))}
          {f('b', base.b, (v) => v !== undefined && onChange({ ...base, b: v }))}
        </>
      );
    case 'rhombus':
    case 'parallelogram':
      return (
        <>
          {f('a', base.a, (v) => v !== undefined && onChange({ ...base, a: v }))}
          {base.type === 'parallelogram'
            ? f('b', base.b, (v) => v !== undefined && onChange({ ...base, b: v }))
            : null}
          {f('angle', base.angle, (v) => v !== undefined && onChange({ ...base, angle: v }), 179)}
        </>
      );
    case 'triangle':
      return (
        <>
          {(['a', 'b', 'c', 'A', 'B', 'C'] as const).map((k) =>
            f(
              k,
              base.given[k],
              (v) => {
                const given = { ...base.given };
                if (v === undefined) delete given[k];
                else given[k] = v;
                onChange({ ...base, given });
              },
              k === k.toUpperCase() ? 179 : 1e4,
            ),
          )}
        </>
      );
  }
}

function PicksForm({
  title,
  n,
  names,
  onAdd,
  testId,
  t,
}: {
  title: string;
  n: number;
  names: string[];
  onAdd: (p: string[]) => void;
  testId: string;
  t: T;
}) {
  const [sel, setSel] = useState<string[]>([]);
  if (names.length < n) return null;
  const val = (i: number) =>
    names.includes(sel[i] ?? '') ? sel[i]! : names[Math.min(i, names.length - 1)]!;
  const picks = Array.from({ length: n }, (_, i) => val(i));
  return (
    <details className="rounded-md border border-border p-2">
      <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
        {title}
      </summary>
      <div className="flex flex-wrap items-end gap-2 pt-2">
        {picks.map((v, i) => (
          <Select
            key={i}
            label={t('pointN', { n: i + 1 })}
            value={v}
            options={names.map((x) => ({ value: x, label: subName(x) }))}
            onChange={(x) => setSel(picks.map((y, j) => (j === i ? x : y)))}
            testId={`${testId}-${i}`}
          />
        ))}
        <Button
          type="button"
          size="sm"
          className="min-h-11"
          disabled={new Set(picks).size < n}
          onClick={() => onAdd(picks)}
          data-testid={`${testId}-add`}
        >
          {t('build')}
        </Button>
      </div>
    </details>
  );
}

function PointOnEdge({
  names,
  space,
  onAdd,
  t,
}: {
  names: string[];
  space: SpaceState;
  onAdd: (o: Object3D) => void;
  t: T;
}) {
  const [k, setK] = useState<number | undefined>(0.5);
  return (
    <div className="flex flex-col gap-1">
      <NumField
        label={t('ratio')}
        value={k}
        onChange={setK}
        min={0}
        max={1}
        allowEmpty={false}
        testId="on-k"
      />
      <PicksForm
        title={t('tool3.on')}
        n={2}
        names={names}
        testId="on"
        t={t}
        onAdd={(p) =>
          onAdd({
            id: nextId(space.objects),
            t: 'on',
            name: nextName(names),
            p: [p[0]!, p[1]!],
            k: k ?? 0.5,
          })
        }
      />
    </div>
  );
}

function MeasureForm({
  names,
  space,
  onAdd,
  t,
}: {
  names: string[];
  space: SpaceState;
  onAdd: (o: Object3D) => void;
  t: T;
}) {
  const [kind, setKind] = useState<keyof typeof MEASURE_PICKS>('length');
  return (
    <div className="flex flex-col gap-1">
      <Select
        label={t('measureKind')}
        value={kind}
        options={(Object.keys(MEASURE_PICKS) as (keyof typeof MEASURE_PICKS)[]).map((k) => ({
          value: k,
          label: t(`measure3.${k}`),
        }))}
        onChange={setKind}
        testId="measure3-kind"
      />
      <p className="text-xs text-text-muted">{t(`measure3Hint.${kind}`)}</p>
      <PicksForm
        key={kind}
        title={t('measure')}
        n={MEASURE_PICKS[kind]}
        names={names}
        testId="measure3"
        t={t}
        onAdd={(p) => onAdd({ id: nextId(space.objects), t: 'measure', kind, p })}
      />
    </div>
  );
}

// ---------- drawing

function Canvas3D({
  solution,
  view,
  setView,
  axes,
  issueAt,
  label,
}: {
  solution: SpaceSolution;
  view: View;
  setView: (v: View) => void;
  axes: boolean;
  issueAt: Set<string>;
  label: string;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const [zoom, setZoom] = useState(1);
  const drag = useRef<{ x: number; y: number; v: View } | null>(null);
  const pr = projectSpace(solution, view);
  const H = Math.min(Math.round(W * 0.8), 520);
  if (!pr) {
    return (
      <div
        ref={ref}
        className="flex min-h-40 items-center justify-center rounded-md border border-border bg-surface text-sm text-text-muted"
        data-testid="space-canvas"
      >
        {label}
      </div>
    );
  }
  const all: P2[] = [...pr.faces.flatMap((f) => f.pts), ...Object.values(pr.points)];
  if (pr.circle)
    all.push(
      [pr.circle.c[0] - pr.circle.r, pr.circle.c[1] - pr.circle.r],
      [pr.circle.c[0] + pr.circle.r, pr.circle.c[1] + pr.circle.r],
    );
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const k = Math.min((W - 60) / (maxX - minX || 1), (H - 60) / (maxY - minY || 1)) * zoom;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const sx = (p: P2) => W / 2 + (p[0] - cx) * k;
  const sy = (p: P2) => H / 2 + (p[1] - cy) * k;
  const S = (p: P2) => `${sx(p)},${sy(p)}`;
  const at = (id: string) => issueAt.has(id);
  const L = Math.max(maxX - minX, maxY - minY) * 0.6;

  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-none select-none"
        role="img"
        aria-label={label}
        data-testid="space-canvas"
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, v: view };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          setView({
            yaw: d.v.yaw - (e.clientX - d.x) * 0.5,
            pitch: Math.max(-89, Math.min(90, d.v.pitch + (e.clientY - d.y) * 0.5)),
          });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onWheel={(e) => setZoom((z) => Math.max(0.4, Math.min(3, z * (e.deltaY < 0 ? 1.1 : 0.9))))}
      >
        {pr.faces
          .filter((f) => f.front)
          .map((f, i) => (
            <polygon
              key={`f${i}`}
              points={f.pts.map(S).join(' ')}
              className="fill-accent/5 stroke-none"
            />
          ))}
        {solution.sections.map((s) => (
          <polygon
            key={s.id}
            points={s.pts.map((p) => S(pr.project(p))).join(' ')}
            className={at(s.id) ? 'fill-danger/20 stroke-danger' : 'fill-accent/25 stroke-accent'}
            strokeWidth={2}
          />
        ))}
        {pr.circle ? (
          <circle
            cx={sx(pr.circle.c)}
            cy={sy(pr.circle.c)}
            r={pr.circle.r * k}
            className="fill-none stroke-text"
            strokeWidth={2}
          />
        ) : null}
        {pr.edges.map((e, i) => (
          <line
            key={`e${i}`}
            x1={sx(e.a)}
            y1={sy(e.a)}
            x2={sx(e.b)}
            y2={sy(e.b)}
            className={e.hidden ? 'stroke-text-muted' : 'stroke-text'}
            strokeWidth={e.hidden ? 1.2 : 2}
            strokeDasharray={e.hidden ? '6 5' : undefined}
            data-hidden={e.hidden || undefined}
          />
        ))}
        {solution.height ? (
          <line
            x1={sx(pr.project(solution.height.from))}
            y1={sy(pr.project(solution.height.from))}
            x2={sx(pr.project(solution.height.foot))}
            y2={sy(pr.project(solution.height.foot))}
            className="stroke-accent"
            strokeWidth={1.5}
            strokeDasharray={
              pr.segmentHidden(solution.height.from, solution.height.foot) ? '6 5' : undefined
            }
            data-testid="height-line"
          />
        ) : null}
        {solution.segments.map((s) => (
          <line
            key={s.id}
            x1={sx(pr.project(s.a))}
            y1={sy(pr.project(s.a))}
            x2={sx(pr.project(s.b))}
            y2={sy(pr.project(s.b))}
            className="stroke-accent"
            strokeWidth={2}
            strokeDasharray={pr.segmentHidden(s.a, s.b) ? '6 5' : undefined}
          />
        ))}
        {solution.spheres.map((s) => (
          <circle
            key={s.id}
            cx={sx(pr.project(s.c))}
            cy={sy(pr.project(s.c))}
            r={s.r * k}
            className="fill-accent/5 stroke-accent"
            strokeWidth={1.5}
            strokeDasharray="4 4"
          />
        ))}
        {axes
          ? (['x', 'y', 'z'] as const).map((a, i) => {
              const end = pr.project(i === 0 ? [L, 0, 0] : i === 1 ? [0, L, 0] : [0, 0, L]);
              const o = pr.project([0, 0, 0]);
              return (
                <g key={a}>
                  <line
                    x1={sx(o)}
                    y1={sy(o)}
                    x2={sx(end)}
                    y2={sy(end)}
                    className="stroke-text-muted"
                    strokeWidth={1}
                  />
                  <text x={sx(end) + 4} y={sy(end) - 4} className="fill-text-muted text-xs">
                    {a}
                  </text>
                </g>
              );
            })
          : null}
        {Object.entries(pr.points).map(([n, p]) => (
          <g key={n} data-testid={`pt3-${n}`}>
            <circle cx={sx(p)} cy={sy(p)} r={3} className="fill-text" />
            <text x={sx(p) + 6} y={sy(p) - 6} className="fill-text text-sm font-semibold">
              {subName(n)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function NetView({ solution, label }: { solution: SpaceSolution; label: string }) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  if (!solution.poly) return null;
  const n = netOf(solution.poly);
  const all = n.faces.flat();
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(...xs) - minX || 1;
  const h = Math.max(...ys) - minY || 1;
  const H = Math.min(Math.round(W * 0.8), 520);
  const k = Math.min((W - 24) / w, (H - 24) / h);
  const S = (p: P2) => `${12 + (p[0] - minX) * k},${H - 12 - (p[1] - minY) * k}`;
  return (
    <div ref={ref} className="overflow-hidden rounded-md border border-border bg-surface">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={label}
        data-testid="net-canvas"
      >
        {n.faces.map((f, i) => (
          <polygon
            key={i}
            points={f.map(S).join(' ')}
            className="fill-accent/10 stroke-text"
            strokeWidth={1.5}
          />
        ))}
      </svg>
    </div>
  );
}
