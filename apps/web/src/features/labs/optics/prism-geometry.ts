import {
  glassIndex,
  prismPath,
  prismShape,
  RED_NM,
  VIOLET_NM,
  YELLOW_NM,
  type PrismParams,
  type Vec,
} from '@knj/physics';

/**
 * Approximate display colour of spectral light (nm → sRGB), after D. Bruton's piecewise-linear
 * fit, with the intensity falling off towards the ends of the visible range. For drawing only:
 * screens cannot show spectral colours exactly, and the physics never uses it.
 */
export function wavelengthColor(nm: number): string {
  let r = 0;
  let g = 0;
  let b = 0;
  if (nm < 440) {
    r = (440 - nm) / 60;
    b = 1;
  } else if (nm < 490) {
    g = (nm - 440) / 50;
    b = 1;
  } else if (nm < 510) {
    g = 1;
    b = (510 - nm) / 20;
  } else if (nm < 580) {
    r = (nm - 510) / 70;
    g = 1;
  } else if (nm < 645) {
    r = 1;
    g = (645 - nm) / 65;
  } else {
    r = 1;
  }
  const fade =
    nm < 420 ? 0.45 + (0.55 * (nm - 380)) / 40 : nm > 680 ? 0.45 + (0.55 * (750 - nm)) / 70 : 1;
  const c = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v * fade)) ** 0.8);
  return `rgb(${c(r)}, ${c(g)}, ${c(b)})`;
}

/** Colours drawn as separate rays of white light (violet → red). */
export const FAN_NM = Array.from({ length: 13 }, (_, k) => VIOLET_NM + k * 25);
/** Colours that paint the continuous band on the screen. */
const BAND_NM = Array.from({ length: (RED_NM - VIOLET_NM) / 5 + 1 }, (_, k) => VIOLET_NM + k * 5);

export interface FanRay {
  nm: number;
  color: string;
  entry: Vec;
  exit: Vec;
  /** A point on the outgoing ray (null: total internal reflection or out through the base). */
  out: Vec | null;
  /** Where the ray meets the screen (null: it does not leave the prism or misses the screen). */
  hit: Vec | null;
  /** Reflected path inside the glass after total internal reflection. */
  back: Vec | null;
}

export interface PrismLayout {
  /** Prism corners: apex, left and right ends of the base. */
  corners: [Vec, Vec, Vec];
  /** The lamp: where the light comes from. */
  start: Vec;
  entry: Vec;
  rays: FanRay[];
  /** Screen across the light, perpendicular to the middle colour, or null when nothing gets out. */
  screen: { center: Vec; along: Vec; half: number } | null;
  /** Points of the colour band on the screen, violet → red. */
  band: { nm: number; color: string; at: Vec }[];
  /** Direction the lamp shines in (unit vector). */
  dir: Vec;
}

const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const unit = (a: Vec): Vec => {
  const l = Math.hypot(a.x, a.y) || 1;
  return { x: a.x / l, y: a.y / l };
};

/**
 * The picture of the experiment in the prism's own frame (apex up, base on y = 0): the lamp, the
 * colour fan in the glass and outside, and the screen at `screenDist` behind the prism.
 */
export function prismLayout(
  p: PrismParams,
  { size = 1, lead = 1.2, screenDist = 2.2, screenHalf = 0.9 } = {},
): PrismLayout {
  const shape = prismShape(p.A, size);
  const colours = p.light === 1 ? [p.lambda] : FAN_NM;
  const pathOf = (nm: number) => prismPath(p.A, p.i, glassIndex(p.glass, nm), size, lead, 1);
  // The screen faces the chosen colour (yellow for white light); if that one is reflected, the
  // reddest colour that gets out.
  const refNm = p.light === 1 ? p.lambda : YELLOW_NM;
  const candidates = [refNm, ...[...BAND_NM].reverse()];
  let screen: PrismLayout['screen'] = null;
  for (const nm of candidates) {
    const path = pathOf(nm);
    if (!path.out) continue;
    const d = unit(sub(path.out, path.exit));
    screen = {
      center: { x: path.exit.x + d.x * screenDist, y: path.exit.y + d.y * screenDist },
      along: { x: -d.y, y: d.x },
      half: screenHalf,
    };
    break;
  }
  const onScreen = (exit: Vec, out: Vec | null): Vec | null => {
    if (!screen || !out) return null;
    const d = unit(sub(out, exit));
    const nrm = { x: screen.along.y, y: -screen.along.x };
    const den = d.x * nrm.x + d.y * nrm.y;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((screen.center.x - exit.x) * nrm.x + (screen.center.y - exit.y) * nrm.y) / den;
    if (t <= 0) return null;
    const at = { x: exit.x + d.x * t, y: exit.y + d.y * t };
    const s = (at.x - screen.center.x) * screen.along.x + (at.y - screen.center.y) * screen.along.y;
    return Math.abs(s) <= screen.half ? at : null;
  };
  const first = pathOf(colours[0]!);
  const rays: FanRay[] = colours.map((nm) => {
    const path = pathOf(nm);
    return {
      nm,
      color: wavelengthColor(nm),
      entry: path.entry,
      exit: path.exit,
      out: path.out,
      hit: onScreen(path.exit, path.out),
      back: path.back,
    };
  });
  const band =
    p.light === 1
      ? []
      : BAND_NM.flatMap((nm) => {
          const path = pathOf(nm);
          const at = onScreen(path.exit, path.out);
          return at ? [{ nm, color: wavelengthColor(nm), at }] : [];
        });
  return {
    corners: [shape.apex, shape.left, shape.right],
    start: first.start,
    entry: first.entry,
    rays,
    screen,
    band,
    dir: unit(sub(first.entry, first.start)),
  };
}
