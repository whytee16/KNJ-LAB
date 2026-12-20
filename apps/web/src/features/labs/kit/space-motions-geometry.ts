export type V3 = [number, number, number];
type P = readonly [number, number, number];

/**
 * School coordinates (x right, y away from the viewer, z up) → scene coordinates (y up):
 * (x, y, z) → (x, z, −y). The map keeps the right-handed orientation.
 */
export const toScene = (p: P, s: number, lift = 0): V3 => [p[0] * s, p[2] * s + lift, -p[1] * s];

/** Half-length of the axes (whole units) and the scene scale so that the axes fit the view. */
export function motionScale(...sets: (readonly P[])[]) {
  let m = 0;
  for (const set of sets)
    for (const p of set) m = Math.max(m, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
  const half = Math.max(4, Math.ceil(m) + 1);
  return { half, s: 3.2 / half };
}

/** «A1» → «A₁». */
export const vertexLabel = (name: string) => name.replace(/1$/, '₁');

/** A coordinate for readouts: «−3», «1,5», «2,12». */
export const coordText = (v: number) =>
  String(Number(v.toFixed(2)))
    .replace('.', ',')
    .replace('-', '−');

/** «(−3; 3; 2)». */
export const pointText = (p: P) => `(${p.map(coordText).join('; ')})`;
