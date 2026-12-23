import { describe, expect, it } from 'vitest';
import {
  collisions,
  collisionsStateSchema,
  solveCollisions,
  type CollisionsState,
} from './collisions.ts';

const st = (raw: Record<string, unknown>): CollisionsState => collisionsStateSchema.parse(raw);
const col = (c: Record<string, unknown>) => st({ scene: 'collide', collide: c });
const keys = (s: CollisionsState) => solveCollisions(s).issues.map((i) => i.key);
const m = (s: CollisionsState, ask: string, x: number) => collisions.mistake!(s, ask, x);

describe('collide', () => {
  it('carts couple: the common velocity, the heat and its share', () => {
    const s = col({ kind: 'inelastic', m1: 2, v1: 3, m2: 1, v2: 0 });
    const v = solveCollisions(s).values;
    expect(v.u).toBeCloseTo(2, 9);
    expect(v.p).toBeCloseTo(6, 9);
    expect(v.Q).toBeCloseTo(9 - 6, 9);
    expect(v.lossShare).toBeCloseTo(100 / 3, 9);
    expect(m(s, 'u', 3)).toBe('collForgotMass');
    expect(m(s, 'lossShare', 200 / 3)).toBe('collLossShare');
  });
  it('head-on: velocities have signs', () => {
    const s = col({ kind: 'inelastic', m1: 2, v1: 3, m2: 1, v2: -4 });
    const v = solveCollisions(s).values;
    expect(v.u).toBeCloseTo(2 / 3, 9);
    expect(v.pAbs).toBeCloseTo(2, 9);
    expect(m(s, 'speedU', 10 / 3)).toBe('collVectorSum');
    expect(m(s, 'pAbs', 10)).toBe('collVectorSum');
  });
  it('elastic: momentum and energy kept, the textbook formulas', () => {
    const s = col({ kind: 'elastic', m1: 1, v1: 6, m2: 2, v2: 0 });
    const v = solveCollisions(s).values;
    expect(v.u1).toBeCloseTo(-2, 9);
    expect(v.u2).toBeCloseTo(4, 9);
    expect(v.EkAfter).toBeCloseTo(v.Ek!, 9);
    expect(v.Q).toBeCloseTo(0, 9);
    expect(m(s, 'u2', 2)).toBe('collSwapped');
    expect(m(s, 'u1', 2)).toBe('collSign');
    expect(m(s, 'u2', 2 * 1)).toBe('collSwapped');
    expect(m(s, 'speed2', 2)).toBe('collSwapped');
  });
  it('equal masses exchange velocities', () => {
    const v = solveCollisions(col({ kind: 'elastic', m1: 1, v1: 5, m2: 1, v2: 0 })).values;
    expect(v.u1).toBeCloseTo(0, 9);
    expect(v.u2).toBeCloseTo(5, 9);
  });
  it('partly elastic: the coefficient of restitution', () => {
    const v = solveCollisions(col({ kind: 'partial', e: 0.5, m1: 1, v1: 4, m2: 1, v2: 0 })).values;
    expect(v.u1).toBeCloseTo(1, 9);
    expect(v.u2).toBeCloseTo(3, 9);
  });
  it('a ball bounces off a wall: Δp = 2mv, the mean force', () => {
    const s = col({ kind: 'elastic', wall: true, m1: 0.2, v1: 10, dt: 0.01 });
    const v = solveCollisions(s).values;
    expect(v.dp1).toBeCloseTo(-4, 9);
    expect(v.dp1Abs).toBeCloseTo(4, 9);
    expect(v.F1Abs).toBeCloseTo(400, 9);
    expect(m(s, 'dp1Abs', 2)).toBe('collBounce');
    expect(m(s, 'F1Abs', 200)).toBe('collBounce');
    expect(m(s, 'dp1Abs', 4000)).toBe('collGrams');
  });
  it('they never meet', () => {
    expect(keys(col({ m1: 1, v1: 1, m2: 1, v2: 2 }))).toContain('collisions.noMeet');
    expect(keys(col({ wall: true, v1: -1 }))).toContain('collisions.noWall');
  });
});

describe('split', () => {
  const sp = (x: Record<string, unknown>) => st({ scene: 'split', split: x });
  it('a rifle recoils', () => {
    const s = sp({ m1: 0.01, m2: 4, v: 0, u1: 600 });
    const v = solveCollisions(s).values;
    expect(v.u2).toBeCloseTo(-1.5, 9);
    expect(v.speed2).toBeCloseTo(1.5, 9);
    expect(keys(s)).toContain('collisions.recoil');
    expect(m(s, 'speed2', 1500)).toBe('collGrams');
  });
  it('a shell bursts into equal halves', () => {
    const v = solveCollisions(sp({ m1: 5, m2: 5, v: 200, u1: 500 })).values;
    expect(v.u2).toBeCloseTo(-100, 9);
    expect(v.energy).toBeGreaterThan(0);
  });
  it('a rocket throws out gas: the rest of the mass, not the whole', () => {
    const s = sp({ m1: 100, m2: 900, v: 0, u1: 1000 });
    expect(solveCollisions(s).values.speed2).toBeCloseTo(1000 / 9, 6);
    expect(m(s, 'speed2', 100)).toBe('collWholeMass');
  });
  it('a man jumps off a moving boat backwards', () => {
    const s = sp({ m1: 60, m2: 240, v: 2, u1: -3 });
    expect(solveCollisions(s).values.u2).toBeCloseTo((300 * 2 + 60 * 3) / 240, 9);
    expect(m(s, 'u2', 0.75)).toBe('collForgotMotion');
  });
});

describe('push', () => {
  const pu = (x: Record<string, unknown>) => st({ scene: 'push', push: x });
  it('F·t = Δp', () => {
    const s = pu({ m: 2, v0: 3, F: 4, t: 5 });
    const v = solveCollisions(s).values;
    expect(v.dp).toBeCloseTo(20, 9);
    expect(v.v).toBeCloseTo(13, 9);
    expect(m(s, 'v', 10)).toBe('collForgotV0');
  });
  it('a force growing from zero gives half the impulse', () => {
    const s = pu({ ramp: true, m: 2, v0: 0, F: 10, t: 4 });
    expect(solveCollisions(s).values.v).toBeCloseTo(10, 9);
    expect(m(s, 'v', 20)).toBe('collRampHalf');
  });
  it('the mean force that stops a ball', () => {
    const v = solveCollisions(pu({ m: 0.5, v0: 20, v: 0, t: 0.1, F: undefined })).values;
    expect(v.F).toBeCloseTo(-100, 9);
    expect(v.FAbs).toBeCloseTo(100, 9);
  });
  it('a force against the motion turns the body back', () => {
    const s = pu({ m: 1, v0: 2, F: -3, t: 2 });
    expect(solveCollisions(s).values.v).toBeCloseTo(-4, 9);
    expect(keys(s)).toContain('collisions.turnedBack');
  });
  it('needs two of F, t, v; a force cannot speed a body the other way', () => {
    expect(keys(pu({ m: 1, F: undefined, t: 2 }))).toContain('collisions.needTwo');
    expect(keys(pu({ m: 1, v0: 0, F: 5, t: undefined, v: -2 }))).toContain('collisions.wrongWay');
  });
});
