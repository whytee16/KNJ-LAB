import { describe, expect, it } from 'vitest';
import { buildFigure, FigureError, figureSchema, type Prim } from './index.ts';

const scene = (spec: object, params: Record<string, number> = {}) =>
  buildFigure(figureSchema.parse({ kind: 'field', ...spec }), params, 'ru').prims;
const texts = (ps: Prim[]) => ps.filter((p) => p.t === 'text').map((p) => (p as { s: string }).s);
const arrows = (ps: Prim[]) =>
  ps.filter((p): p is Extract<Prim, { t: 'arrow' }> => p.t === 'arrow');

describe('charges and fields', () => {
  it('a uniform E field: parallel arrows inside the frame along the given direction', () => {
    const ps = scene({ uniform: { type: 'E', angle: 90, label: 'E' } });
    const a = arrows(ps);
    expect(a.length).toBeGreaterThan(3);
    for (const ar of a) {
      expect(ar.a[0]).toBeCloseTo(ar.b[0], 9);
      expect(ar.b[1]).toBeGreaterThan(ar.a[1]);
      expect(ar.a[1]).toBeGreaterThanOrEqual(-1e-9);
      expect(ar.b[1]).toBeLessThanOrEqual(6 + 1e-9);
    }
    expect(texts(ps)).toContain('E');
  });

  it('B into the page is a grid of crosses, out of the page — of circled dots', () => {
    const into = scene({ uniform: { type: 'B_in' } });
    const out = scene({ uniform: { type: 'B_out' } });
    expect(into.filter((p) => p.t === 'line').length).toBeGreaterThan(10);
    expect(out.filter((p) => p.t === 'circle').length).toBeGreaterThan(5);
    expect(out.filter((p) => p.t === 'line')).toHaveLength(0);
  });

  it('charges, a wire, a conductor with current and vectors of v and F', () => {
    const ps = scene(
      {
        charges: [
          { at: [1, 1], sign: '+', label: 'q₁' },
          { at: ['d', 1], sign: '-', label: 'q₂' },
        ],
        wires: [{ at: [2, 4], current: 'in', label: 'I' }],
        conductors: [{ from: [0, 5], to: [6, 5], label: 'I' }],
        vectors: [
          { at: [4, 3], angle: 0, kind: 'v', label: 'v' },
          { at: [4, 3], angle: 90, size: 1.5, kind: 'F', label: 'F' },
        ],
      },
      { d: 5 },
    );
    expect(texts(ps)).toEqual(expect.arrayContaining(['q₁', 'q₂', 'I', 'v', 'F']));
    const vs = arrows(ps).filter((a) => a.tone === 'success');
    expect(vs).toHaveLength(1);
    expect(vs[0]!.b).toEqual([6, 3]);
    // No frame without a uniform field.
    expect(ps.some((p) => p.t === 'poly')).toBe(false);
  });

  it('degenerate pieces fail', () => {
    expect(() => scene({ conductors: [{ from: [1, 1], to: [1, 1] }] })).toThrow(FigureError);
    expect(() => scene({ vectors: [{ at: [0, 0], angle: 0, size: 0 }] })).toThrow(FigureError);
    expect(() => scene({ w: 0, uniform: { type: 'B_in' } })).toThrow(FigureError);
  });
});
