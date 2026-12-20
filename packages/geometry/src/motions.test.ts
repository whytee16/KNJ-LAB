import { describe, expect, it } from 'vitest';
import {
  applyAffine,
  det3,
  motionAffine,
  motionFixed,
  motionImage,
  motionShape,
  motionStateSchema,
  spaceMotions,
  type MotionState,
} from './motions.ts';
import { dist3 } from './vec.ts';

const S = (p: Partial<MotionState> = {}) => motionStateSchema.parse(p);

describe('space motions', () => {
  it('a cube: vertices in place, volume a³', () => {
    const sh = motionShape(S({ a: 2, ax: 1, ay: 1, az: 0 }));
    expect(sh.vertices[6]).toEqual([3, 3, 2]);
    expect(sh.volume).toBe(8);
    expect(sh.edges).toHaveLength(12);
  });

  it('school formulas: symmetry about O, a plane, an axis; a translation', () => {
    const P = [1, 2, 3] as const;
    const map = (p: Partial<MotionState>) => applyAffine(motionAffine(S(p)), P);
    expect(map({ kind: 'reflect', mirror: 'O' })).toEqual([-1, -2, -3]);
    expect(map({ kind: 'reflect', mirror: 'xy' })).toEqual([1, 2, -3]);
    expect(map({ kind: 'reflect', mirror: 'yz' })).toEqual([-1, 2, 3]);
    expect(map({ kind: 'reflect', mirror: 'xz' })).toEqual([1, -2, 3]);
    expect(map({ kind: 'reflect', mirror: 'z' })).toEqual([-1, -2, 3]);
    expect(map({ kind: 'reflect', mirror: 'x' })).toEqual([1, -2, -3]);
    expect(map({ kind: 'translate', px: 3, py: -2, pz: 1 })).toEqual([4, 0, 4]);
  });

  it('rotations by 90° follow the right-hand rule', () => {
    const map = (axis: 'x' | 'y' | 'z') =>
      applyAffine(motionAffine(S({ kind: 'rotate', axis, angle: 90 })), [1, 2, 3]);
    expect(map('z')).toEqual([-2, 1, 3]);
    expect(map('x')).toEqual([1, -3, 2]);
    expect(map('y')).toEqual([3, 2, -1]);
  });

  it('motions keep every distance; a homothety multiplies them by |k|', () => {
    const states: Partial<MotionState>[] = [
      { kind: 'rotate', axis: 'x', angle: 37 },
      { kind: 'reflect', mirror: 'xz' },
      { kind: 'reflect', mirror: 'O' },
      { kind: 'translate' },
      { kind: 'scale', k: -1.5 },
    ];
    for (const p of states) {
      const s = S({ figure: 'pyramid', ...p });
      const before = motionShape(s).vertices;
      const after = motionImage(s);
      const k = s.kind === 'scale' ? Math.abs(s.k) : 1;
      for (const [i, j] of motionShape(s).edges)
        expect(dist3(after[i]!, after[j]!)).toBeCloseTo(k * dist3(before[i]!, before[j]!), 9);
    }
  });

  it('orientation: a plane or the point O turns it over, an axis does not', () => {
    expect(det3(motionAffine(S({ kind: 'reflect', mirror: 'xy' })).m)).toBe(-1);
    expect(det3(motionAffine(S({ kind: 'reflect', mirror: 'O' })).m)).toBe(-1);
    expect(det3(motionAffine(S({ kind: 'reflect', mirror: 'z' })).m)).toBeCloseTo(1, 12);
    expect(motionFixed(S({ kind: 'reflect', mirror: 'xy' }))).toBe('plane');
    expect(motionFixed(S({ kind: 'rotate', angle: 360 }))).toBe('all');
  });

  it('the animation starts at the figure and ends at the image', () => {
    const s = S({ kind: 'reflect', mirror: 'yz' });
    expect(motionImage(s, 0)).toEqual(motionShape(s).vertices);
    expect(motionImage(s, 1)[0]).toEqual([-1, 1, 0]);
  });

  it('solve: image of the followed vertex, |PP′|, volumes; k = 0 is impossible', () => {
    // C1(3; 3; 2) turned by 90° about Oz → (−3; 3; 2).
    const r = spaceMotions.solve(S());
    expect([r.values.x, r.values.y, r.values.z]).toEqual([-3, 3, 2]);
    expect(r.values.dist).toBeCloseTo(6, 9);
    expect(r.values.isMotion).toBe(1);
    const h = spaceMotions.solve(S({ kind: 'scale', k: 2 }));
    expect(h.values.edge).toBeCloseTo(4, 9);
    expect(h.values.vRatio).toBeCloseTo(8, 9);
    expect(h.values.isMotion).toBe(0);
    expect(spaceMotions.mistake!(S({ kind: 'scale', k: 2 }), 'vRatio', 4)).toBe('squareNotCube');
    expect(spaceMotions.mistake!(S({ kind: 'reflect', mirror: 'xy', point: 1 }), 'x', -3)).toBe(
      'wrongMirrorCoordinate',
    );
    expect(spaceMotions.solve(S({ kind: 'scale', k: 0 })).issues[0]?.key).toBe('motionKZero');
  });
});
