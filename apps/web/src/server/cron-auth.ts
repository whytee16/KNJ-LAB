import { createHash, timingSafeEqual } from 'node:crypto';

/** `Authorization: Bearer <secret>` in constant time; without a configured secret nobody passes. */
export function isCronRequest(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}
