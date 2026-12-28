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

/** The latest automatic check of a topic (ADR-0018) and whether it applies to the current versions. */
export interface LatestAutocheck {
  id: string;
  created_at: string;
  errors: number;
  warnings: number;
  runs: number;
  flags: AutocheckFlagRow[];
  is_current: boolean;
}

export interface AutocheckFlagRow {
  level: 'error' | 'warn';
  code: string;
  template?: string;
  locale?: string;
  seed?: number;
  detail?: string;
}

export async function latestAutocheck(topicId: string): Promise<LatestAutocheck | null> {
  const supabase = await createUserClient();
  const [{ data: row }, { data: state }] = await Promise.all([
    supabase
      .from('content_autochecks')
      .select('id, created_at, errors, warnings, runs, flags, topic_version, template_versions')
      .eq('topic_id', topicId)
      .eq('locale', 'ru')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.rpc('topic_autocheck_state', { p_topic: topicId, p_locale: 'ru' }),
  ]);
  if (!row) return null;
  const now = state?.[0];
  const sameVersions =
    JSON.stringify(sortKeys(row.template_versions)) ===
    JSON.stringify(sortKeys(now?.template_versions ?? null));
  return {
    id: row.id,
    created_at: row.created_at,
    errors: row.errors,
    warnings: row.warnings,
    runs: row.runs,
    flags: Array.isArray(row.flags) ? (row.flags as unknown as AutocheckFlagRow[]) : [],
    is_current: Boolean(now) && row.topic_version === now!.topic_version && sameVersions,
  };
}

export interface AutopublishTopic {
  id: string;
  textHeld: boolean;
  held: number;
  reported: number;
  lowSuccess: number;
}

export interface AutopublishOverview {
  lastRun: string | null;
  tasks: number;
  tasksPublished: number;
  /** Topics with something that waits for a person. */
  attention: AutopublishTopic[];
}

/** What the automatic check published and what it held back (ADR-0022). */
export async function autopublishOverview(): Promise<AutopublishOverview> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc('autopublish_overview');
  if (error) throw new Error(`autopublish overview failed: ${error.message}`);
  return {
    lastRun: data.reduce<string | null>(
      (max, r) => (r.checked_at && (!max || r.checked_at > max) ? r.checked_at : max),
      null,
    ),
    tasks: data.reduce((n, r) => n + r.tasks, 0),
    tasksPublished: data.reduce((n, r) => n + r.tasks_published, 0),
    attention: data
      .map((r) => ({
        id: r.topic_id,
        textHeld: r.text_held,
        held: r.tasks_held,
        reported: r.tasks_reported,
        lowSuccess: r.tasks_low_success,
      }))
      .filter((r) => r.textHeld || r.held || r.reported || r.lowSuccess),
  };
}

function sortKeys(v: unknown): unknown {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
  return Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)));
}
