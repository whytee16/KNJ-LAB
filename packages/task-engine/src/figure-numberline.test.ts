import { describe, expect, it } from 'vitest';
import { buildFigure, FigureError, figureSchema, type Prim } from './index.ts';

const scene = (spec: object, params: Record<string, number> = {}) =>
  buildFigure(figureSchema.parse({ kind: 'numberline', ...spec }), params, 'ru').prims;
const texts = (ps: Prim[]) => ps.filter((p) => p.t === 'text').map((p) => (p as { s: string }).s);

describe('number line', () => {
  it('draws ticks with numbers, closed and open points', () => {
    const ps = scene(
      { from: -5, to: 5, points: [{ x: 'a' }, { x: 3, open: true, label: 'b' }] },
      { a: -2 },
    );
    const t = texts(ps);
    expect(t).toEqual(expect.arrayContaining(['−4', '0', '4', '−2', 'b']));
    // The open point's text replaces its number; the axis is broken around the hollow circle.
    expect(t).not.toContain('3');
    expect(ps.filter((p) => p.t === 'circle')).toHaveLength(1);
    expect(ps.filter((p) => p.t === 'dot')).toHaveLength(1);
    const axis = ps.filter(
      (p) =>
        (p.t === 'line' || p.t === 'arrow') && p.tone === 'ink' && p.a[1] === 0 && p.b[1] === 0,
    );
    expect(axis).toHaveLength(2);
  });

  it('hatches intervals in rows and stays inside them', () => {
    const ps = scene({
      from: -4,
      to: 6,
      points: [{ x: -1 }, { x: 2, open: true }],
      intervals: [
        { from: -1, to: 'inf' },
        { from: '-inf', to: 2, row: 1 },
      ],
      signs: [{ at: 4, s: '+' }],
    });
    const hatch = ps.filter(
      (p): p is Extract<Prim, { t: 'line' }> =>
        p.t === 'line' && (p.tone === 'accent' || p.tone === 'info'),
    );
    const acc = hatch.filter((p) => p.tone === 'accent');
    // −1 is at x = 3 of the 10-unit line: no accent stroke starts to the left of it.
    for (const l of acc) expect(Math.min(l.a[0]!, l.b[0]!)).toBeGreaterThanOrEqual(3 - 1e-9);
    expect(hatch.some((p) => p.tone === 'info')).toBe(true);
    expect(texts(ps)).toContain('+');
  });

  it('arrows above the line; impossible input is refused', () => {
    const ps = scene({
      from: 0,
      to: 100,
      axis: 'x, м',
      arrows: [{ from: 10, to: 40, label: 'v₁' }],
    });
    expect(ps.filter((p) => p.t === 'arrow' && p.tone === 'accent')).toHaveLength(1);
    expect(texts(ps)).toEqual(expect.arrayContaining(['v₁', 'x, м', '0', '100']));
    expect(() => scene({ from: 3, to: 1 })).toThrow(FigureError);
    expect(() => scene({ from: 0, to: 5, points: [{ x: 7 }] })).toThrow(FigureError);
    expect(() => scene({ from: 0, to: 5, intervals: [{ from: 3, to: 1 }] })).toThrow(FigureError);
    expect(() => scene({ from: 0, to: 5, step: 0.01 })).toThrow(FigureError);
  });
});
