'use client';

import { CORD_LENGTH, waveAt, waveFront, waveNodes, type WaveParams } from '@knj/physics';
import { useMeasuredWidth } from '@knj/ui/game';
import type { WaveLabels } from './waves-scene3d';

const COILS = 72;

/**
 * Side view at true scale: the cord (or the spring's coils), the ruler in metres, the marked
 * point, how far the wave has run, the nodes of a standing wave and one wavelength.
 */
export function WavesSide2D({
  params,
  t,
  label,
  labels,
}: {
  params: WaveParams;
  t: number;
  label: string;
  labels: WaveLabels;
}) {
  const [ref, W] = useMeasuredWidth<HTMLDivElement>(640);
  const H = Math.round(Math.min(300, Math.max(200, W * 0.42)));
  const pad = 28;
  const k = (W - 2 * pad) / CORD_LENGTH; // px per metre on both axes
  const X = (x: number) => pad + x * k;
  const midY = H * 0.46;
  const Y = (s: number) => midY - s * k;
  const standing = params.mode === 1;
  const longitudinal = params.kind === 1;
  const front = waveFront(params, t);
  const freq = standing ? (params.n * params.v) / (2 * CORD_LENGTH) : params.f;
  const lambda = params.v / freq;
  const T = 1 / freq;
  let dimFrom: number | null = null;
  if (!standing) {
    for (let j = 0; j < 40; j++) {
      const x = params.v * (t - (0.25 + j) * T);
      if (x < 0) break;
      if (x + lambda <= front + 1e-9) dimFrom = x;
    }
  } else if (params.n >= 2) dimFrom = 0;
  const dimTo = dimFrom === null ? null : dimFrom + (standing ? lambda / 2 : lambda);
  const dimY = Y(params.A / 100) - 22;
  const cord = Array.from({ length: 241 }, (_, j) => {
    const x = (CORD_LENGTH * j) / 240;
    return `${j ? 'L' : 'M'}${X(x).toFixed(1)},${Y(waveAt(params, x, t)).toFixed(1)}`;
  }).join('');
  const sp = waveAt(params, params.xp, t);
  const mark = longitudinal ? { x: X(params.xp + sp), y: midY } : { x: X(params.xp), y: Y(sp) };
  const rulerY = H - 34;
  return (
    <div ref={ref} data-testid="scene-2d">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="w-full">
        <line
          x1={X(0)}
          x2={X(CORD_LENGTH)}
          y1={midY}
          y2={midY}
          className="stroke-border"
          strokeDasharray="4 4"
        />
        {!standing && front < CORD_LENGTH ? (
          <line
            x1={X(front)}
            x2={X(front)}
            y1={midY - 40}
            y2={midY + 40}
            className="stroke-text-muted"
            strokeDasharray="3 3"
            data-testid="wave-front"
          />
        ) : null}
        {longitudinal ? (
          Array.from({ length: COILS }, (_, j) => {
            const x = (CORD_LENGTH * j) / (COILS - 1);
            const xs = X(x + waveAt(params, x, t));
            return (
              <line
                key={j}
                x1={xs}
                x2={xs}
                y1={midY - 16}
                y2={midY + 16}
                className="stroke-text"
                strokeWidth={1.6}
              />
            );
          })
        ) : (
          <path
            d={cord}
            fill="none"
            className="stroke-accent"
            strokeWidth={3}
            strokeLinejoin="round"
            data-testid="wave-cord"
          />
        )}
        {waveNodes(params).map((x) => (
          <circle key={x} cx={X(x)} cy={midY} r={4} className="fill-info" data-testid="wave-node" />
        ))}
        <circle
          cx={mark.x}
          cy={mark.y}
          r={6}
          className="fill-danger stroke-surface"
          strokeWidth={2}
          data-testid="wave-point"
        />
        <text
          x={mark.x}
          y={midY + (longitudinal ? 34 : 50)}
          textAnchor="middle"
          className="fill-danger text-xs font-medium"
        >
          {labels.point}
        </text>
        {dimFrom !== null && dimTo !== null ? (
          <g className="stroke-text" data-testid="wave-lambda">
            <line x1={X(dimFrom)} x2={X(dimTo)} y1={dimY} y2={dimY} strokeWidth={1.2} />
            <line x1={X(dimFrom)} x2={X(dimFrom)} y1={dimY - 6} y2={dimY + 6} strokeWidth={1.2} />
            <line x1={X(dimTo)} x2={X(dimTo)} y1={dimY - 6} y2={dimY + 6} strokeWidth={1.2} />
            <text
              x={(X(dimFrom) + X(dimTo)) / 2}
              y={dimY - 6}
              textAnchor="middle"
              className="fill-text stroke-none text-xs font-semibold"
            >
              {standing ? labels.halfLambda : labels.lambda}
            </text>
          </g>
        ) : null}
        {/* Ruler, metres. */}
        <line x1={X(0)} x2={X(CORD_LENGTH)} y1={rulerY} y2={rulerY} className="stroke-text-muted" />
        {Array.from({ length: CORD_LENGTH * 2 + 1 }, (_, j) => (
          <line
            key={j}
            x1={X(j / 2)}
            x2={X(j / 2)}
            y1={rulerY}
            y2={rulerY + (j % 2 ? 5 : 9)}
            className="stroke-text-muted"
          />
        ))}
        {Array.from({ length: CORD_LENGTH + 1 }, (_, j) => (
          <text
            key={j}
            x={X(j)}
            y={rulerY + 22}
            textAnchor="middle"
            className="font-num fill-text-muted text-xs"
          >
            {`${j} ${labels.metre}`}
          </text>
        ))}
      </svg>
    </div>
  );
}
