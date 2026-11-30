import 'server-only';
import type { Locale } from '@knj/i18n';
import {
  checkAnswer,
  generateTask,
  taskSpecSchema,
  taskTextsSchema,
  type Answer,
  type Difficulty,
} from '@knj/task-engine';
import { expectedHtml, type Feedback } from '@/features/practice/engine-server';
import { renderPrompt } from '@/features/practice/render';
import type { RenderedPrompt } from '@/features/practice/types';
import { renderMarkdown } from '@/lib/content/markdown';
import { isSupabaseConfigured } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCurrentUser } from '@/server/authz';
import { STUDIO_ROLES } from '@/server/redirects';

/**
 * Staff preview of the site (ADR 0013): content managers, reviewers and admins see topics and
 * tasks that are not published yet, marked as drafts. Nothing is published by previewing, and
 * students never see drafts: every query below runs only after this check on the server.
 */
export async function isStaffPreview(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const user = await getCurrentUser();
  return Boolean(user && STUDIO_ROLES.includes(user.role));
}

/** Stable seed per template, so the first variant does not change between visits. */
export function seedOf(id: string): number {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) % 2147483646 || 1;
}

export interface PreviewTemplate {
  id: string;
  status: string;
  origin: string;
  type: string;
}

/** All templates of a topic level, any status, for the preview list. */
export async function previewTemplates(
  topicId: string,
  level: Difficulty,
): Promise<PreviewTemplate[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('task_templates')
    .select('id, status, content_origin, type, created_at')
    .eq('topic_id', topicId)
    .eq('difficulty', level)
    .order('created_at')
    .order('id');
  if (error) throw new Error(`preview templates query failed: ${error.message}`);
  return (data ?? []).map((t) => ({
    id: t.id,
    status: t.status,
    origin: t.content_origin,
    type: t.type,
  }));
}

async function generate(templateId: string, seed: number, locale: Locale) {
  const admin = createAdminClient();
  const { data: row } = await admin
    .from('task_templates')
    .select('id, spec, task_template_texts(locale, texts)')
    .eq('id', templateId)
    .maybeSingle();
  if (!row) return null;
  const texts =
    row.task_template_texts.find((t) => t.locale === locale) ??
    row.task_template_texts.find((t) => t.locale === 'ru');
  if (!texts) return null;
  const lang = texts.locale as Locale;
  const task = generateTask(
    taskSpecSchema.parse(row.spec),
    taskTextsSchema.parse(texts.texts),
    seed,
    lang,
  );
  return { task, lang };
}

/** One variant of a template, rendered for the preview (no answer inside). */
export async function previewPrompt(
  templateId: string,
  seed: number,
  locale: Locale,
): Promise<RenderedPrompt | null> {
  const g = await generate(templateId, seed, locale);
  return g ? renderPrompt(`preview-${templateId}-${seed}`, g.task.prompt) : null;
}

/** Checks an answer to a preview variant. Nothing is recorded. */
export async function previewCheck(
  templateId: string,
  seed: number,
  locale: Locale,
  answer: Answer,
): Promise<Feedback | { invalid: string } | null> {
  const g = await generate(templateId, seed, locale);
  if (!g) return null;
  const result = checkAnswer(g.task.expected, answer);
  if (result.status === 'invalid') return { invalid: result.reason ?? 'unparseable' };
  return {
    status: result.status === 'correct' ? 'correct' : 'wrong',
    score: result.score,
    expectedHtml: await expectedHtml(g.task.expected, g.task.prompt, g.lang),
    solutionHtml: g.task.solution ? (await renderMarkdown(g.task.solution)).html : '',
  };
}
