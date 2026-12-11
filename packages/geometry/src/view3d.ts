import type { Polyhedron, Round, SpaceSolution } from './solid.ts';
import { centroid3, cross3, dot3, sub3, type P2, type P3 } from './vec.ts';

/**
 * Textbook drawing of a solid (М-16): orthographic view from any direction; an edge is visible
 * when one of its faces looks at the viewer (exact for convex solids), otherwise it is dashed.
 * Solids of revolution are fine polyhedra whose generators are drawn only on the silhouette.
 */
export interface View {
  /** Turn around the vertical axis and tilt towards the viewer, degrees. */
  yaw: number;
  pitch: number;
}

export interface Projected {
  edges: { a: P2; b: P2; hidden: boolean }[];
  faces: { pts: P2[]; front: boolean }[];
  /** Screen position and depth of named points. */
  points: Record<string, P2>;
  /** The outline of a sphere (its projection is a circle). */
  circle?: { c: P2; r: number };
  project: (p: P3) => P2;
  /** Whether a segment between two points of the solid is seen (lies on a visible face). */
  segmentHidden: (a: P3, b: P3) => boolean;
}

const SEG = 48;

/** A solid of revolution as a polyhedron: `smooth` faces are not outlined. */
export function roundMesh(r: Round): { poly: Polyhedron; smooth: Set<number> } {
  const ring = (rad: number, z: number) =>
    Array.from({ length: SEG }, (_, i) => {
      const t = (2 * Math.PI * i) / SEG;
      return [rad * Math.cos(t), rad * Math.sin(t), z] as P3;
    });
  if (r.kind === 'sphere') {
    const v: P3[] = [];
    const faces: number[][] = [];
    const LAT = 16;
    for (let i = 0; i <= LAT; i++) {
      const phi = -Math.PI / 2 + (Math.PI * i) / LAT;
      v.push(...ring(r.r1 * Math.cos(phi), r.r1 * Math.sin(phi)));
    }
    for (let i = 0; i < LAT; i++)
      for (let j = 0; j < SEG; j++)
        faces.push([
          i * SEG + j,
          i * SEG + ((j + 1) % SEG),
          (i + 1) * SEG + ((j + 1) % SEG),
          (i + 1) * SEG + j,
        ]);
    return { poly: { names: [], v, faces, edges: [] }, smooth: new Set(faces.map((_, i) => i)) };
  }
  const bottom = ring(r.r1, 0);
  const top = r.kind === 'cone' ? [[0, 0, r.h] as P3] : ring(r.r2, r.h);
  const v = [...bottom, ...top];
  const faces: number[][] = [Array.from({ length: SEG }, (_, i) => SEG - 1 - i)];
  if (r.kind !== 'cone') faces.push(Array.from({ length: SEG }, (_, i) => SEG + i));
  const sideStart = faces.length;
  for (let i = 0; i < SEG; i++) {
    const j = (i + 1) % SEG;
    faces.push(r.kind === 'cone' ? [i, j, SEG] : [i, j, SEG + j, SEG + i]);
  }
  const edges: [number, number][] = [];
  for (let i = 0; i < SEG; i++) {
    edges.push([i, (i + 1) % SEG]);
    if (r.kind !== 'cone') edges.push([SEG + i, SEG + ((i + 1) % SEG)]);
    edges.push(r.kind === 'cone' ? [i, SEG] : [i, SEG + i]);
  }
  return {
    poly: { names: [], v, faces, edges },
    smooth: new Set(Array.from({ length: SEG }, (_, i) => sideStart + i)),
  };
}

export function projectSpace(sol: SpaceSolution, view: View): Projected | null {
  const yaw = (view.yaw * Math.PI) / 180;
  const pitch = (view.pitch * Math.PI) / 180;
  // Camera axes: right, up, towards the viewer.
  const right: P3 = [Math.cos(yaw), Math.sin(yaw), 0];
  const toViewer: P3 = [
    -Math.sin(yaw) * Math.cos(pitch) * -1,
    -Math.cos(yaw) * Math.cos(pitch),
    Math.sin(pitch),
  ];
  const upv = cross3(toViewer, right);
  const up: P3 = dot3(upv, [0, 0, 1]) < 0 ? [-upv[0], -upv[1], -upv[2]] : upv;
  const project = (p: P3): P2 => [dot3(p, right), -dot3(p, up)];

  const mesh = sol.poly
    ? { poly: sol.poly, smooth: new Set<number>() }
    : sol.round
      ? roundMesh(sol.round)
      : null;
  if (!mesh) return null;
  const { poly, smooth } = mesh;
  const centre = centroid3(poly.v);
  const front = poly.faces.map((f) => {
    const a = poly.v[f[0]!]!;
    let n = cross3(sub3(poly.v[f[1]!]!, a), sub3(poly.v[f[2]!]!, a));
    // Degenerate first triangle (cone apex fan, sphere poles): use another one.
    for (let k = 2; Math.hypot(...n) < 1e-12 && k + 1 < f.length; k++)
      n = cross3(sub3(poly.v[f[k]!]!, a), sub3(poly.v[f[k + 1]!]!, a));
    const outward =
      dot3(n, sub3(centroid3(f.map((i) => poly.v[i]!)), centre)) >= 0
        ? n
        : ([-n[0], -n[1], -n[2]] as P3);
    return dot3(outward, toViewer) > 1e-12;
  });
  const facesOf = new Map<string, number[]>();
  poly.faces.forEach((f, fi) =>
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length]!;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      facesOf.set(key, [...(facesOf.get(key) ?? []), fi]);
    }),
  );
  const edges: Projected['edges'] = [];
  const list = poly.edges.length
    ? poly.edges
    : [...facesOf.keys()].map((k) => k.split('-').map(Number) as [number, number]);
  for (const [a, b] of list) {
    const fs = facesOf.get(`${Math.min(a, b)}-${Math.max(a, b)}`) ?? [];
    const allSmooth = fs.length > 0 && fs.every((f) => smooth.has(f));
    const vis = fs.map((f) => front[f]);
    // On a smooth surface only the silhouette (front meets back) is drawn.
    if (allSmooth && !(vis.includes(true) && vis.includes(false))) continue;
    edges.push({ a: project(poly.v[a]!), b: project(poly.v[b]!), hidden: !vis.includes(true) });
  }
  const faces = poly.faces.map((f, i) => ({
    pts: f.map((x) => project(poly.v[x]!)),
    front: front[i]!,
  }));
  const points: Record<string, P2> = {};
  for (const [n, p] of Object.entries(sol.points)) points[n] = project(p);

  // A segment is seen when it lies in a face that looks at the viewer.
  const onFace = (p: P3, fi: number) => {
    const f = poly.faces[fi]!;
    const a = poly.v[f[0]!]!;
    const n = cross3(sub3(poly.v[f[1]!]!, a), sub3(poly.v[f[2]!]!, a));
    const len = Math.hypot(...n);
    return len > 1e-12 && Math.abs(dot3(n, sub3(p, a))) / len < 1e-7;
  };
  const segmentHidden = (a: P3, b: P3) =>
    !poly.faces.some((_, fi) => front[fi] && onFace(a, fi) && onFace(b, fi));

  return {
    edges,
    faces,
    points,
    ...(sol.round?.kind === 'sphere' ? { circle: { c: project([0, 0, 0]), r: sol.round.r1 } } : {}),
    project,
    segmentHidden,
  };
}

export const VIEWS: Record<'iso' | 'top' | 'front' | 'side', View> = {
  iso: { yaw: -25, pitch: 20 },
  top: { yaw: 0, pitch: 90 },
  front: { yaw: 0, pitch: 0 },
  side: { yaw: 90, pitch: 0 },
};
