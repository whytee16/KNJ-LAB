import 'server-only';
import { createUserClient } from '@/lib/supabase/server';
import type { LatestReview, ReviewKind } from './expert-review';

/** The latest teacher review of a material and whether it applies to the current text (staff only). */
export async function latestReview(
  kind: ReviewKind,
  id: string,
  lang: 'ru' | 'kk' = 'ru',
): Promise<LatestReview | null> {
  const supabase = await createUserClient();
  const { data } = await supabase.rpc('content_review_status', {
    p_kind: kind,
    p_id: id,
    p_locale: lang,
  });
  return data?.[0] ?? null;
}
