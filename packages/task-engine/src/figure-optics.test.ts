import { describe, expect, it } from 'vitest';
import { buildFigure, FigureError, figureSchema, type Prim } from './index.ts';

const scene = (spec: object, params: Record<string, number> = {}) =>
  buildFigure(figureSchema.parse({ kind: 'optics', ...spec }), params, 'ru').prims;
const texts = (ps: Prim[]) => ps.filter((p) => p.t === 'text').map((p) => (p as { s: string }).s);
const arrows = (ps: Prim[]) =>
  ps.filter((p): p is Extract<Prim, { t: 'arrow' }> => p.t === 'arrow');
const angleOf = (a: Extract<Prim, { t: 'arrow' }>) =>
  Math.atan2(a.b[0] - a.a[0], -(a.b[1] - a.a[1]));

describe('ray optics', () => {
  it('refraction: only the incident ray unless asked; Snell law for the refracted one', () => {
    const plain = scene({ setup: 'refraction', angle: 'x', labels: { alpha: 'α' } }, { x: 30 });
    expect(arrows(plain)).toHaveLength(1);
    expect(texts(plain)).toEqual(['α']);
    const ps = scene({
      setup: 'refraction',
      angle: 60,
      n1: 1,
      n2: 1.5,
      show: { refracted: true },
      labels: { beta: 'β' },
    });
    const [, refr] = arrows(ps);
    expect(Math.sin(angleOf(refr!))).toBeCloseTo(Math.sin(Math.PI / 3) / 1.5, 9);
    expect(texts(ps)).toContain('β');
  });

  it('total internal reflection leaves out the refracted ray; a mirror reflects by flag', () => {
    const tir = scene({
      setup: 'refraction',
      angle: 60,
      n1: 1.5,
      n2: 1,
      show: { refracted: true },
    });
    expect(arrows(tir)).toHaveLength(1);
    const m = scene({ setup: 'mirror', angle: 40, show: { reflected: true } });
    const [, refl] = arrows(m);
    expect(refl!.b[0]).toBeCloseTo(3 * Math.sin((40 * Math.PI) / 180), 9);
    expect(arrows(scene({ setup: 'mirror', angle: 40 }))).toHaveLength(1);
  });

  it('a lens: foci and the object; the image only by flag, where the lens formula puts it', () => {
    const base = { setup: 'lens', f: 2, d: 'd', h: 1 };
    const hidden = scene(base, { d: 3 });
    expect(hidden.filter((p) => p.t === 'arrow' && p.tone === 'success')).toHaveLength(0);
    expect(texts(hidden)).toEqual(expect.arrayContaining(['F', '2F']));
    const shown = scene({ ...base, show: { image: true, rays: true } }, { d: 3 });
    const img = arrows(shown).find((a) => a.tone === 'success')!;
    // 1/d + 1/d′ = 1/f: d′ = 6, the image is inverted and twice as tall.
    expect(img.a[0]).toBeCloseTo(6, 9);
    expect(img.b[1]).toBeCloseTo(-2, 9);
    // A diverging lens gives a virtual upright image (dashed) between F and the lens.
    const div = scene({ ...base, lens: 'diverging', show: { image: true } }, { d: 3 });
    const v = div.find((p) => p.t === 'line' && p.tone === 'success') as Extract<
      Prim,
      { t: 'line' }
    >;
    expect(v.dash).toBe(true);
    expect(v.a[0]).toBeCloseTo(-1.2, 9);
  });

  it('impossible setups fail', () => {
    expect(() => scene({ setup: 'refraction', angle: 95 })).toThrow(FigureError);
    expect(() => scene({ setup: 'lens', f: 2, d: 2, show: { image: true } })).toThrow(FigureError);
    expect(() => scene({ setup: 'lens', d: 2 })).toThrow(FigureError);
  });
});
