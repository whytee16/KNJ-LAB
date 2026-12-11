/** Plane and space vectors (plain tuples, no allocation-heavy classes). */
export type P2 = readonly [number, number];
export type P3 = readonly [number, number, number];

export const EPS = 1e-9;

export const add2 = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]];
export const sub2 = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
export const mul2 = (a: P2, k: number): P2 => [a[0] * k, a[1] * k];
export const dot2 = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1];
export const cross2 = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0];
export const len2 = (a: P2) => Math.hypot(a[0], a[1]);
export const dist2 = (a: P2, b: P2) => len2(sub2(a, b));
export const mid2 = (a: P2, b: P2): P2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const lerp2 = (a: P2, b: P2, t: number): P2 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];

export const add3 = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul3 = (a: P3, k: number): P3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot3 = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: P3, b: P3): P3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len3 = (a: P3) => Math.hypot(a[0], a[1], a[2]);
export const dist3 = (a: P3, b: P3) => len3(sub3(a, b));
export const lerp3 = (a: P3, b: P3, t: number): P3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const unit3 = (a: P3): P3 => {
  const l = len3(a);
  return l < EPS ? [0, 0, 0] : mul3(a, 1 / l);
};
export const centroid3 = (ps: readonly P3[]): P3 =>
  mul3(
    ps.reduce<P3>((s, p) => add3(s, p), [0, 0, 0]),
    1 / ps.length,
  );

export const deg = (rad: number) => (rad * 180) / Math.PI;
export const rad = (d: number) => (d * Math.PI) / 180;

/** Angle at the vertex v between rays v→a and v→b, degrees in [0, 180]. */
export function angle2(a: P2, v: P2, b: P2): number {
  const p = sub2(a, v);
  const q = sub2(b, v);
  return deg(Math.atan2(Math.abs(cross2(p, q)), dot2(p, q)));
}
export function angle3(a: P3, v: P3, b: P3): number {
  const p = sub3(a, v);
  const q = sub3(b, v);
  return deg(Math.atan2(len3(cross3(p, q)), dot3(p, q)));
}

/** Signed area of a polygon (counter-clockwise positive). */
export function signedArea(ps: readonly P2[]): number {
  let s = 0;
  for (let i = 0; i < ps.length; i++) s += cross2(ps[i]!, ps[(i + 1) % ps.length]!);
  return s / 2;
}

/** Area of a planar polygon in space. */
export function area3(ps: readonly P3[]): number {
  let n: P3 = [0, 0, 0];
  for (let i = 0; i < ps.length; i++) n = add3(n, cross3(ps[i]!, ps[(i + 1) % ps.length]!));
  return len3(n) / 2;
}

/** Projection of p onto the line ab and its parameter (0 at a, 1 at b). */
export function project2(p: P2, a: P2, b: P2): { q: P2; t: number } {
  const d = sub2(b, a);
  const l = dot2(d, d);
  const t = l < EPS ? 0 : dot2(sub2(p, a), d) / l;
  return { q: lerp2(a, b, t), t };
}

export const collinear2 = (a: P2, b: P2, c: P2, scale = 1) =>
  Math.abs(cross2(sub2(b, a), sub2(c, a))) <= 1e-9 * Math.max(1, scale * scale);

export function collinear3(a: P3, b: P3, c: P3): boolean {
  const s = Math.max(dist3(a, b), dist3(a, c), 1);
  return len3(cross3(sub3(b, a), sub3(c, a))) <= 1e-9 * s * s;
}

/** Relative closeness for checks of given against computed values. */
export const close = (x: number, y: number, rel = 1e-6) =>
  Math.abs(x - y) <= rel * Math.max(1, Math.abs(x), Math.abs(y));
