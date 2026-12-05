import { z } from 'zod';
import { FigureError, label, labels, num, type Prim, type Pt } from './figure-base.ts';

/**
 * Ray optics (ADR-0015):
 * - `refraction` — a boundary of two media with the normal and the incident ray; the reflected and
 *   the refracted rays are drawn only by flag (they are often the answer). The refracted ray obeys
 *   n₁ sin α = n₂ sin β and is left out under total internal reflection.
 * - `mirror` — a plane mirror with the incident ray; the reflected ray by flag.
 * - `lens` — a thin lens with the axis, F and 2F on both sides and an object arrow; the image and
 *   the construction rays only by flag.
 */
export const opticsSchema = z.object({
  kind: z.literal('optics'),
  setup: z.enum(['refraction', 'mirror', 'lens']),
  /** Angle of incidence from the normal, degrees (refraction, mirror). */
  angle: num.optional(),
  /** Refractive indices above and below the boundary. */
  n1: num.default(1),
  n2: num.default(1.5),
  lens: z.enum(['converging', 'diverging']).default('converging'),
  /** Focal length (positive for both lenses), object distance and height. */
  f: num.optional(),
  d: num.optional(),
  h: num.default(1),
  show: z
    .object({
      reflected: z.boolean().default(false),
      refracted: z.boolean().default(false),
      image: z.boolean().default(false),
      rays: z.boolean().default(false),
    })
    .default({ reflected: false, refracted: false, image: false, rays: false }),
  /** Angle labels (incidence, refraction, reflection), media names, object and image names. */
  labels: labels(['alpha', 'beta', 'gamma', 'top', 'bottom', 'object', 'image'] as const),
});
export type OpticsSpec = z.infer<typeof opticsSchema>;

const rad = (deg: number) => (deg * Math.PI) / 180;
const need = (v: number | undefined, what: string) => {
  if (v === undefined || !Number.isFinite(v) || !(v > 0))
    throw new FigureError(`${what} must be positive`);
  return v;
};

export function opticsPrims(
  spec: OpticsSpec,
  n: (v: string | number) => number,
  L: (s: string | undefined) => string | undefined,
): Prim[] {
  return spec.setup === 'lens' ? lens(spec, n, L) : boundary(spec, n, L);
}

function boundary(
  spec: OpticsSpec,
  n: (v: string | number) => number,
  L: (s: string | undefined) => string | undefined,
): Prim[] {
  const a = rad(spec.angle === undefined ? NaN : n(spec.angle));
  if (!(a >= 0 && a < Math.PI / 2)) throw new FigureError('angle of incidence must be 0…90°');
  const lab = spec.labels;
  const R = 3;
  const out: Prim[] = [];
  out.push({
    t: 'line',
    a: [-R * 1.2, 0],
    b: [R * 1.2, 0],
    tone: 'ink',
    width: spec.setup === 'mirror' ? 3 : 2,
  });
  if (spec.setup === 'mirror')
    for (let x = -R * 1.1; x <= R * 1.1 + 1e-9; x += R * 0.2)
      out.push({ t: 'line', a: [x, 0], b: [x - 0.25, -0.3], tone: 'muted', width: 1.2 });
  else {
    out.push({
      t: 'poly',
      pts: [
        [-R * 1.2, 0],
        [R * 1.2, 0],
        [R * 1.2, -R],
        [-R * 1.2, -R],
      ],
      closed: true,
      fill: 'liquid',
    });
    if (lab.top)
      out.push({ t: 'text', at: [-R * 1.15, R * 0.85], s: L(lab.top)!, anchor: 'start' });
    if (lab.bottom)
      out.push({ t: 'text', at: [-R * 1.15, -R * 0.85], s: L(lab.bottom)!, anchor: 'start' });
  }
  out.push({ t: 'line', a: [0, -R], b: [0, R], tone: 'muted', dash: true, width: 1.2 });
  const s = Math.sin(a);
  const c = Math.cos(a);
  out.push({ t: 'arrow', a: [-R * s, R * c], b: [-R * s * 0.45, R * c * 0.45], tone: 'accent' });
  out.push({ t: 'line', a: [-R * s * 0.45, R * c * 0.45], b: [0, 0], tone: 'accent' });
  const arc = (from: number, to: number, s: string | undefined, r: number) => {
    if (to - from < 1e-6) return;
    out.push({ t: 'arc', c: [0, 0], r, a0: from, a1: to, tone: 'info' });
    if (s) {
      const m = (from + to) / 2;
      out.push({
        t: 'text',
        at: [(r + 0.45) * Math.cos(m), (r + 0.45) * Math.sin(m)],
        s: L(s)!,
        tone: 'info',
      });
    }
  };
  arc(Math.PI / 2, Math.PI / 2 + a, lab.alpha, 1);
  if (spec.show.reflected) {
    out.push({ t: 'arrow', a: [0, 0], b: [R * s, R * c], tone: 'accent' });
    arc(Math.PI / 2 - a, Math.PI / 2, lab.gamma, 1.25);
  }
  if (spec.setup === 'refraction' && spec.show.refracted) {
    const n1 = need(n(spec.n1), 'n1');
    const n2 = need(n(spec.n2), 'n2');
    const sb = (n1 / n2) * s;
    // Total internal reflection: there is no refracted ray to draw.
    if (sb < 1) {
      const b = Math.asin(sb);
      out.push({ t: 'arrow', a: [0, 0], b: [R * Math.sin(b), -R * Math.cos(b)], tone: 'accent' });
      arc(-Math.PI / 2, -Math.PI / 2 + b, lab.beta, 1);
    }
  }
  return out;
}

function lens(
  spec: OpticsSpec,
  n: (v: string | number) => number,
  L: (s: string | undefined) => string | undefined,
): Prim[] {
  const f = need(spec.f === undefined ? undefined : n(spec.f), 'f');
  const d = need(spec.d === undefined ? undefined : n(spec.d), 'd');
  const h = need(n(spec.h), 'h');
  const conv = spec.lens === 'converging';
  const F = conv ? f : -f;
  const wantImage = spec.show.image || spec.show.rays;
  if (wantImage && conv && Math.abs(d - f) < 1e-9)
    throw new FigureError('object in the focus has no image');
  const di = wantImage ? (F * d) / (d - F) : 0;
  const hi = wantImage ? (-h * di) / d : 0;
  const right = Math.max(2 * f, wantImage && di > 0 ? di : 0) + f * 0.4;
  const left = Math.max(2 * f, d, wantImage && di < 0 ? -di : 0) + f * 0.4;
  const H = Math.max(h, wantImage ? Math.abs(hi) : 0) * 1.3 + f * 0.15;
  const out: Prim[] = [];
  out.push({ t: 'line', a: [-left, 0], b: [right, 0], tone: 'muted', width: 1.2 });
  if (conv) {
    out.push({ t: 'arrow', a: [0, 0], b: [0, H], tone: 'info' });
    out.push({ t: 'arrow', a: [0, 0], b: [0, -H], tone: 'info' });
  } else {
    out.push({ t: 'line', a: [0, -H], b: [0, H], tone: 'info' });
    const k = H * 0.12;
    out.push({ t: 'arrow', a: [0, H + k * 1.5], b: [0, H - k * 0.2], tone: 'info' });
    out.push({ t: 'arrow', a: [0, -H - k * 1.5], b: [0, -H + k * 0.2], tone: 'info' });
  }
  const g = f * 0.12;
  for (const [x, s] of [
    [-f, 'F'],
    [f, 'F'],
    [-2 * f, '2F'],
    [2 * f, '2F'],
  ] as const) {
    out.push({ t: 'dot', at: [x, 0], tone: 'ink' });
    out.push({ t: 'text', at: [x, -g * 2.4], s });
  }
  const top: Pt = [-d, h];
  out.push({ t: 'arrow', a: [-d, 0], b: top, tone: 'accent' });
  if (spec.labels.object)
    out.push({
      t: 'text',
      at: [-d - g, h + g * 1.6],
      s: L(spec.labels.object)!,
      anchor: 'end',
      tone: 'accent',
    });
  if (spec.show.rays) {
    // Ray parallel to the axis, then through the back focus (or as if from the front one).
    out.push({ t: 'line', a: top, b: [0, h], tone: 'accent', width: 1.4 });
    const dir: Pt = conv ? [f, -h] : [f, h];
    const k = (right - 0) / dir[0];
    out.push({ t: 'line', a: [0, h], b: [dir[0] * k, h + dir[1] * k], tone: 'accent', width: 1.4 });
    if (!conv || di < 0) {
      // Back extension to a virtual image.
      const x0 = Math.min(di, -f);
      const t = x0 / dir[0];
      out.push({
        t: 'line',
        a: [0, h],
        b: [dir[0] * t, h + dir[1] * t],
        tone: 'accent',
        width: 1.1,
        dash: true,
      });
    }
    // Ray through the optical centre goes straight on.
    const t2 = right / d;
    out.push({ t: 'line', a: top, b: [right, -h * t2], tone: 'accent', width: 1.4 });
    if (di < 0)
      out.push({ t: 'line', a: [0, 0], b: [di, hi], tone: 'accent', width: 1.1, dash: true });
  }
  if (spec.show.image) {
    const virtual = di < 0;
    if (virtual) out.push({ t: 'line', a: [di, 0], b: [di, hi], tone: 'success', dash: true });
    else out.push({ t: 'arrow', a: [di, 0], b: [di, hi], tone: 'success' });
    if (spec.labels.image)
      out.push({
        t: 'text',
        at: [di + g, hi + (hi > 0 ? g * 1.6 : -g * 1.6)],
        s: L(spec.labels.image)!,
        anchor: 'start',
        tone: 'success',
      });
  }
  return out;
}
