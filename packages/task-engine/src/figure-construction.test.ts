import { describe, expect, it } from 'vitest';
import { buildFigure, FigureError, figureSchema, type Prim } from './index.ts';

const scene = (spec: object, params: Record<string, number> = {}) =>
  buildFigure(figureSchema.parse({ kind: 'construction', ...spec }), params, 'ru').prims;
const texts = (ps: Prim[]) => ps.filter((p) => p.t === 'text').map((p) => (p as { s: string }).s);
const count = (ps: Prim[], t: Prim['t']) => ps.filter((p) => p.t === t).length;

describe('plane constructions', () => {
  it('an angle between two rays: arcs, its label, named points', () => {
    const ps = scene(
      {
        points: [
          { name: 'O', at: [0, 0] },
          { name: 'A', at: [4, 0] },
          { name: 'B', at: ['4 * cos(x * pi / 180)', '4 * sin(x * pi / 180)'] },
        ],
        rays: [
          { from: 'O', through: 'A' },
          { from: 'O', through: 'B' },
        ],
        angles: [{ at: 'O', from: 'A', to: 'B', s: '{{x}}°', arcs: 2 }],
      },
      { x: 50 },
    );
    expect(count(ps, 'arc')).toBe(2);
    const arc = ps.find((p) => p.t === 'arc') as Extract<Prim, { t: 'arc' }>;
    expect(arc.a1 - arc.a0).toBeCloseTo((50 * Math.PI) / 180, 9);
    expect(texts(ps)).toEqual(expect.arrayContaining(['50°', 'O', 'A', 'B']));
    // A ray runs past the point it goes through.
    const ray = ps.find((p) => p.t === 'line') as Extract<Prim, { t: 'line' }>;
    expect(ray.b[0]).toBeGreaterThan(4);
  });

  it('a line, equal ticks, parallel marks, a right angle; hidden points are not named', () => {
    const ps = scene({
      points: [
        { name: 'A', at: [0, 0] },
        { name: 'B', at: [4, 0] },
        { name: 'C', at: [4, 3] },
        { name: 'D', at: [0, 3] },
        { name: 'P', at: [-1, 5], hidden: true },
      ],
      segments: [
        { from: 'A', to: 'B', label: '4 см' },
        { from: 'B', to: 'C' },
        { from: 'C', to: 'D' },
      ],
      lines: [{ through: ['A', 'P'], label: 'a' }],
      ticks: [{ from: 'A', to: 'B', n: 2 }],
      parallel: [
        { from: 'A', to: 'B' },
        { from: 'D', to: 'C' },
      ],
      angles: [{ at: 'B', from: 'A', to: 'C', right: true }],
    });
    expect(count(ps, 'mark')).toBe(1);
    expect(count(ps, 'dot')).toBe(4);
    expect(texts(ps)).not.toContain('P');
    expect(texts(ps)).toEqual(expect.arrayContaining(['4 см', 'a']));
    // 1 line + 3 segments + 2 ticks.
    expect(count(ps, 'line')).toBe(6);
    expect(count(ps, 'poly')).toBe(2);
  });

  it('a label can sit off the middle, so crossing diagonals keep their labels apart', () => {
    const ps = scene({
      points: [
        { name: 'A', at: [-4, 0] },
        { name: 'C', at: [4, 0] },
        { name: 'B', at: [0, 3] },
        { name: 'D', at: [0, -3] },
      ],
      segments: [
        { from: 'A', to: 'C', label: '8', at: 0.75 },
        { from: 'B', to: 'D', label: '6', at: 0.25 },
      ],
    });
    const at = (s: string) =>
      (ps.find((p) => p.t === 'text' && p.s === s) as { at: [number, number] }).at;
    expect(at('8')[0]).toBeGreaterThan(1.5);
    expect(at('6')[1]).toBeGreaterThan(1);
  });

  it('unknown or coinciding points fail', () => {
    const pts = [
      { name: 'A', at: [0, 0] },
      { name: 'B', at: [1, 0] },
    ];
    expect(() => scene({ points: pts, segments: [{ from: 'A', to: 'X' }] })).toThrow(FigureError);
    expect(() =>
      scene({ points: [...pts, { name: 'C', at: [0, 0] }], segments: [{ from: 'A', to: 'C' }] }),
    ).toThrow(FigureError);
    expect(() => scene({ points: [...pts, { name: 'A', at: [2, 2] }] })).toThrow(FigureError);
  });

  it('circles by a centre and a radius', () => {
    const pts = [
      { name: 'O', at: [0, 0] },
      { name: 'A', at: ['r', 0] },
    ];
    const ps = scene({ points: pts, circles: [{ at: 'O', r: 'r' }] }, { r: 3 });
    const c = ps.find((p) => p.t === 'circle') as { c: number[]; r: number };
    expect(c.r).toBe(3);
    expect(c.c).toEqual([0, 0]);
    expect(() => scene({ points: pts, circles: [{ at: 'O', r: 0 }] }, { r: 3 })).toThrow(
      FigureError,
    );
    expect(() => scene({ points: pts, circles: [{ at: 'X', r: 1 }] }, { r: 3 })).toThrow(
      FigureError,
    );
  });
});
