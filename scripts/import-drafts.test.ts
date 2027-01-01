// Importer check against the local database (pnpm db:start):
//   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres pnpm test:import
// A figure added to a draft later reaches an untouched template once; a template a teacher has
// edited, checked or published keeps what it has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
const slug = 'zz-import-figure-test';

test(
  'a later figure reaches only untouched drafts',
  { skip: !url && 'DATABASE_URL is not set' },
  async () => {
    const sql = postgres(url!, { max: 1, onnotice: () => {} });
    const root = mkdtempSync(join(tmpdir(), 'drafts-'));
    const dir = join(root, 'bank', 'geometry', slug);
    mkdirSync(dir, { recursive: true });
    const template = (k: number, figure?: object) => ({
      type: 'number',
      difficulty: 'easy',
      spec: {
        type: 'number',
        params: [{ name: 'a', kind: 'int', min: 3, max: 9 }],
        answer: `a * ${k}`,
        ...(figure ? { figure } : {}),
      },
      texts: { ru: { statement: `Сторона {{a}} см. Найдите ${k}a.`, hints: [], solution: 'x' } },
    });
    const fig = { kind: 'right_triangle', a: 'a', b: 4, labels: { a: '{{a}} см' } };
    const write = (withFigure: boolean) =>
      writeFileSync(
        join(dir, 'templates.json'),
        JSON.stringify([1, 2, 3].map((k) => template(k, withFigure ? fig : undefined))),
      );
    const run = () =>
      execFileSync(
        process.execPath,
        [
          '--experimental-strip-types',
          '--no-warnings',
          join(import.meta.dirname, 'import-drafts.ts'),
        ],
        { env: { ...process.env, DRAFTS_ROOT: root }, encoding: 'utf8' },
      );
    const figures = async () =>
      (
        await sql<{ key: string; has: boolean }[]>`
        select draft_key as key, spec ? 'figure' as has from public.task_templates
        where draft_key like ${`bank/geometry/${slug}#%`} order by draft_key`
      ).map((r) => r.has);
    try {
      await sql`delete from public.topics where slug = ${slug}`;
      writeFileSync(
        join(dir, 'topic.json'),
        JSON.stringify({
          slug,
          subject: 'geometry',
          locale: 'ru',
          title: 'Проверка импорта',
          summary: 's',
          objectives: [],
          theory: 't',
          mistakes: [],
        }),
      );
      write(false);
      run();
      assert.deepEqual(await figures(), [false, false, false]);

      // #2: a teacher changed the answer; #3: a reviewer checked it.
      await sql`update public.task_templates set spec = jsonb_set(spec, '{answer}', '"a * 20"')
              where draft_key = ${`bank/geometry/${slug}#2`}`;
      await sql`update public.task_templates set content_origin = 'ai_reviewed'
              where draft_key = ${`bank/geometry/${slug}#3`}`;

      write(true);
      assert.match(run(), /1 figures or lab links added/);
      assert.deepEqual(await figures(), [true, false, false]);
      // A correction replaces only the draft that is still as imported (#1), once.
      const now = [1, 2, 3].map((k) => template(k, fig));
      mkdirSync(join(root, 'fixes'));
      writeFileSync(
        join(root, 'fixes', '2026-01-01.json'),
        JSON.stringify(
          Object.fromEntries(
            now.map((t, i) => [
              `bank/geometry/${slug}#${i + 1}`,
              { spec: t.spec, texts: t.texts.ru },
            ]),
          ),
        ),
      );
      writeFileSync(
        join(dir, 'templates.json'),
        JSON.stringify(
          now.map((t) => ({ ...t, texts: { ru: { ...t.texts.ru, solution: 'fixed' } } })),
        ),
      );
      assert.match(run(), /1 corrected/);
      assert.doesNotMatch(run(), /corrected/);
      const solutions = await sql<{ s: string }[]>`
        select x.texts ->> 'solution' as s from public.task_templates t
          join public.task_template_texts x on x.template_id = t.id
         where t.draft_key like ${`bank/geometry/${slug}#%`} order by t.draft_key`;
      assert.deepEqual(
        solutions.map((r) => r.s),
        ['fixed', 'x', 'x'],
      );
      // A rewritten solution needs no entry in fixes; edited and checked tasks keep theirs.
      const solved = (solution: string) =>
        writeFileSync(
          join(dir, 'templates.json'),
          JSON.stringify(now.map((t) => ({ ...t, texts: { ru: { ...t.texts.ru, solution } } }))),
        );
      solved('worked');
      assert.match(run(), /1 solutions rewritten/);
      assert.doesNotMatch(run(), /rewritten/);
      solved('fixed');
      assert.match(run(), /1 solutions rewritten/);
      // A task published by the automatic check gets corrections too: it goes back to draft and
      // waits for the next check (ADR-0022).
      await sql.begin(async (tx) => {
        await tx`select set_config('knj.autopublish', 'on', true)`;
        await tx`update public.task_templates set status = 'published' where draft_key = ${`bank/geometry/${slug}#1`}`;
      });
      const live = now.map((t) => ({ ...t, texts: { ru: { ...t.texts.ru, solution: 'fixed' } } }));
      writeFileSync(
        join(root, 'fixes', '2026-01-02.json'),
        JSON.stringify({
          [`bank/geometry/${slug}#1`]: { spec: live[0]!.spec, texts: live[0]!.texts.ru },
        }),
      );
      writeFileSync(
        join(dir, 'templates.json'),
        JSON.stringify(
          live.map((t) => ({ ...t, texts: { ru: { ...t.texts.ru, solution: 'again' } } })),
        ),
      );
      assert.match(run(), /1 corrected/);
      const [corrected] = await sql<{ status: string; s: string }[]>`
        select t.status, x.texts ->> 'solution' as s from public.task_templates t
          join public.task_template_texts x on x.template_id = t.id
         where t.draft_key = ${`bank/geometry/${slug}#1`}`;
      assert.deepEqual({ ...corrected }, { status: 'draft', s: 'again' });
      // A second run changes nothing.
      assert.doesNotMatch(run(), /figures added/);
      const [one] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.task_templates where draft_key like ${`bank/geometry/${slug}#%`}`;
      assert.equal(one!.n, 3);
    } finally {
      await sql`delete from public.topics where slug = ${slug}`;
      await sql.end();
      rmSync(root, { recursive: true, force: true });
    }
  },
);
