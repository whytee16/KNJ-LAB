'use client';

/** SVG pieces of the force labs (Ф-06, Ф-07): force arrows with markers and a dynamometer. */

/** A force arrow from (x, y) at the angle `deg` (0 — to the right, 90 — up). */
export function Arrow({
  x,
  y,
  len,
  deg,
  label,
  tone,
  testId,
}: {
  x: number;
  y: number;
  len: number;
  deg: number;
  label: string;
  tone: 'text' | 'accent' | 'danger' | 'info' | 'success';
  testId?: string;
}) {
  if (len < 1) return null;
  const r = (deg * Math.PI) / 180;
  const x2 = x + len * Math.cos(r);
  const y2 = y - len * Math.sin(r);
  const STROKE = {
    text: 'stroke-text',
    accent: 'stroke-accent',
    danger: 'stroke-danger',
    info: 'stroke-info',
    success: 'stroke-success',
  } as const;
  const FILL = {
    text: 'fill-text',
    accent: 'fill-accent',
    danger: 'fill-danger',
    info: 'fill-info',
    success: 'fill-success',
  } as const;
  return (
    <g data-testid={testId}>
      <line
        x1={x}
        y1={y}
        x2={x2}
        y2={y2}
        className={STROKE[tone]}
        strokeWidth={2}
        markerEnd={`url(#force-arrow-${tone})`}
      />
      <text
        x={x2 + 6 * Math.cos(r)}
        y={y2 - 6 * Math.sin(r) + 4}
        textAnchor={Math.cos(r) < -0.3 ? 'end' : Math.cos(r) > 0.3 ? 'start' : 'middle'}
        className={`${FILL[tone]} text-[11px]`}
      >
        {label}
      </text>
    </g>
  );
}

export function Markers() {
  const tones = ['text', 'accent', 'danger', 'info', 'success'] as const;
  const FILL = {
    text: 'fill-text',
    accent: 'fill-accent',
    danger: 'fill-danger',
    info: 'fill-info',
    success: 'fill-success',
  } as const;
  return (
    <defs>
      {tones.map((tone) => (
        <marker
          key={tone}
          id={`force-arrow-${tone}`}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M0 0 L10 5 L0 10 z" className={FILL[tone]} />
        </marker>
      ))}
    </defs>
  );
}

/** A spring dynamometer drawn along a line: body, spring, pointer; `shown` is its reading. */
export function Dynamometer({
  x,
  y,
  deg,
  fill,
  shown,
  testId,
}: {
  x: number;
  y: number;
  deg: number;
  /** Pointer position on the scale, 0…1 (over 1 — «зашкал»). */
  fill: number;
  shown: string;
  testId: string;
}) {
  const L = 92;
  const p = Math.min(1, Math.max(0, fill));
  return (
    <g transform={`translate(${x} ${y}) rotate(${-deg})`} data-testid={testId}>
      <rect x={0} y={-9} width={L} height={18} rx={4} className="fill-surface stroke-text-muted" />
      {Array.from({ length: 11 }, (_, i) => (
        <line
          key={i}
          x1={10 + (i * (L - 20)) / 10}
          x2={10 + (i * (L - 20)) / 10}
          y1={-9}
          y2={i % 5 === 0 ? -3 : -6}
          className="stroke-text-muted"
          strokeWidth={0.8}
        />
      ))}
      <line
        x1={10 + p * (L - 20)}
        x2={10 + p * (L - 20)}
        y1={-9}
        y2={9}
        className={fill > 1 ? 'stroke-danger' : 'stroke-accent'}
        strokeWidth={2.5}
      />
      <text
        x={L / 2}
        y={22}
        textAnchor="middle"
        className={`${fill > 1 ? 'fill-danger' : 'fill-text'} font-num text-[11px]`}
        transform={Math.abs(deg) > 60 ? `rotate(${deg} ${L / 2} 22)` : undefined}
      >
        {shown}
      </text>
    </g>
  );
}
