#!/usr/bin/env node
// Checks topics and publishes what passes (ADR-0022). The site does the same every hour; this
// script does it at once, e.g. after an import. Safe to run again: only what changed is checked.
//   DATABASE_URL=postgresql://... pnpm content:autopublish
import postgres from 'postgres';
import {
  runAutopublish,
  type AutopublishDb,
  type PublishOutcome,
} from '../packages/task-engine/src/autopublish.ts';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set');
  process.exit(2);
}
const sql = postgres(url, { max: 1, onnotice: () => {}, prepare: false });

const db: AutopublishDb = {
  queue: async (rules) =>
    (
      await sql<{ topic_id: string }[]>`select topic_id from public.autopublish_queue(${rules})`
    ).map((r) => r.topic_id),
  load: async (id) => {
    // Versions first: if the material changes meanwhile, autopublish_topic() refuses the result.
    const [state] = await sql<{ topic_version: string | null; template_versions: object }[]>`
      select topic_version, template_versions from public.topic_autocheck_state(${id}::uuid, 'ru')`;
    const [draft] = await sql<{ theory: string }[]>`
      select theory from public.topic_drafts where topic_id = ${id} and locale = 'ru'`;
    const templates = await sql<{ id: string; spec: unknown; texts: Record<string, unknown> }[]>`
      select t.id, t.spec, coalesce(jsonb_object_agg(x.locale, x.texts) filter (where x.locale is not null), '{}') as texts
        from public.task_templates t
        left join public.task_template_texts x on x.template_id = t.id
       where t.topic_id = ${id} group by t.id order by t.created_at, t.id`;
    return {
      topicVersion: state!.topic_version,
      templateVersions: state!.template_versions as Record<string, number>,
      theory: draft?.theory ?? null,
      templates: [...templates],
    };
  },
  publish: async (id, m, plan, runs, rules) => {
    const [row] = await sql<{ r: PublishOutcome }[]>`
      select public.autopublish_topic(${id}::uuid, ${m.topicVersion}, ${sql.json(m.templateVersions)},
        ${sql.json(plan.flags as never)}, ${plan.held}::uuid[], ${plan.textOk}, ${runs}, ${rules}) as r`;
    return row!.r;
  },
  holdLowSuccess: async () =>
    (await sql<{ n: number }[]>`select public.hold_low_success_templates() as n`)[0]!.n,
};

try {
  const result = await runAutopublish(db, {
    onTopic: (id, o) => {
      if (o instanceof Error) console.error(`${id}: ${o.message}`);
      else if (o.held) console.log(`${id}: ${o.tasks} tasks published, ${o.held} held back`);
    },
  });
  console.log(JSON.stringify(result));
  process.exitCode = result.errors ? 1 : 0;
} finally {
  await sql.end();
}
