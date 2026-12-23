/**
 * XP levels: level n starts at 50·n·(n − 1) XP, so each next level needs 100 XP more than the
 * previous one (0, 100, 300, 600, 1000…). XP itself is computed in the database (ADR-0020).
 */
export const levelStart = (level: number): number => 50 * level * (level - 1);

export interface Level {
  level: number;
  /** XP collected inside the current level and the size of the level. */
  into: number;
  size: number;
}

export function levelOf(xp: number): Level {
  const safe = Math.max(0, Math.floor(xp));
  let level = Math.floor((1 + Math.sqrt(1 + (4 * safe) / 50)) / 2);
  // Guard against rounding at exact thresholds.
  while (levelStart(level + 1) <= safe) level += 1;
  while (levelStart(level) > safe) level -= 1;
  return { level, into: safe - levelStart(level), size: levelStart(level + 1) - levelStart(level) };
}
