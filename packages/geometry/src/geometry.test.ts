import { isBlocked } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import {
  dependents,
  exactForm,
  geometryLab,
  netOf,
  solvePlane,
  solveSpace,
  solveTriangle,
  projectSpace,
  VIEWS,
  signedArea,
  type Object2D,
  type Object3D,
  type PlaneState,
  type SolidSpec,
  type SpaceState,
} from './index.ts';

const plane = (
  figure: PlaneState['figure'],
  objects: Object2D[] = [],
  points: PlaneState['points'] = [],
): PlaneState => ({
  figure,
  free: {},
  variant: 0,
  points,
  objects,
});
const space = (solid: SolidSpec, objects: Object3D[] = []): SpaceState => ({ solid, objects });
const keys = (issues: { key: string; kind: string }[]) => issues.map((i) => i.key);

describe('exact forms', () => {
  it('recognises roots, fractions and π', () => {
    expect(exactForm(4 * Math.sqrt(3))?.text).toBe('4√3');
    expect(exactForm((32 * Math.PI) / 3)?.text).toBe('32π/3');
    expect(exactForm(2.5)?.text).toBe('5/2');
    expect(exactForm(Math.sqrt(2) / 2)?.tex).toBe('\\frac{\\sqrt{2}}{2}');
    expect(exactForm(Math.E)).toBeNull();
  });
});

describe('triangle by conditions', () => {
  it('always has angles summing to 180° and obeys Pythagoras', () => {
    for (const given of [
      { a: 5, b: 6, c: 7 },
      { a: 4, b: 9, C: 30 },
      { c: 10, A: 40, B: 75 },
      { a: 7, A: 50, C: 20 },
    ]) {
      const t = solveTriangle(given).variants[0]!;
      expect(t.A + t.B + t.C).toBeCloseTo(180, 9);
    }
    const r = solveTriangle({ a: 3, b: 4 }, {}, 'C').variants[0]!;
    expect(r.c).toBeCloseTo(5, 12);
    expect(r.a ** 2 + r.b ** 2).toBeCloseTo(r.c ** 2, 9);
  });

  it('refuses the impossible triangles of the specification', () => {
    expect(keys(solveTriangle({ a: 2, b: 3, c: 6 }).issues)).toEqual(['geo.triangleInequality']);
    expect(solveTriangle({ a: 2, b: 3, c: 6 }).issues[0]!.vars).toMatchObject({
      x: 2,
      y: 3,
      z: 6,
      sum: 5,
    });
    expect(keys(solveTriangle({ A: 100, B: 90 }).issues)).toEqual(['geo.angleSum']);
    expect(keys(solveTriangle({ c: 5, a: 7 }, {}, 'C').issues)).toEqual(['geo.hypotenuse']);
    // AB = 3, BC = 4, ∠B = 90°, AC = 6: by the first three AC = 5.
    const conflict = solveTriangle({ c: 3, a: 4, b: 6 }, {}, 'B');
    expect(keys(conflict.issues)).toEqual(['geo.conditionConflict']);
    expect(conflict.issues[0]!.vars).toMatchObject({ key: 'b', expected: 5, given: 6 });
  });

  it('shows both triangles for two sides and an angle not between them', () => {
    const s = solveTriangle({ a: 6, b: 8, A: 40 });
    expect(s.variants).toHaveLength(2);
    expect(keys(s.issues)).toContain('geo.twoTriangles');
    expect(keys(solveTriangle({ a: 3, b: 8, A: 60 }).issues)).toEqual(['geo.ssaNone']);
  });

  it('reports missing conditions as free parameters', () => {
    const s = solveTriangle({ b: 4, c: 5 });
    expect(s.free).toEqual(['A']);
    expect(keys(s.issues)).toContain('geo.underdetermined');
    const moved = solveTriangle({ b: 4, c: 5 }, { A: 90 });
    expect(moved.variants[0]!.a).toBeCloseTo(Math.sqrt(41), 12);
  });
});

describe('plane constructions', () => {
  const tri = { kind: 'triangle' as const, given: { a: 7, b: 5, c: 3 } };

  it('computes the triangle readouts exactly', () => {
    const s = solvePlane(plane({ kind: 'triangle', given: { a: 3, b: 4 }, right: 'C' }));
    expect(s.values.area).toBeCloseTo(6, 12);
    expect(s.values.R).toBeCloseTo(2.5, 12);
    expect(s.values.r).toBeCloseTo(1, 12);
    expect(s.values.hC).toBeCloseTo(2.4, 12);
  });

  it('drops an altitude of an obtuse triangle onto the extension', () => {
    // a = 7, b = 5, c = 3: the angle A is 120°, the altitude from B falls outside AC.
    const s = solvePlane(
      plane(tri, [{ id: 'o1', t: 'foot', kind: 'altitude', name: 'H', from: 'B', p: ['A', 'C'] }]),
    );
    expect(s.values.A).toBeCloseTo(120, 9);
    expect(keys(s.issues)).toContain('geo.footOutside');
    expect(s.drawn.some((d) => d.kind === 'extension')).toBe(true);
  });

  it('puts the circumcentre of an obtuse triangle outside it', () => {
    const s = solvePlane(
      plane(tri, [{ id: 'o1', t: 'center', kind: 'circum', name: 'O', p: ['A', 'B', 'C'] }]),
    );
    const O = s.points.O!.p;
    const [A, B, C] = (['A', 'B', 'C'] as const).map((n) => s.points[n]!.p);
    const inside = [signedArea([A!, B!, O]), signedArea([B!, C!, O]), signedArea([C!, A!, O])];
    expect(inside.every((x) => x > 0) || inside.every((x) => x < 0)).toBe(false);
  });

  it('checks the construction itself', () => {
    const base = [
      { id: 'o1', t: 'foot', kind: 'altitude', name: 'H', from: 'C', p: ['A', 'B'] },
    ] as Object2D[];
    const right = solvePlane(
      plane({ kind: 'triangle', given: { a: 5, b: 6, c: 7 } }, [
        ...base,
        { id: 'c1', t: 'claim', kind: 'altitude', seg: ['C', 'H'], from: 'C', p: ['A', 'B'] },
      ]),
    );
    expect(right.claims.c1).toEqual({ ok: true, key: 'geo.claim.ok' });
    // A free point on AB that is not the foot: «не перпендикулярен AB, угол …».
    const wrong = solvePlane(
      plane(
        { kind: 'triangle', given: { a: 5, b: 6, c: 7 } },
        [{ id: 'c1', t: 'claim', kind: 'altitude', seg: ['C', 'X'], from: 'C', p: ['A', 'B'] }],
        [{ name: 'X', x: 3, y: 0 }],
      ),
    );
    expect(wrong.claims.c1!.key).toBe('geo.claim.notPerp');
    expect(Number(wrong.claims.c1!.vars!.angle)).not.toBeCloseTo(90, 1);
  });

  it('refuses circles that do not exist', () => {
    const pts = [
      { name: 'P', x: 0, y: 0 },
      { name: 'Q', x: 1, y: 1 },
      { name: 'T', x: 3, y: 3 },
    ];
    const s = solvePlane(
      plane(null, [{ id: 'o1', t: 'circle', kind: 'three', p: ['P', 'Q', 'T'] }], pts),
    );
    expect(keys(s.issues)).toEqual(['geo.collinearCircle']);
    // Parallelogram 4 × 6: no inscribed circle (4 + 4 ≠ 6 + 6), no circumscribed (60° + 60°).
    const par = { kind: 'parallelogram' as const, a: 6, b: 4, angle: 60 };
    const inQ = solvePlane(
      plane(par, [{ id: 'o1', t: 'circle', kind: 'in', p: ['A', 'B', 'C', 'D'] }]),
    );
    expect(keys(inQ.issues)).toEqual(['geo.noInQuad']);
    expect(inQ.issues[0]!.vars).toMatchObject({ s1: 8, s2: 12 });
    const outQ = solvePlane(
      plane(par, [{ id: 'o1', t: 'circle', kind: 'circum', p: ['A', 'B', 'C', 'D'] }]),
    );
    expect(keys(outQ.issues)).toEqual(['geo.noCircumQuad']);
    // A rhombus has an inscribed circle; a rectangle a circumscribed one.
    const rh = solvePlane(
      plane({ kind: 'rhombus', a: 5, angle: 60 }, [
        { id: 'o1', t: 'circle', kind: 'in', p: ['A', 'B', 'C', 'D'] },
      ]),
    );
    expect(rh.measures.o1).toBeCloseTo((5 * Math.sin(Math.PI / 3)) / 2, 9);
    const rect = solvePlane(
      plane({ kind: 'rectangle', a: 6, b: 8 }, [
        { id: 'o1', t: 'circle', kind: 'circum', p: ['A', 'B', 'C', 'D'] },
      ]),
    );
    expect(rect.measures.o1).toBeCloseTo(5, 12);
  });

  it('removes everything built on a deleted point', () => {
    const state = plane(tri, [
      { id: 'o1', t: 'mid', name: 'M', p: ['A', 'B'] },
      { id: 'o2', t: 'seg', p: ['C', 'M'] },
      { id: 'o3', t: 'mid', name: 'K', p: ['C', 'M'] },
      { id: 'o4', t: 'seg', p: ['A', 'C'] },
    ]);
    const gone = dependents(state, { point: 'B' });
    expect(gone.objects.sort()).toEqual(['o1', 'o2', 'o3']);
    expect(gone.points.sort()).toEqual(['B', 'K', 'M']);
  });

  it('intersects lines and circles', () => {
    const s = solvePlane(
      plane(
        null,
        [
          { id: 'o1', t: 'line', p: ['P', 'Q'] },
          { id: 'o2', t: 'circle', kind: 'radius', p: ['P'], r: 5 },
          { id: 'o3', t: 'inter', name: 'X', a: 'o1', b: 'o2', k: 1 },
        ],
        [
          { name: 'P', x: 0, y: 0 },
          { name: 'Q', x: 3, y: 4 },
        ],
      ),
    );
    expect(s.points.X!.p[0]).toBeCloseTo(3, 12);
    expect(s.points.X!.p[1]).toBeCloseTo(4, 12);
  });
});

const POLYHEDRA: SolidSpec[] = [
  { kind: 'cube', a: 2 },
  { kind: 'cuboid', a: 2, b: 3, c: 4 },
  { kind: 'prism', base: { type: 'regular', n: 6, a: 2 }, h: 5 },
  {
    kind: 'prism',
    base: { type: 'triangle', given: { a: 3, b: 4 }, right: 'C' },
    h: 2,
    shift: [1, 0.5],
  },
  { kind: 'pyramid', base: { type: 'regular', n: 4, a: 6 }, h: 4, apex: 'center' },
  { kind: 'pyramid', base: { type: 'regular', n: 3, a: 6 }, edge: 5, apex: 'center' },
  { kind: 'pyramid', base: { type: 'rect', a: 4, b: 2 }, h: 3, apex: 'vertex', vertex: 0 },
  { kind: 'frustum', n: 4, a1: 6, a2: 2, h: 3 },
];

describe('space', () => {
  it("satisfies Euler's formula and the net has the surface area", () => {
    for (const s of POLYHEDRA) {
      const sol = solveSpace(space(s));
      const p = sol.poly!;
      expect(p.v.length - p.edges.length + p.faces.length).toBe(2);
      const net = netOf(p);
      expect(net.faces).toHaveLength(p.faces.length);
      const netArea = net.faces.reduce((t, f) => t + Math.abs(signedArea(f)), 0);
      expect(netArea).toBeCloseTo(sol.values.surface!, 9);
    }
  });

  it('matches textbook volumes', () => {
    expect(solveSpace(space({ kind: 'cube', a: 3 })).values.volume).toBeCloseTo(27, 12);
    const pyr = solveSpace(space(POLYHEDRA[4]!)).values;
    expect(pyr.volume).toBeCloseTo(48, 12);
    expect(pyr.apothem).toBeCloseTo(5, 12);
    expect(pyr.lateral).toBeCloseTo(60, 12);
    const fr = solveSpace(space(POLYHEDRA[7]!)).values;
    expect(fr.volume).toBeCloseTo((3 * (36 + 12 + 4)) / 3, 9);
    const cone = solveSpace(space({ kind: 'cone', r: 3, l: 5 })).values;
    expect(cone.height).toBeCloseTo(4, 12);
    expect(cone.volume).toBeCloseTo(12 * Math.PI, 12);
    expect(solveSpace(space({ kind: 'sphere', R: 2 })).values.volume).toBeCloseTo(
      (32 * Math.PI) / 3,
      12,
    );
  });

  it('marks where the height falls', () => {
    expect(solveSpace(space(POLYHEDRA[4]!)).height!.where).toBe('circum');
    expect(solveSpace(space(POLYHEDRA[6]!)).height!.where).toBe('vertex');
    const obtuse = solveSpace(
      space({
        kind: 'pyramid',
        base: { type: 'triangle', given: { a: 7, b: 5, c: 3 } },
        h: 2,
        apex: 'center',
      }),
    );
    expect(obtuse.height!.where).toBe('outside');
    expect(keys(obtuse.issues)).toContain('geo.footOutsideBase');
  });

  it('cuts a cube into a triangle, quadrilateral, pentagon and hexagon', () => {
    const cube = { kind: 'cube' as const, a: 2 };
    const sides = (objects: Object3D[]) => solveSpace(space(cube, objects)).values.sectionSides;
    const on = (id: string, name: string, p: [string, string], k: number): Object3D => ({
      id,
      t: 'on',
      name,
      p,
      k,
    });
    expect(sides([{ id: 's', t: 'section', p: ['A1', 'B', 'D'] }])).toBe(3);
    expect(sides([{ id: 's', t: 'section', p: ['A', 'C', 'C1'] }])).toBe(4);
    expect(
      sides([
        on('m', 'M', ['A', 'B'], 0.5),
        on('n', 'N', ['B', 'C'], 0.5),
        on('k', 'K', ['C1', 'D1'], 0.5),
        { id: 's', t: 'section', p: ['M', 'N', 'K'] },
      ]),
    ).toBe(6);
    expect(
      sides([
        on('m', 'M', ['A', 'B'], 0.5),
        on('n', 'N', ['B', 'C'], 0.5),
        on('k', 'K', ['D1', 'D'], 0.25),
        { id: 's', t: 'section', p: ['M', 'N', 'K'] },
      ]),
    ).toBe(5);
    // Diagonal section A A1 C1 C: a rectangle 2 × 2√2.
    const diag = solveSpace(space(cube, [{ id: 's', t: 'section', p: ['A', 'A1', 'C'] }])).values;
    expect(diag.sectionArea).toBeCloseTo(4 * Math.SQRT2, 12);
  });

  it('refuses the impossible solids of the specification', () => {
    const k = (s: SolidSpec, o: Object3D[] = []) => keys(solveSpace(space(s, o)).issues);
    const reg = { type: 'regular' as const, n: 4, a: 6 };
    expect(k({ kind: 'pyramid', base: reg, h: 5, edge: 4, apex: 'center' })).toEqual([
      'geo.edgeShorterThanHeight',
    ]);
    expect(k({ kind: 'pyramid', base: reg, edge: 4, apex: 'center' })).toEqual([
      'geo.edgeTooShort',
    ]);
    expect(k({ kind: 'pyramid', base: reg, apothem: 3, apex: 'center' })).toEqual([
      'geo.apothemTooShort',
    ]);
    expect(k({ kind: 'trihedral', alpha: 120, beta: 130, gamma: 120 })).toEqual([
      'geo.trihedralSum',
    ]);
    expect(k({ kind: 'trihedral', alpha: 30, beta: 40, gamma: 80 })).toEqual([
      'geo.trihedralTriangle',
    ]);
    expect(
      k({ kind: 'pyramid', base: { type: 'rhombus', a: 4, angle: 60 }, h: 3, apex: 'center' }, [
        { id: 'o', t: 'sphere', kind: 'circum' },
      ]),
    ).toContain('geo.noCircumspherePyramid');
    expect(
      k({ kind: 'cube', a: 2 }, [
        { id: 'm', t: 'on', name: 'M', p: ['A', 'C'], k: 0.5 },
        { id: 's', t: 'section', p: ['A', 'M', 'C'] },
      ]),
    ).toEqual(['geo.sectionCollinear']);
    expect(k({ kind: 'cone', r: 5, l: 4 })).toEqual(['geo.slantTooShort']);
  });

  it('builds the spheres that exist', () => {
    const cube = solveSpace(
      space({ kind: 'cube', a: 2 }, [
        { id: 'o', t: 'sphere', kind: 'circum' },
        { id: 'i', t: 'sphere', kind: 'in' },
      ]),
    );
    expect(cube.measures.o).toBeCloseTo(Math.sqrt(3), 12);
    expect(cube.measures.i).toBeCloseTo(1, 12);
    const pyr = solveSpace(space(POLYHEDRA[4]!, [{ id: 'i', t: 'sphere', kind: 'in' }]));
    // Regular quadrilateral pyramid a = 6, h = 4: r = 3·4 / (3 + 5) = 1.5.
    expect(pyr.measures.i).toBeCloseTo(1.5, 12);
    const cuboid = solveSpace(
      space({ kind: 'cuboid', a: 1, b: 2, c: 3 }, [{ id: 'i', t: 'sphere', kind: 'in' }]),
    );
    expect(keys(cuboid.issues)).toEqual(['geo.noInsphere']);
  });

  it('measures distances and angles in space', () => {
    const s = solveSpace(
      space({ kind: 'cube', a: 1 }, [
        { id: 'd', t: 'measure', kind: 'distPlane', p: ['A', 'A1', 'B', 'D'] },
        { id: 'x', t: 'measure', kind: 'skew', p: ['A', 'B', 'C', 'C1'] },
        { id: 'a', t: 'measure', kind: 'lineToPlane', p: ['A', 'C1', 'A', 'B', 'C'] },
        { id: 'g', t: 'measure', kind: 'dihedral', p: ['B', 'D', 'A', 'C1'] },
      ]),
    );
    expect(s.measures.d).toBeCloseTo(1 / Math.sqrt(3), 12);
    expect(s.measures.x).toBeCloseTo(1, 12);
    expect(s.measures.a).toBeCloseTo((Math.atan(1 / Math.SQRT2) * 180) / Math.PI, 9);
    expect(s.measures.g).toBeGreaterThan(90);
  });
});

describe('the lab', () => {
  it('builds a task figure from its numbers (spec example: square pyramid, volume)', () => {
    const state = geometryLab.fromPreset({
      values: { a: 6, h: 4 },
      options: { space: '3d', figure: 'pyramid', base: 'regular', apex: 'center' },
    });
    const sol = geometryLab.solve(state);
    expect(isBlocked(sol.issues)).toBe(false);
    expect(sol.values.volume).toBeCloseTo(48, 12);
    expect(geometryLab.mistake!(state, 'volume', 144)).toBe('volumeNoThird');
  });

  it('builds plane task figures and recognises typical mistakes', () => {
    const state = geometryLab.fromPreset({
      values: { a: 6, b: 8 },
      options: { figure: 'triangle', right: 'C' },
    });
    expect(state.space).toBe('2d');
    const sol = geometryLab.solve(state);
    expect(sol.values.c).toBeCloseTo(10, 12);
    expect(geometryLab.mistake!(state, 'area', 48)).toBe('areaNoHalf');
    const sec = geometryLab.fromPreset({
      values: { a: 2 },
      options: { figure: 'cube', section: 'A1,B,D' },
    });
    expect(geometryLab.solve(sec).values.sectionArea).toBeCloseTo((Math.sqrt(3) / 4) * 8, 12);
  });

  it('keeps any input valid', () => {
    expect(geometryLab.stateSchema.safeParse(geometryLab.defaultState()).success).toBe(true);
    const odd = geometryLab.fromPreset({ values: { a: -1 }, options: { figure: 'cube' } });
    expect(odd.solid.solid).toBeNull();
  });
});

describe('textbook drawing', () => {
  it('dashes exactly the hidden edges of a cube and a pyramid', () => {
    const cube = projectSpace(solveSpace(space({ kind: 'cube', a: 2 })), VIEWS.iso)!;
    expect(cube.edges).toHaveLength(12);
    expect(cube.edges.filter((e) => e.hidden)).toHaveLength(3);
    const pyr = projectSpace(solveSpace(space(POLYHEDRA[4]!)), VIEWS.iso)!;
    expect(pyr.edges.filter((e) => e.hidden).length).toBeGreaterThanOrEqual(2);
    // The height of a pyramid is inside: drawn dashed.
    const sol = solveSpace(space(POLYHEDRA[4]!));
    expect(pyr.segmentHidden(sol.height!.from, sol.height!.foot)).toBe(true);
    // A cylinder shows two silhouette generators, not all of them.
    const cyl = projectSpace(solveSpace(space({ kind: 'cylinder', r: 1, h: 2 })), VIEWS.iso)!;
    const generators = cyl.edges.filter((e) => Math.abs(e.a[0] - e.b[0]) < 1e-9);
    expect(generators.length).toBeLessThanOrEqual(4);
  });
});
