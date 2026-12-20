import { mulberry32, URN_COLOURS, type UrnColour } from '@knj/algebra';

/** Colours of the balls in the drum (the objects themselves, the same in both themes). */
export const BALL_COLOUR: Record<UrnColour, string> = {
  red: '#c8372d',
  blue: '#2f6fc0',
  green: '#2e8b57',
};

/** Radius of the drum and of a ball, in scene units (the 2D view uses the same layout). */
export const DRUM_R = 1.05;
export const BALL_R = 0.13;

export interface DrumBall {
  colour: UrnColour;
  /** Centre relative to the drum centre. */
  x: number;
  y: number;
  z: number;
}

/**
 * Balls lying in the lower part of the drum: placed one by one from the bottom up without
 * overlapping, colours shuffled so that they mix. Deterministic: the same counts give the same pile.
 */
export function drumBalls(counts: Record<UrnColour, number>): DrumBall[] {
  const rand = mulberry32(97);
  const colours: UrnColour[] = URN_COLOURS.flatMap((c) =>
    Array.from({ length: counts[c] }, () => c),
  );
  for (let i = colours.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [colours[i], colours[j]] = [colours[j]!, colours[i]!];
  }
  const inner = DRUM_R - BALL_R - 0.03;
  const out: DrumBall[] = [];
  let level = -inner;
  for (const colour of colours) {
    let placed = false;
    for (let attempt = 0; attempt < 400 && !placed; attempt++) {
      // Each failed try lets the ball sit a little higher.
      const y = Math.min(inner, level + rand() * BALL_R * 1.5);
      const r = Math.sqrt(Math.max(0, inner * inner - y * y));
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * r;
      const p = { colour, x: Math.cos(a) * d, y, z: Math.sin(a) * d };
      if (out.every((q) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) >= BALL_R * 1.95)) {
        out.push(p);
        placed = true;
      } else if (attempt % 20 === 19) level += BALL_R * 0.35;
    }
  }
  return out;
}

/** Pips of a die face on a 3 × 3 grid (−1, 0, 1). */
export const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-1, -1],
    [1, 1],
  ],
  3: [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  4: [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ],
  5: [
    [-1, -1],
    [1, -1],
    [0, 0],
    [-1, 1],
    [1, 1],
  ],
  6: [
    [-1, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [1, 1],
  ],
};
