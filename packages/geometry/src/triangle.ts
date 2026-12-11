import type { Issue } from '@knj/lab-kit';
import { issue } from '@knj/lab-kit';
import { close, deg, rad } from './vec.ts';

/**
 * Triangle by conditions (М-16): any of the sides a = BC, b = CA, c = AB and angles A, B, C
 * (degrees). Three independent elements with a side fix the triangle; fewer leave free
 * parameters (the student moves them); more are checked against the first three. Two sides and an
 * angle not between them can give two triangles — both are returned.
 */
export type TriKey = 'a' | 'b' | 'c' | 'A' | 'B' | 'C';
export const TRI_KEYS: TriKey[] = ['a', 'b', 'c', 'A', 'B', 'C'];
export type TriGiven = Partial<Record<TriKey, number>>;

export interface Tri {
  a: number;
  b: number;
  c: number;
  A: number;
  B: number;
  C: number;
}

export interface TriSolution {
  /** Possible triangles (0, 1 or 2). */
  variants: Tri[];
  issues: Issue[];
  /** Elements the model chose because the conditions do not fix them (the student moves them). */
  free: TriKey[];
  /** Conditions that fixed the triangle (the rest are checks). */
  used: TriKey[];
}

const SIDE = { A: 'a', B: 'b', C: 'c' } as const;
const ANGLE = { a: 'A', b: 'B', c: 'C' } as const;
const isSide = (k: TriKey): k is 'a' | 'b' | 'c' => k === 'a' || k === 'b' || k === 'c';
const fmt = (x: number) => Math.round(x * 1000) / 1000;

/** Completes a partial triangle from exactly the known elements, or returns the reason. */
function complete(known: TriGiven): { tris: Tri[]; fail?: Issue } {
  const k: TriGiven = { ...known };
  const angles = (['A', 'B', 'C'] as const).filter((x) => k[x] !== undefined);
  if (angles.length === 2) {
    const s = k[angles[0]!]! + k[angles[1]!]!;
    const third = (['A', 'B', 'C'] as const).find((x) => k[x] === undefined)!;
    k[third] = 180 - s;
  }
  const sides = (['a', 'b', 'c'] as const).filter((x) => k[x] !== undefined);
  if (sides.length === 3) {
    const [a, b, c] = [k.a!, k.b!, k.c!];
    const sorted = [a, b, c].sort((x, y) => x - y);
    if (sorted[0]! + sorted[1]! <= sorted[2]! * (1 + 1e-12))
      return {
        tris: [],
        fail: issue('impossible', 'geo.triangleInequality', {
          x: fmt(sorted[0]!),
          y: fmt(sorted[1]!),
          z: fmt(sorted[2]!),
          sum: fmt(sorted[0]! + sorted[1]!),
        }),
      };
    const A = deg(Math.acos((b * b + c * c - a * a) / (2 * b * c)));
    const B = deg(Math.acos((a * a + c * c - b * b) / (2 * a * c)));
    return { tris: [{ a, b, c, A, B, C: 180 - A - B }] };
  }
  const allAngles = k.A !== undefined && k.B !== undefined && k.C !== undefined;
  if (allAngles && sides.length >= 1) {
    const s = sides[0]!;
    const ratio = k[s]! / Math.sin(rad(k[ANGLE[s]]!));
    const t: Tri = {
      A: k.A!,
      B: k.B!,
      C: k.C!,
      a: ratio * Math.sin(rad(k.A!)),
      b: ratio * Math.sin(rad(k.B!)),
      c: ratio * Math.sin(rad(k.C!)),
    };
    return { tris: [t] };
  }
  if (sides.length === 2) {
    const [p, q] = sides as ['a' | 'b' | 'c', 'a' | 'b' | 'c'];
    const included = (['a', 'b', 'c'] as const).find((x) => x !== p && x !== q)!;
    const incAngle = ANGLE[included];
    if (k[incAngle] !== undefined) {
      // SAS: the third side by the law of cosines.
      const x = k[p]!;
      const y = k[q]!;
      const g = rad(k[incAngle]!);
      const z = Math.sqrt(x * x + y * y - 2 * x * y * Math.cos(g));
      return complete({ [p]: x, [q]: y, [included]: z });
    }
    // SSA: an angle opposite one of the two sides.
    const opp = ([p, q] as const).find((s) => k[ANGLE[s]] !== undefined);
    if (opp) {
      const other = opp === p ? q : p;
      const X = rad(k[ANGLE[opp]]!);
      const sinY = (k[other]! * Math.sin(X)) / k[opp]!;
      if (sinY > 1 + 1e-12)
        return {
          tris: [],
          fail: issue('impossible', 'geo.ssaNone', {
            side: opp,
            angle: ANGLE[opp],
            other,
            sin: fmt(sinY),
          }),
        };
      const Y1 = deg(Math.asin(Math.min(1, sinY)));
      const out: Tri[] = [];
      for (const Y of Math.abs(Y1 - 90) < 1e-9 ? [Y1] : [Y1, 180 - Y1]) {
        if (k[ANGLE[opp]]! + Y >= 180 - 1e-9) continue;
        const r = complete({ [opp]: k[opp]!, [ANGLE[opp]]: k[ANGLE[opp]]!, [ANGLE[other]]: Y });
        out.push(...r.tris);
      }
      if (!out.length)
        return {
          tris: [],
          fail: issue('impossible', 'geo.ssaNone', {
            side: opp,
            angle: ANGLE[opp],
            other,
            sin: fmt(sinY),
          }),
        };
      return { tris: out };
    }
  }
  return { tris: [] };
}

/** Number of independent elements a set of known keys carries (angles: at most two count). */
function rank(keys: TriKey[]): number {
  const sides = keys.filter(isSide).length;
  const angles = Math.min(2, keys.length - sides);
  return sides + angles;
}

export function solveTriangle(
  given: TriGiven,
  free: Partial<Record<TriKey, number>> = {},
  right?: 'A' | 'B' | 'C',
): TriSolution {
  const issues: Issue[] = [];
  const g: TriGiven = { ...given };
  if (right) g[right] = 90;
  for (const key of TRI_KEYS) {
    const v = g[key];
    if (v === undefined) continue;
    if (!(v > 0) || (!isSide(key) && v >= 180))
      return {
        variants: [],
        free: [],
        used: [],
        issues: [issue('impossible', 'geo.badValue', { key, v: fmt(v) })],
      };
  }
  // Angles that already do not fit.
  const angleKeys = (['A', 'B', 'C'] as const).filter((x) => g[x] !== undefined);
  for (let i = 0; i < angleKeys.length; i++)
    for (let j = i + 1; j < angleKeys.length; j++) {
      const s = g[angleKeys[i]!]! + g[angleKeys[j]!]!;
      if (s >= 180 - 1e-9)
        return {
          variants: [],
          free: [],
          used: [],
          issues: [
            issue('impossible', 'geo.angleSum', {
              x: angleKeys[i]!,
              y: angleKeys[j]!,
              sum: fmt(s),
            }),
          ],
        };
    }
  if (right) {
    const hyp = SIDE[right];
    for (const leg of (['a', 'b', 'c'] as const).filter((x) => x !== hyp))
      if (g[hyp] !== undefined && g[leg] !== undefined && g[leg]! >= g[hyp]!)
        return {
          variants: [],
          free: [],
          used: [],
          issues: [issue('impossible', 'geo.hypotenuse', { hyp: fmt(g[hyp]!), leg: fmt(g[leg]!) })],
        };
  }

  // Conditions that fix the triangle: the first independent ones (right angle first).
  // In the order the conditions were given («по первым трём условиям»).
  const order = [
    ...(right ? [right] : []),
    ...(Object.keys(given) as TriKey[]).filter((x) => TRI_KEYS.includes(x) && x !== right),
  ];
  const used: TriKey[] = [];
  for (const key of order)
    if (g[key] !== undefined && rank([...used, key]) > rank(used) && used.length < 3)
      used.push(key);
  // Missing conditions are free parameters the student moves.
  const freeKeys: TriKey[] = [];
  const known: TriGiven = Object.fromEntries(used.map((x) => [x, g[x]!]));
  const keysNow = () => [...used, ...freeKeys];
  if (!keysNow().some(isSide)) {
    freeKeys.push('c');
    known.c = free.c ?? 5;
  }
  // The angle between two known sides first (then the triangle is fixed by SAS).
  const between = (x: 'A' | 'B' | 'C') =>
    (['a', 'b', 'c'] as const).filter((q) => q !== SIDE[x]).every((q) => known[q] !== undefined);
  const angleOrder = (['C', 'B', 'A'] as const)
    .slice()
    .sort((x, y) => Number(between(y)) - Number(between(x)));
  for (const key of angleOrder) {
    if (rank(keysNow()) >= 3) break;
    if (known[key] !== undefined) continue;
    const s = (['A', 'B', 'C'] as const).reduce((t, x) => t + (known[x] ?? 0), 0);
    const want = free[key] ?? Math.min(60, (180 - s) / 2);
    freeKeys.push(key);
    known[key] = Math.min(Math.max(want, 1), 180 - s - 1);
  }
  const r = complete(known);
  if (r.fail) return { variants: [], free: freeKeys, used, issues: [r.fail] };
  // Extra conditions check the triangle; with two variants they may pick one.
  const extra = TRI_KEYS.filter((x) => g[x] !== undefined && !used.includes(x));
  let tris = r.tris;
  for (const key of extra) {
    const fits = tris.filter((t) => close(t[key], g[key]!));
    if (!fits.length) {
      issues.push(
        issue(
          'impossible',
          'geo.conditionConflict',
          { key, expected: fmt(tris[0]![key]), given: fmt(g[key]!) },
          key,
        ),
      );
      return { variants: tris, free: freeKeys, used, issues };
    }
    tris = fits;
  }
  if (tris.length === 2) issues.push(issue('note', 'geo.twoTriangles'));
  if (freeKeys.length)
    issues.push(
      issue('note', 'geo.underdetermined', {
        n: freeKeys.length,
        keys: freeKeys.join(', '),
      }),
    );
  return { variants: tris, free: freeKeys, used, issues };
}

/** Vertices for drawing: A at the origin, B on the x axis, C above. */
export function placeTriangle(t: Tri): {
  A: [number, number];
  B: [number, number];
  C: [number, number];
} {
  return {
    A: [0, 0],
    B: [t.c, 0],
    C: [t.b * Math.cos(rad(t.A)), t.b * Math.sin(rad(t.A))],
  };
}
