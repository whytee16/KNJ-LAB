import { issue, type Issue, type KitLab, type Preset } from '@knj/lab-kit';
import { z } from 'zod';

/**
 * Ф-36 «Линзы и оптические приборы» (lab specification, ADR-0017): an optical bench with an object
 * (an arrow), one to three thin lenses and a screen.
 *
 * Exact thin lens formula 1/F = 1/d + 1/f for each lens in turn: the image of a lens is the object
 * of the next one (a virtual object when that image lies behind the next lens). Distances are
 * measured along the bench in metres; F > 0 for a converging lens, F < 0 for a diverging one;
 * f > 0 — a real image behind the lens, f < 0 — a virtual one on the side of the object.
 * An object in the focal plane sends a parallel beam: the next lens collects it in its focal plane.
 *
 * Rays are traced paraxially (height y and slope u, at a lens u' = u − y/F), which is the same
 * thin-lens model, so the drawn rays meet exactly at the computed image.
 */

export const LENS_F_MAX = 1;
export const LENS_F_MIN = 0.01;
export const LENS_D_MAX = 5;
export const LENS_MAX = 3;
/** Radius of the lenses (m): the size of the blur spot on the screen. */
export const LENS_APERTURE = 0.025;
/** A spot smaller than this (m) looks sharp. */
const SHARP = 0.0005;

const lensSchema = z.object({
  /** Focal length, m (negative — diverging). */
  F: z.number().min(-LENS_F_MAX).max(LENS_F_MAX),
  /** Distance from the previous lens, m (ignored for the first lens). */
  l: z.number().min(0).max(LENS_D_MAX).default(0),
});
export type Lens = z.infer<typeof lensSchema>;

const stateSchema = z.object({
  /** Height of the object, m. */
  h: z.number().min(0.001).max(1).default(0.03),
  /** Distance from the object to the first lens, m. */
  d: z.number().min(0.01).max(LENS_D_MAX).default(0.3),
  lenses: z
    .array(lensSchema)
    .min(1)
    .max(LENS_MAX)
    .default([{ F: 0.1, l: 0 }]),
  /** The screen behind the last lens and its distance from that lens, m. */
  screen: z.boolean().default(true),
  s: z.number().min(0.01).max(LENS_D_MAX).default(0.2),
  /** The student enters optical power D instead of F. */
  useD: z.boolean().default(false),
});
export type LensState = z.infer<typeof stateSchema>;

/** The image after one lens. */
export interface LensStep {
  /** Lens position on the bench (object at 0), m. */
  x: number;
  F: number;
  /** Object distance for this lens (negative — a virtual object behind it), m. */
  d: number;
  /** Image distance: > 0 real, < 0 virtual; null — at infinity (parallel beam). */
  f: number | null;
  /** Image position on the bench, m (null at infinity). */
  X: number | null;
  /** Image height, m (negative — inverted); at infinity — the angle of the beam, rad. */
  H: number;
}

export interface LensRun {
  steps: LensStep[];
  /** Positions of the lenses and the screen on the bench. */
  xs: number[];
  xScreen: number;
  issues: Issue[];
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const cm = (x: number) => r3(x * 100);
const tooWeak = (F: number) => Math.abs(F) < LENS_F_MIN;

/** Lens positions on the bench (the object stands at 0). */
export function lensPositions(s: LensState): number[] {
  const xs: number[] = [];
  let x = s.d;
  s.lenses.forEach((L, i) => {
    if (i > 0) x += L.l;
    xs.push(x);
  });
  return xs;
}

/** The chain of images, lens by lens. */
export function runLenses(s: LensState): LensRun {
  const issues: Issue[] = [];
  const xs = lensPositions(s);
  const xScreen = xs[xs.length - 1]! + s.s;
  s.lenses.forEach((L, i) => {
    if (tooWeak(L.F)) issues.push(issue('impossible', 'lensZeroF', { i: i + 1 }));
  });
  if (issues.length) return { steps: [], xs, xScreen, issues };

  const steps: LensStep[] = [];
  // The object: a point at 0 of height h; a beam at infinity carries its angle instead.
  let X: number | null = 0;
  let H = s.h;
  s.lenses.forEach((L, i) => {
    const x = xs[i]!;
    let f: number | null;
    let d: number;
    let Hn: number;
    if (X === null) {
      // A parallel beam (angle H): the image is in the back focal plane.
      d = Infinity;
      f = L.F;
      Hn = H * L.F;
    } else {
      d = x - X;
      if (Math.abs(d - L.F) < 1e-12) {
        f = null;
        // The beam leaves at the angle of the ray through the centre.
        Hn = -H / d;
      } else if (Math.abs(d) < 1e-12) {
        // The image lies on the lens itself: it stays where it is.
        f = 0;
        Hn = H;
      } else {
        f = (d * L.F) / (d - L.F);
        Hn = (-H * f) / d;
      }
      if (i > 0 && d < 0) issues.push(issue('note', 'lensVirtualObject', { i: i + 1 }));
    }
    const Xn = f === null ? null : x + f;
    steps.push({ x, F: L.F, d, f, X: Xn, H: Hn });
    X = Xn;
    H = Hn;
  });
  const last = steps[steps.length - 1]!;
  if (last.f === null) issues.push(issue('note', 'lensParallel'));
  else if (last.f < 0) issues.push(issue('note', 'lensVirtual'));
  return { steps, xs, xScreen, issues };
}

/** A ray: points along the bench (x, y), through every lens, to xEnd. */
export function traceRay(s: LensState, run: LensRun, y0: number, u0: number, xEnd: number) {
  const pts = [{ x: 0, y: y0 }];
  let x = 0;
  let y = y0;
  let u = u0;
  run.xs.forEach((xl, i) => {
    y += u * (xl - x);
    x = xl;
    pts.push({ x, y });
    u -= y / s.lenses[i]!.F;
  });
  pts.push({ x: xEnd, y: y + u * (xEnd - x) });
  return pts;
}

/**
 * The three characteristic rays from the top of the object: parallel to the axis, through the
 * centre of the first lens, through its front focus (towards the back focus for a diverging
 * lens). The third is left out when the object is in the focal plane.
 */
export function characteristicRays(s: LensState, run: LensRun, xEnd: number) {
  const d = s.d;
  const F = s.lenses[0]!.F;
  const rays = [traceRay(s, run, s.h, 0, xEnd), traceRay(s, run, s.h, -s.h / d, xEnd)];
  if (Math.abs(d - F) > 1e-9) rays.push(traceRay(s, run, s.h, -s.h / (d - F), xEnd));
  return rays;
}

/** Size of the light spot on the screen (m): 0 — the image is sharp. */
export function blurSpot(run: LensRun): number {
  const last = run.steps[run.steps.length - 1];
  if (!last) return 0;
  if (last.f === null) return 2 * LENS_APERTURE;
  if (last.f <= 0 || last.X === null) return Infinity;
  // A cone from the lens to the image point: diameter grows with the distance from the image.
  return (2 * LENS_APERTURE * Math.abs(run.xScreen - last.X)) / last.f;
}

const fmt = (x: number) => String(Number(x.toPrecision(4))).replace('.', '{,}');
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const signedF = (F: number) => Math.sign(F || 1) * clamp(Math.abs(F), LENS_F_MIN, LENS_F_MAX);

export const lenses: KitLab<LensState> = {
  code: 'lenses',
  specId: 'Ф-36',
  stateSchema,
  limits: {},
  defaultState: () => stateSchema.parse({}),

  /**
   * Values of the bank (SI): F or D of the lenses (F2/D2, F3/D3, the gaps l and l3), the object
   * distance d, the image distance f (negative — virtual), the magnification G of a real image,
   * the distance L from the object to a real image, the object height h or the image height H.
   * The missing focal length of the first lens is found from what is given.
   */
  fromPreset(p: Preset): LensState {
    const v = p.values;
    const diverging = p.options.kind === 'diverging';
    const focal = (F?: number, D?: number) => {
      const x = F ?? (D !== undefined && D !== 0 ? 1 / D : undefined);
      return x === undefined ? undefined : diverging && x > 0 ? -x : x;
    };
    let F = focal(v.F, v.D);
    let d = v.d;
    let f = v.f;
    if (v.L !== undefined && v.G !== undefined && d === undefined) {
      d = v.L / (1 + v.G);
      f = v.G * d;
    }
    if (f === undefined && v.G !== undefined && d !== undefined) f = v.G * d;
    if (d === undefined && f !== undefined && v.G !== undefined) d = f / v.G;
    if (d === undefined && f !== undefined && F !== undefined) d = (f * F) / (f - F);
    if (F === undefined && d !== undefined && f !== undefined) F = (d * f) / (d + f);
    F ??= 0.1;
    d ??= 0.3;
    const list: Lens[] = [{ F: signedF(F), l: 0 }];
    const F2 = v.F2 ?? (v.D2 !== undefined && v.D2 !== 0 ? 1 / v.D2 : undefined);
    if (F2 !== undefined) list.push({ F: signedF(F2), l: clamp(v.l ?? 0, 0, LENS_D_MAX) });
    const F3 = v.F3 ?? (v.D3 !== undefined && v.D3 !== 0 ? 1 / v.D3 : undefined);
    if (F2 !== undefined && F3 !== undefined)
      list.push({ F: signedF(F3), l: clamp(v.l3 ?? 0, 0, LENS_D_MAX) });
    let h = v.h ?? 0.03;
    if (v.h === undefined && v.H !== undefined && v.G !== undefined && v.G !== 0)
      h = Math.abs(v.H / v.G);
    return stateSchema.parse({
      h: clamp(h, 0.001, 1),
      d: clamp(d, 0.01, LENS_D_MAX),
      lenses: list,
      screen: false,
      useD: v.D !== undefined,
    });
  },

  solve(s) {
    const run = runLenses(s);
    const values: Record<string, number> = { d: s.d, h: s.h };
    s.lenses.forEach((L, i) => {
      const k = i === 0 ? '' : String(i + 1);
      values[`F${k}`] = L.F;
      if (!tooWeak(L.F)) values[`D${k}`] = 1 / L.F;
      if (i > 0) values[`l${k === '2' ? '' : k}`] = L.l;
    });
    values.s = s.s;
    const explain: string[] = [];
    if (!run.steps.length) return { values, issues: run.issues, explain };
    if (s.lenses.length > 1) {
      values.Dsum = s.lenses.reduce((a, L) => a + 1 / L.F, 0);
      values.Fsys = 1 / values.Dsum;
    }
    const first = run.steps[0]!;
    if (first.f !== null) values.f1 = first.f;
    const last = run.steps[run.steps.length - 1]!;
    explain.push(
      `D = \\dfrac{1}{F} = \\dfrac{1}{${fmt(first.F)}} = ${fmt(1 / first.F)}\\ \\text{дптр}`,
    );
    run.steps.forEach((st, i) => {
      if (st.f === null || !Number.isFinite(st.d)) return;
      const n = run.steps.length > 1 ? `_${i + 1}` : '';
      explain.push(
        `\\dfrac{1}{f${n}} = \\dfrac{1}{F${n}} - \\dfrac{1}{d${n}} = \\dfrac{1}{${fmt(st.F)}} - \\dfrac{1}{${fmt(st.d)}},\\ f${n} = ${fmt(st.f)}\\ \\text{м}`,
      );
    });
    if (last.f !== null && last.X !== null) {
      values.f = last.f;
      values.fd = Math.abs(last.f);
      values.H = last.H;
      values.Gs = last.H / s.h;
      values.G = Math.abs(last.H / s.h);
      values.L = last.X;
      values.real = last.f > 0 ? 1 : 0;
      explain.push(`\\Gamma = \\dfrac{H}{h} = ${fmt(values.G)},\\ H = ${fmt(last.H)}\\ \\text{м}`);
      if (s.screen && last.f > 0) {
        const spot = blurSpot(run);
        values.spot = spot;
        values.sharp = spot <= SHARP ? 1 : 0;
      }
    }
    return { values, issues: run.issues, explain };
  },

  asks: {
    d: { unit: 'm', symbol: 'd', digits: 3 },
    f: { unit: 'm', symbol: 'f', digits: 3 },
    fd: { unit: 'm', symbol: '|f|', digits: 3 },
    F: { unit: 'm', symbol: 'F', digits: 3 },
    D: { unit: 'dpt', symbol: 'D', digits: 3 },
    F2: { unit: 'm', symbol: 'F₂', digits: 3 },
    D2: { unit: 'dpt', symbol: 'D₂', digits: 3 },
    Dsum: { unit: 'dpt', symbol: 'D', digits: 3 },
    Fsys: { unit: 'm', symbol: 'F', digits: 3 },
    G: { unit: '1', symbol: 'Γ', digits: 3 },
    H: { unit: 'm', symbol: 'H', digits: 3 },
    L: { unit: 'm', symbol: 'L', digits: 3 },
  },

  mistake(s, ask, answer) {
    const sol = lenses.solve(s);
    const v = sol.values;
    const truth = v[ask];
    const close = (x: number) =>
      Number.isFinite(x) && Math.abs(answer - x) <= 0.01 * Math.max(Math.abs(x), 1e-9);
    if (truth === undefined || close(truth)) return null;
    const F = s.lenses[0]!.F;
    const d = s.d;
    const single = s.lenses.length === 1;
    if (single && (ask === 'f' || ask === 'fd')) {
      // A diverging lens never gives a real image of a real object.
      if (ask === 'f' && F < 0 && close(-truth)) return 'lensDivergingReal';
      if (close(-truth)) return 'lensSign';
      // The diverging lens taken with F > 0, or the formula with a plus.
      if (F < 0 && close(Math.abs((d * -F) / (d + F)))) return 'lensDivergingSign';
      if (close(Math.abs((d * Math.abs(F)) / (d + Math.abs(F))))) return 'lensFormulaPlus';
    }
    if (single && ask === 'd' && v.f !== undefined && close(Math.abs((v.f * F) / (v.f + F))))
      return 'lensSign';
    if (single && (ask === 'F' || ask === 'Fsys') && v.f !== undefined) {
      if (close(d + v.f)) return 'lensAddDistances';
      if (close(Math.abs((d * v.f) / (d - v.f)))) return 'lensFormulaPlus';
    }
    if ((ask === 'D' || ask === 'Dsum' || ask === 'D2') && close(truth / 100)) return 'lensDptCm';
    if (ask === 'Fsys' && close(s.lenses.reduce((a, L) => a + L.F, 0))) return 'lensAddF';
    if (ask === 'G' && v.f !== undefined && single && close(Math.abs(d / v.f)))
      return 'lensGInverse';
    return null;
  },

  assumptions: ['labs.kit.assumptions.lensThin'],
};
