import type { LabModel } from '../lab-model.ts';
import { deg, rad, reflect, refract, type Vec } from './rays.ts';

/*
 * Prism and spectrum: a glass prism in air bends light, and because the refractive index of glass
 * depends on the wavelength, white light comes out as a fan of colours (dispersion).
 *
 * n(λ) is the three-term Sellmeier formula n² = 1 + Σ Bᵢλ²/(λ² − Cᵢ), λ in µm, with published
 * coefficients of real glasses:
 *   fused silica — I. H. Malitson (1965), as given in the Sellmeier equation tables;
 *   crown N-BK7 and dense flint N-SF11 — SCHOTT data sheets.
 * Check (unit tests): N-BK7 nd = 1,5168, nF = 1,52238, nC = 1,51432; N-SF11 nd = 1,78472,
 * nF = 1,80651, nC = 1,77596, ng = 1,82533, nh = 1,84235 — the SCHOTT catalogue values.
 */

export interface Glass {
  key: 'silica' | 'crown' | 'flint';
  B: [number, number, number];
  /** µm². */
  C: [number, number, number];
}

export const GLASSES: Glass[] = [
  {
    key: 'silica',
    B: [0.6961663, 0.4079426, 0.8974794],
    C: [0.004679148, 0.01351206, 97.934],
  },
  {
    key: 'crown',
    B: [1.03961212, 0.231792344, 1.01046945],
    C: [0.00600069867, 0.0200179144, 103.560653],
  },
  {
    key: 'flint',
    B: [1.73759695, 0.313747346, 1.89878101],
    C: [0.013188707, 0.0623068142, 155.23629],
  },
];

/** Ends of the spectrum the lab works with and the yellow helium d line of the glass catalogues. */
export const VIOLET_NM = 400;
export const RED_NM = 700;
export const YELLOW_NM = 587.6;

/** Refractive index of a glass for light of wavelength λ (nm, in vacuum). */
export function glassIndex(glass: number, nm: number): number {
  const g = GLASSES[glass] ?? GLASSES[1]!;
  const l2 = (nm / 1000) ** 2;
  let s = 1;
  for (let k = 0; k < 3; k++) s += (g.B[k]! * l2) / (l2 - g.C[k]!);
  return Math.sqrt(s);
}

export interface PrismRay {
  /** Angle of refraction at the first face, inside the glass. */
  r1: number;
  /** Angle of incidence on the second face, inside the glass: r₂ = A − r₁. */
  r2: number;
  /** Angle at which the ray leaves the second face (null: total internal reflection there). */
  i2: number | null;
  /** Deviation δ = i₁ + i₂ − A (null with total internal reflection). */
  delta: number | null;
}

/**
 * The ray through a prism with apex angle A (degrees) at incidence i on the first face, glass index
 * n, air around: sin i = n sin r₁, r₂ = A − r₁, n sin r₂ = sin i₂, δ = i + i₂ − A. Angles are
 * counted from the normals; a negative r₂ or i₂ means the ray meets the second face from the
 * apex side of its normal.
 */
export function prismRay(A: number, i: number, n: number): PrismRay {
  const r1 = deg(Math.asin(Math.sin(rad(i)) / n));
  const r2 = A - r1;
  const s = n * Math.sin(rad(r2));
  if (Math.abs(s) > 1 + 1e-12) return { r1, r2, i2: null, delta: null };
  const i2 = deg(Math.asin(Math.max(-1, Math.min(1, s))));
  return { r1, r2, i2, delta: i + i2 - A };
}

/**
 * Minimum deviation of a prism: the ray goes through symmetrically (r₁ = r₂ = A/2), so
 * n = sin((A + δmin)/2) / sin(A/2). Null when no ray gets through at all (n sin(A/2) ≥ 1).
 */
export function minDeviation(A: number, n: number): { delta: number; i: number } | null {
  const s = n * Math.sin(rad(A / 2));
  if (s >= 1) return null;
  const i = deg(Math.asin(s));
  return { delta: 2 * i - A, i };
}

export type PrismParams = {
  glass: number;
  A: number;
  i: number;
  /** 0 — white light, 1 — light of one colour (wavelength λ). */
  light: number;
  lambda: number;
};

export type PrismResults = {
  /** Index for the chosen colour (yellow d line for white light). */
  n: number;
  delta: number;
  /** 1 — the chosen colour does not leave the prism (total internal reflection). */
  tir: number;
  r1: number;
  r2: number;
  i2: number;
  deltaMin: number;
  iMin: number;
  nRed: number;
  nViolet: number;
  deltaRed: number;
  deltaViolet: number;
  /** Angular width of the spectrum δviolet − δred (0 when a part of it does not get out). */
  spread: number;
  /** Colours that do not leave the prism: 0 — none, 1 — a part of the spectrum, 2 — all. */
  blocked: number;
};

const shownNm = (p: PrismParams) => (p.light === 1 ? p.lambda : YELLOW_NM);

/** Dispersion of white light in a glass prism (refraction on two faces). */
export const prism: LabModel<PrismParams, PrismResults> = {
  code: 'prism',
  params: {
    glass: {
      min: 0,
      max: GLASSES.length - 1,
      step: 1,
      default: 1,
      unit: '1',
      symbol: '',
      choices: GLASSES.map((g, value) => ({ value, key: g.key })),
    },
    A: { min: 30, max: 70, step: 1, default: 60, unit: 'deg', symbol: 'A' },
    i: { min: 0, max: 89, step: 1, default: 50, unit: 'deg', symbol: 'i' },
    light: {
      min: 0,
      max: 1,
      step: 1,
      default: 0,
      unit: '1',
      symbol: '',
      choices: [
        { value: 0, key: 'white' },
        { value: 1, key: 'single' },
      ],
    },
    lambda: {
      min: VIOLET_NM,
      max: RED_NM,
      step: 5,
      default: 590,
      unit: 'nm',
      symbol: 'λ',
      when: { param: 'light', value: 1 },
    },
  },
  results: {
    n: { unit: '1', symbol: 'n', digits: 4 },
    delta: { unit: 'deg', symbol: 'δ', digits: 2 },
    tir: { unit: '1', symbol: '', digits: 0 },
    r1: { unit: 'deg', symbol: 'r₁', digits: 2 },
    r2: { unit: 'deg', symbol: 'r₂', digits: 2 },
    i2: { unit: 'deg', symbol: 'i₂', digits: 2 },
    deltaMin: { unit: 'deg', symbol: 'δmin', digits: 2 },
    iMin: { unit: 'deg', symbol: 'iₘ', digits: 2 },
    nRed: { unit: '1', symbol: 'nкр', digits: 4, when: { param: 'light', value: 0 } },
    nViolet: { unit: '1', symbol: 'nф', digits: 4, when: { param: 'light', value: 0 } },
    deltaRed: { unit: 'deg', symbol: 'δкр', digits: 2, when: { param: 'light', value: 0 } },
    deltaViolet: { unit: 'deg', symbol: 'δф', digits: 2, when: { param: 'light', value: 0 } },
    spread: { unit: 'deg', symbol: 'Δδ', digits: 2, when: { param: 'light', value: 0 } },
    blocked: { unit: '1', symbol: '', digits: 0 },
  },
  compute: (p) => {
    const n = glassIndex(p.glass, shownNm(p));
    const ray = prismRay(p.A, p.i, n);
    const min = minDeviation(p.A, n);
    const nRed = glassIndex(p.glass, RED_NM);
    const nViolet = glassIndex(p.glass, VIOLET_NM);
    const red = prismRay(p.A, p.i, nRed);
    const violet = prismRay(p.A, p.i, nViolet);
    // The index grows towards violet, so violet is the first colour to be reflected totally.
    const blocked =
      p.light === 1
        ? ray.delta === null
          ? 2
          : 0
        : red.delta === null
          ? 2
          : violet.delta === null
            ? 1
            : 0;
    return {
      n,
      delta: ray.delta ?? 0,
      tir: ray.delta === null ? 1 : 0,
      r1: ray.r1,
      r2: ray.r2,
      i2: ray.i2 ?? 0,
      deltaMin: min?.delta ?? 0,
      iMin: min?.i ?? 0,
      nRed,
      nViolet,
      deltaRed: red.delta ?? 0,
      deltaViolet: violet.delta ?? 0,
      spread: red.delta !== null && violet.delta !== null ? violet.delta - red.delta : 0,
      blocked,
    };
  },
  assumptions: [
    'labs.assumptions.lightRays',
    'labs.assumptions.prismSellmeier',
    'labs.assumptions.prismAir',
  ],
};

/** The colours that leave the prism: wavelength, index and deviation (for the spectrum view). */
export function prismSpectrum(p: PrismParams, step = 10) {
  const out: { nm: number; n: number; delta: number | null; i2: number | null }[] = [];
  for (let nm = VIOLET_NM; nm <= RED_NM + 1e-9; nm += step) {
    const n = glassIndex(p.glass, nm);
    const r = prismRay(p.A, p.i, n);
    out.push({ nm, n, delta: r.delta, i2: r.i2 });
  }
  return out;
}

/** n(λ) of the chosen glass for the chart. */
export function indexSeries(glass: number, points = 61) {
  return Array.from({ length: points }, (_, k) => {
    const nm = VIOLET_NM + ((RED_NM - VIOLET_NM) * k) / (points - 1);
    return { x: nm, y: glassIndex(glass, nm) };
  });
}

/** δ(i) for the chosen colour: the deviation is smallest at the symmetric pass. */
export function deviationSeries(p: PrismParams, points = 90) {
  const n = glassIndex(p.glass, shownNm(p));
  const out: { x: number; y: number }[] = [];
  for (let k = 0; k < points; k++) {
    const i = (89 * k) / (points - 1);
    const d = prismRay(p.A, i, n).delta;
    if (d !== null) out.push({ x: i, y: d });
  }
  return out;
}

/*
 * Drawing (2D and 3D): the prism stands on its base, apex up, symmetric about x = 0, with side
 * `size`. The light hits the left face at its middle. Coordinates in the units of `size`.
 */
export function prismShape(A: number, size = 1) {
  const half = rad(A / 2);
  const h = size * Math.cos(half);
  const w = size * Math.sin(half);
  return {
    apex: { x: 0, y: h } as Vec,
    left: { x: -w, y: 0 } as Vec,
    right: { x: w, y: 0 } as Vec,
  };
}

const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Vec, b: Vec, k = 1): Vec => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;

/** Where the ray from `o` along `d` meets segment a–b (distance along the ray), or null. */
function hit(o: Vec, d: Vec, a: Vec, b: Vec): number | null {
  const e = sub(b, a);
  const den = cross(d, e);
  if (Math.abs(den) < 1e-12) return null;
  const t = cross(sub(a, o), e) / den;
  const u = cross(sub(a, o), d) / den;
  return t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? t : null;
}

/**
 * Path of one colour through the drawn prism: the incoming segment, the path in the glass and the
 * outgoing ray (`out` is null when the light is reflected totally at the second face or leaves
 * through the base; `back` is then the reflected path inside). `lead` and `tail` are the lengths
 * outside.
 */
export function prismPath(A: number, i: number, n: number, size = 1, lead = 1, tail = 2) {
  const { apex, left, right } = prismShape(A, size);
  const entry: Vec = { x: (apex.x + left.x) / 2, y: (apex.y + left.y) / 2 };
  const face = sub(apex, left);
  const fl = Math.hypot(face.x, face.y);
  // Outward normal of the left face (pointing up-left).
  const nrm: Vec = { x: -face.y / fl, y: face.x / fl };
  // Incoming direction: angle i to the normal, coming from below the normal (towards the apex).
  const inward: Vec = { x: -nrm.x, y: -nrm.y };
  const ci = Math.cos(rad(i));
  const si = Math.sin(rad(i));
  const along: Vec = { x: face.x / fl, y: face.y / fl };
  const dIn: Vec = { x: inward.x * ci + along.x * si, y: inward.y * ci + along.y * si };
  const start = add(entry, dIn, -lead);
  const dGlass = refract(dIn, nrm, 1, n)!;
  const tR = hit(entry, dGlass, apex, right);
  const tB = hit(entry, dGlass, left, right);
  if (tR === null || (tB !== null && tB < tR)) {
    return {
      start,
      entry,
      exit: add(entry, dGlass, tB ?? size),
      out: null,
      back: null as Vec | null,
      base: true,
    };
  }
  const exit = add(entry, dGlass, tR);
  const fr = sub(right, apex);
  const frl = Math.hypot(fr.x, fr.y);
  const nr: Vec = { x: fr.y / frl, y: -fr.x / frl };
  const dOut = refract(dGlass, nr, n, 1);
  // Total internal reflection: the light turns back into the glass towards the base or the first face.
  let back: Vec | null = null;
  if (!dOut) {
    const dBack = reflect(dGlass, nr);
    const t = hit(exit, dBack, left, right) ?? hit(exit, dBack, left, apex);
    back = t === null ? null : add(exit, dBack, t);
  }
  return {
    start,
    entry,
    exit,
    out: dOut ? add(exit, dOut, tail) : null,
    back,
    base: false,
  };
}
