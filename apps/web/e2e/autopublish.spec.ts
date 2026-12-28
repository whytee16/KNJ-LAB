import { expect, test } from '@playwright/test';
import postgres from 'postgres';
import { createStaff, enrollTotp, signIn } from './staff';

// A topic goes from an imported draft to students without a person (ADR-0022).
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const topic = { slug: `autopublish-${run}`, title: `Автопубликация ${run}` };
const headers = { Authorization: 'Bearer e2e-only-cron-secret' };
let topicId: string;

test.beforeAll(async () => {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const [t] = await sql<{ id: string }[]>`
      insert into public.topics (slug, subject_code) values (${topic.slug}, 'algebra') returning id`;
    topicId = t!.id;
    await sql`insert into public.topic_drafts (topic_id, locale, title, theory, content_origin)
              values (${topicId}, 'ru', ${topic.title}, 'Сумма: $2 + 3 = 5$.', 'ai_draft')`;
    const tasks = [
      [{ type: 'number', answer: '5' }, { statement: 'Сколько будет $2 + 3$?' }],
      // A blank inside a formula: a student would see an error instead of the task.
      [{ type: 'cloze_word' }, { statement: 'Впишите число: $2 + ___ = 5$.', accepted: ['3'] }],
    ] as const;
    for (const [spec, texts] of tasks) {
      const [tpl] = await sql<{ id: string }[]>`
        insert into public.task_templates (topic_id, type, difficulty, spec, content_origin)
        values (${topicId}, ${spec.type}::public.task_type, 'easy', ${sql.json(spec)}, 'ai_draft') returning id`;
      await sql`insert into public.task_template_texts (template_id, locale, texts)
                values (${tpl!.id}, 'ru', ${sql.json({ ...texts, solution: 'Сложите числа.' })})`;
    }
  } finally {
    await sql.end();
  }
});

test('the job is closed to outsiders', async ({ request }) => {
  expect((await request.get('/api/cron/autopublish')).status()).toBe(404);
  expect((await request.get('/api/cron/autopublish?topic=x', { headers })).status()).toBe(400);
});

test('a clean topic is published, a broken task is held back', async ({ page, request }) => {
  await page.goto(`/ru/topics/${topic.slug}`);
  await expect(page.getByTestId('topic-provenance')).toHaveCount(0);

  const job = `/api/cron/autopublish?topic=${topicId}`;
  const res = await request.get(job, { headers });
  expect(await res.json()).toMatchObject({ checked: 1, topics: 1, tasks: 1, held: 1, errors: 0 });
  // Nothing changed: nothing to do.
  expect(await (await request.get(job, { headers })).json()).toMatchObject({ checked: 0 });

  await page.goto(`/ru/topics/${topic.slug}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(topic.title);
  // Honest about who has checked it.
  await expect(page.getByTestId('topic-provenance')).toContainText('автоматическая проверка');
});

test('the studio shows what waits for a person', async ({ page }) => {
  const email = `auto-${run}@example.test`;
  await createStaff(email, 'Autopublish2026x', 'reviewer', 'Методист');
  await signIn(page, email, 'Autopublish2026x');
  await enrollTotp(page);
  await page.goto('/ru/studio');
  const row = page.getByTestId('autopublish-attention').getByRole('listitem').filter({
    hasText: topic.title,
  });
  await expect(row).toContainText('придержано задач: 1');
  await row.getByRole('link').click();
  await expect(page.getByTestId('autocheck-flags')).toContainText('внутри формулы');
});
