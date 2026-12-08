/** Message for a publish refused by the database guards (AI draft unchecked, or the teacher found problems). */
export function publishBlockKey(e: { message?: string } | null): string | null {
  if (e?.message?.includes('automatically prepared')) return 'studio.aiDraft.blocked';
  if (e?.message?.includes('teacher review found problems')) return 'studio.review.blocked';
  return null;
}
