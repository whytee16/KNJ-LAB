import 'server-only';
import type { AutopublishDb, PublishOutcome } from '@knj/task-engine';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Json } from '@/lib/supabase/database.types';

/** Database side of the automatic publishing (ADR-0022). Service role: only for the hourly job. */
export function autopublishDb(): AutopublishDb {
  const admin = createAdminClient();
  const fail = (what: string, e: { message: string }) => new Error(`${what}: ${e.message}`);
  return {
    async queue(rules) {
      const { data, error } = await admin.rpc('autopublish_queue', { p_rules: rules });
      if (error) throw fail('queue', error);
      return data.map((r) => r.topic_id);
    },
    async load(topicId) {
      // Versions first: if the material changes meanwhile, the database refuses the result.
      const state = await admin.rpc('topic_autocheck_state', { p_topic: topicId, p_locale: 'ru' });
      if (state.error || !state.data[0]) throw fail('state', state.error ?? { message: 'empty' });
      const [draft, templates] = await Promise.all([
        admin
          .from('topic_drafts')
          .select('theory')
          .eq('topic_id', topicId)
          .eq('locale', 'ru')
          .maybeSingle(),
        admin
          .from('task_templates')
          .select('id, spec, task_template_texts(locale, texts)')
          .eq('topic_id', topicId)
          .order('created_at')
          .order('id'),
      ]);
      // A failed read must not look like a topic without defects.
      if (draft.error) throw fail('draft', draft.error);
      if (templates.error) throw fail('templates', templates.error);
      const versions = state.data[0].template_versions as Record<string, number>;
      if (templates.data.length !== Object.keys(versions).length)
        throw new Error('not every task was read');
      return {
        topicVersion: state.data[0].topic_version,
        templateVersions: versions,
        theory: draft.data?.theory ?? null,
        templates: templates.data.map((t) => ({
          id: t.id,
          spec: t.spec,
          texts: Object.fromEntries(t.task_template_texts.map((x) => [x.locale, x.texts])),
        })),
      };
    },
    async publish(topicId, material, plan, runs, rules) {
      const { data, error } = await admin.rpc('autopublish_topic', {
        p_topic: topicId,
        p_topic_version: material.topicVersion,
        p_template_versions: material.templateVersions,
        p_flags: plan.flags as unknown as Json,
        p_held: plan.held,
        p_text_ok: plan.textOk,
        p_runs: runs,
        p_rules: rules,
      });
      if (error) throw fail('publish', error);
      return data as unknown as PublishOutcome;
    },
    async holdLowSuccess() {
      const { data, error } = await admin.rpc('hold_low_success_templates');
      if (error) throw fail('low success', error);
      return data;
    },
  };
}
