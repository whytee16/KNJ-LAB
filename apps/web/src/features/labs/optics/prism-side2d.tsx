'use client';

import { prism, type PrismParams, type Vec } from '@knj/physics';
import { useMeasuredWidth } from '@knj/ui/game';
import { svgFrame } from './common';
import { prismLayout } from './prism-geometry';

const SCREEN_DIST = 2.2;

/** Outgoing ray to the screen, or a fixed length past the prism when it misses the screen. */
export function rayEnd(r: { exit: Vec; out: Vec | null; hit: Vec | null }, length: number) {
  if (r.hit) return r.hit;
  if (!r.out) return null;
  const dx = r.out.x - r.exit.x;
  const dy = r.out.y - r.exit.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: r.exit.x + (dx / l) * length, y: r.exit.y + (dy / l) * length };
}

/**
 * Textbook view of the prism from above the bench: apex angle A, the normal at the first face,
 * the light from the lamp, the colours in the glass and the spectrum on the screen.
 */
export function PrismSide2D({
  params,
  label,
  labels,
}: {
  params: PrismParams;
  label: string;
  labels: { white: string; screen: string; tir: string; lamp: string };
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  // Wide and low: the experiment runs along the bench, so phones get a shorter drawing.
  const H = Math.round(Math.min(380, Math.max(240, W * 0.6)));
  const g = prismLayout(params, { screenDist: SCREEN_DIST, screenHalf: 0.55 });
  const ends = g.rays.map((r) => rayEnd(r, SCREEN_DIST * 1.1));
  const pts: Vec[] = [
    g.start,
    ...g.corners,
    ...ends.filter((e): e is Vec => e !== null),
    ...(g.screen
      ? [-1, 1].map((k) => ({
          x: g.screen!.center.x + g.screen!.along.x * g.screen!.half * k,
          y: g.screen!.center.y + g.screen!.along.y * g.screen!.half * k,
        }))
      : []),
  ];
  const box = {
    x0: Math.min(...pts.map((p) => p.x)) - 0.15,
    x1: Math.max(...pts.map((p) => p.x)) + 0.15,
    y0: Math.min(...pts.map((p) => p.y)) - 0.2,
    y1: Math.max(...pts.map((p) => p.y)) + 0.2,
  };
  const { X, Y } = svgFrame(W, H, box, 20);
  const seg = (a: Vec, b: Vec) => ({ x1: X(a.x), y1: Y(a.y), x2: X(b.x), y2: Y(b.y) });
  const [apex, left, right] = g.corners;
  // Normal at the first face, through the point of incidence.
  const face = { x: apex.x - left.x, y: apex.y - left.y };
  const fl = Math.hypot(face.x, face.y);
  const nrm = { x: -face.y / fl, y: face.x / fl };
  const normal = (k: number) => ({ x: g.entry.x + nrm.x * k, y: g.entry.y + nrm.y * k });
  // The angle of incidence sits between the normal and the incoming ray.
  const back = { x: g.start.x - g.entry.x, y: g.start.y - g.entry.y };
  const bl = Math.hypot(back.x, back.y) || 1;
  const mid = { x: back.x / bl + nrm.x, y: back.y / bl + nrm.y };
  const ml = Math.hypot(mid.x, mid.y) || 1;
  const iAt = { x: g.entry.x + (mid.x / ml) * 0.22, y: g.entry.y + (mid.y / ml) * 0.22 };
  const white = params.light === 0;
  const lost = g.rays.every((r) => r.out === null);
  return (
    <div ref={ref} data-testid="scene-2d">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="w-full">
        <polygon
          points={[apex, left, right].map((p) => `${X(p.x)},${Y(p.y)}`).join(' ')}
          className="fill-info/10 stroke-text"
          strokeWidth={1.5}
          strokeLinejoin="round"
          data-testid="prism-shape"
        />
        <line
          {...seg(normal(-0.45), normal(0.55))}
          className="stroke-text-muted"
          strokeDasharray="5 4"
        />
        <text x={X(apex.x)} y={Y(apex.y) - 6} textAnchor="middle" className="fill-text text-sm">
          {prism.params.A.symbol}
        </text>
        {/* Lamp with a slit. */}
        <rect
          x={X(g.start.x) - 9}
          y={Y(g.start.y) - 9}
          width={18}
          height={18}
          rx={3}
          className="fill-text"
        />
        <text x={X(g.start.x) - 9} y={Y(g.start.y) + 24} className="fill-text-muted text-xs">
          {labels.lamp}
        </text>
        <line
          {...seg(g.start, g.entry)}
          stroke={white ? undefined : g.rays[0]!.color}
          className={white ? 'stroke-text' : undefined}
          strokeWidth={3}
          data-ray="incident"
        />
        {white ? (
          <text
            x={X(g.start.x) - 9}
            y={Y(g.start.y) - 16}
            className="fill-text text-xs font-medium"
          >
            {labels.white}
          </text>
        ) : null}
        <text
          x={X(iAt.x)}
          y={Y(iAt.y) + 4}
          textAnchor="middle"
          className="fill-text text-sm font-semibold italic"
        >
          {prism.params.i.symbol}
        </text>
        {g.rays.map((r, k) => {
          const end = ends[k];
          return (
            <g key={r.nm} data-nm={r.nm}>
              <line {...seg(r.entry, r.exit)} stroke={r.color} strokeWidth={1.6} />
              {r.back ? (
                <line
                  {...seg(r.exit, r.back)}
                  stroke={r.color}
                  strokeWidth={1.2}
                  strokeOpacity={0.6}
                  strokeDasharray="4 3"
                  data-ray="reflected"
                />
              ) : null}
              {end ? (
                <line
                  {...seg(r.exit, end)}
                  stroke={r.color}
                  strokeWidth={white ? 1.6 : 2.5}
                  data-ray="out"
                />
              ) : null}
            </g>
          );
        })}
        {g.screen ? (
          <g data-testid="prism-screen">
            <line
              {...seg(
                {
                  x: g.screen.center.x - g.screen.along.x * g.screen.half,
                  y: g.screen.center.y - g.screen.along.y * g.screen.half,
                },
                {
                  x: g.screen.center.x + g.screen.along.x * g.screen.half,
                  y: g.screen.center.y + g.screen.along.y * g.screen.half,
                },
              )}
              className="stroke-text-muted"
              strokeWidth={5}
              strokeLinecap="round"
            />
            {g.band.map((b) => (
              <circle key={b.nm} cx={X(b.at.x)} cy={Y(b.at.y)} r={2.6} fill={b.color} />
            ))}
            {!white && g.rays[0]!.hit ? (
              <circle
                cx={X(g.rays[0]!.hit.x)}
                cy={Y(g.rays[0]!.hit.y)}
                r={4}
                fill={g.rays[0]!.color}
              />
            ) : null}
            <text
              x={X(g.screen.center.x + g.screen.along.x * (g.screen.half + 0.12))}
              y={Y(g.screen.center.y + g.screen.along.y * (g.screen.half + 0.12))}
              textAnchor="middle"
              className="fill-text-muted text-xs"
            >
              {labels.screen}
            </text>
          </g>
        ) : null}
        {lost ? (
          <text
            x={X((left.x + right.x) / 2)}
            y={Y(0) + 20}
            textAnchor="middle"
            className="fill-text text-sm font-semibold"
            data-testid="tir-label"
          >
            {labels.tir}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
