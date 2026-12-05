import { describe, expect, it } from 'vitest';
import { buildFigure, FigureError, figureSchema, validateTemplate, type Prim } from './index.ts';

type Line = Extract<Prim, { t: 'line' }>;
const scene = (spec: object, params: Record<string, number> = {}) =>
  buildFigure(figureSchema.parse({ kind: 'solid', ...spec }), params, 'ru').prims;
const lines = (ps: Prim[]) => ps.filter((p): p is Line => p.t === 'line');
const edges = (ps: Prim[]) => lines(ps).filter((l) => l.tone !== 'accent');
const accents = (ps: Prim[]) => lines(ps).filter((l) => l.tone === 'accent');
const texts = (ps: Prim[]) => ps.filter((p) => p.t === 'text').map((p) => (p as { s: string }).s);

describe('solid figures', () => {
  it('a cube has 12 edges, the 3 at the far lower corner are dashed', () => {
    const ps = scene({ shape: 'cube', a: 'a' }, { a: 4 });
    expect(edges(ps)).toHaveLength(12);
    expect(edges(ps).filter((l) => l.dash)).toHaveLength(3);
    expect(texts(ps)).toEqual(expect.arrayContaining(['A', 'B', 'C', 'D', 'A₁', 'B₁', 'C₁', 'D₁']));
  });

  it('the front face keeps its shape in the oblique projection', () => {
    const ps = scene({ shape: 'cuboid', a: 5, b: 3, h: 4 });
    const flat = edges(ps).filter((l) => !l.dash && Math.abs(l.a[1] - l.b[1]) < 1e-9);
    const front = flat.reduce((m, l) => (l.a[1] < m.a[1] ? l : m));
    expect(Math.abs(front.a[0] - front.b[0])).toBeCloseTo(5, 9);
  });

  it('a diagonal inside the body is dashed, one on a visible face is solid', () => {
    const ps = scene({
      shape: 'cube',
      a: 2,
      segments: [
        { from: 'B', to: 'D₁' },
        { from: 'A₁', to: 'C₁' },
        { from: 'A', to: 'C' },
      ],
    });
    expect(accents(ps).map((l) => !!l.dash)).toEqual([true, false, true]);
  });

  it('a regular pyramid hides the edges at the far base vertex', () => {
    const ps = scene({ shape: 'pyramid', n: 4, a: 4, h: 3 });
    expect(edges(ps)).toHaveLength(8);
    expect(edges(ps).filter((l) => l.dash)).toHaveLength(3);
    expect(texts(ps)).toContain('S');
  });

  it('points on edges and centres are marked; the apothem on a front face is solid', () => {
    const ps = scene({
      shape: 'pyramid',
      n: 4,
      a: 4,
      h: 4,
      points: [
        { name: 'O', of: ['A', 'B', 'C', 'D'] },
        { name: 'M', on: ['A', 'B'] },
      ],
      segments: [
        { from: 'S', to: 'M' },
        { from: 'S', to: 'O', label: 'h' },
      ],
      angles: [{ at: 'M', from: 'O', to: 'S', s: 'φ' }],
    });
    expect(ps.filter((p) => p.t === 'dot')).toHaveLength(2);
    expect(accents(ps).map((l) => !!l.dash)).toEqual([false, true]);
    expect(texts(ps)).toEqual(expect.arrayContaining(['O', 'M', 'h', 'φ']));
  });

  it('the base can be turned; the turned tetrahedron hides one base edge', () => {
    const plain = scene({ shape: 'pyramid', n: 3, a: 4, h: 3 });
    const turned = scene({ shape: 'pyramid', n: 3, a: 4, h: 3, turn: -25 });
    expect(edges(turned)).toHaveLength(6);
    expect(edges(turned).filter((l) => l.dash)).toHaveLength(1);
    expect(edges(turned)[0]!.a).not.toEqual(edges(plain)[0]!.a);
  });

  it('own vertex names are used', () => {
    const ps = scene({
      shape: 'prism',
      n: 3,
      a: 2,
      h: 3,
      vertices: ['K', 'L', 'M', 'K₁', 'L₁', 'M₁'],
    });
    expect(texts(ps)).toEqual(['K', 'L', 'M', 'K₁', 'L₁', 'M₁']);
  });

  it('round bodies: the far half of the base is dashed, dimensions are labelled', () => {
    for (const shape of ['cylinder', 'cone', 'truncated_cone'] as const) {
      const ps = scene({ shape, r: 2, r2: 1, h: 4, dims: { r: '{{r}} см', h: 'h' } }, { r: 2 });
      const arcs = ps.filter((p) => p.t === 'poly') as Extract<Prim, { t: 'poly' }>[];
      expect(arcs.some((a) => a.dash)).toBe(true);
      expect(arcs.some((a) => !a.dash)).toBe(true);
      expect(texts(ps)).toEqual(expect.arrayContaining(['2 см', 'h']));
    }
    const ball = scene({ shape: 'sphere', r: 3, dims: { r: 'R' } });
    expect(ball.some((p) => p.t === 'circle')).toBe(true);
  });

  it('an axial section of a cylinder: the far base diameter is dashed, the top one solid', () => {
    const ps = scene({ shape: 'cylinder', r: 2, h: 3, section: ['A', 'B', 'B₁', 'A₁'] });
    const [AB, , A1B1] = accents(ps);
    expect(AB!.dash).toBe(true);
    expect(A1B1!.dash).toBe(false);
    expect(ps.some((p) => p.t === 'poly' && p.fill === 'liquid')).toBe(true);
  });

  it('coordinate axes take points by coordinates and drop dashed projections', () => {
    const ps = scene(
      { shape: 'axes', points: [{ name: 'A', at: ['x', 3, 4], drop: true }] },
      { x: 2 },
    );
    expect(ps.filter((p) => p.t === 'arrow')).toHaveLength(3);
    expect(lines(ps).filter((l) => l.dash)).toHaveLength(3);
    expect(texts(ps)).toEqual(expect.arrayContaining(['x', 'y', 'z', 'O', 'A']));
  });

  it('impossible bodies and unknown names fail', () => {
    expect(() => scene({ shape: 'frustum', a: 2, top: 3, h: 1 })).toThrow(FigureError);
    expect(() => scene({ shape: 'cube', a: 0 })).toThrow(FigureError);
    expect(() => scene({ shape: 'cube', a: 2, segments: [{ from: 'A', to: 'X' }] })).toThrow(
      FigureError,
    );
    expect(() => scene({ shape: 'cube', a: 2, points: [{ name: 'P', at: [1, 1, 1] }] })).toThrow(
      FigureError,
    );
  });

  it('an inner body is drawn in the accent colour, centred, its named points usable', () => {
    const ps = scene({
      shape: 'cube',
      a: 4,
      inner: { shape: 'sphere', r: 2, vertices: ['O', 'K'] },
      segments: [{ from: 'O', to: 'K', label: 'r' }],
    });
    // The cube in the view from slightly above: 12 edges, the ball as a circle at the centre.
    expect(edges(ps)).toHaveLength(12);
    const ball = ps.find((p) => p.t === 'circle') as Extract<Prim, { t: 'circle' }>;
    expect(ball.tone).toBe('accent');
    expect(ball.c[1]).toBeCloseTo(2, 9);
    expect(texts(ps)).toEqual(expect.arrayContaining(['O', 'K', 'r', 'A']));
    // A cone in a cylinder of the same height: no shift, unnamed inner vertices are not printed.
    const cone = scene({ shape: 'cylinder', r: 2, h: 5, inner: { shape: 'cone', r: 2, h: 5 } });
    expect(texts(cone)).toEqual([]);
    expect(accents(cone).length).toBeGreaterThan(1);
    expect(() =>
      scene({ shape: 'cube', a: 2, inner: { shape: 'cube', a: 1, vertices: ['A'] } }),
    ).toThrow(FigureError);
  });

  it('a template with a solid figure validates over its params', () => {
    const r = validateTemplate(
      {
        type: 'number',
        params: [{ name: 'a', kind: 'int', min: 2, max: 9 }],
        answer: 'a^3',
        figure: {
          kind: 'solid',
          shape: 'cube',
          a: 'a',
          edges: [{ from: 'A', to: 'B', s: '{{a}} см' }],
        },
      },
      { ru: { statement: 'Ребро куба {{a}} см. Найдите объём.', hints: [], solution: 'V = a³' } },
    );
    expect(r.ok).toBe(true);
  });
});
