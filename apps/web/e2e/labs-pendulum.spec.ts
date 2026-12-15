import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-17 «Маятник» (ADR-0017): a period task opens with its length, the period and the stopwatch
// stay hidden until the server accepts the answer; free mode warns about large angles, weightless
// lifts and breaks a weak thread.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'PendulumLab2026pass';
const topic = { slug: `pendulum-${run}`, title: `Маятник ${run}` };
let family: Awaited<ReturnType<typeof createFamily>>;

const contexts: BrowserContext[] = [];
let use: object;
async function newPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext(use);
  contexts.push(ctx);
  return ctx.newPage();
}

test.beforeAll(async ({}, testInfo) => {
  use = testInfo.project.use;
  family = await createFamily(run, password);
  const topicId = await createPublishedTopic(topic.slug, topic.title);
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'pendulum'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Маятник на нити', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // l = 1 m, g = 10: T = 2π√0,1 ≈ 1,987 s; without 2π it is 0,316.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '2 * pi * sqrt(1 / 10)',
      tolerance: {},
      unit: 'с',
      lab: { code: 'pendulum', values: { l: '1' }, options: {}, ask: 'T' },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement: 'Найдите период математического маятника длиной 1 м.',
                solution: 'T = 2π√(l/g)',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a period task opens with its length, the period is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/pendulum\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('pendulum-l')).toHaveValue('1');
  await expect(page.getByTestId('pendulum-angle0')).toHaveValue('5');
  await expect(page.getByTestId('readout-T')).toContainText('?');
  await expect(page.getByTestId('readout-Tformula')).toContainText('?');
  await expect(page.getByTestId('pendulum-time')).toContainText('?');

  await page.getByTestId('lab-answer').fill('0,316');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('2π');
  await expect(page.getByTestId('readout-T')).toContainText('?');

  await page.getByTestId('lab-answer').fill('1,99');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-T')).toContainText('1,98');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('noTwoPi');
  } finally {
    await sql.end();
  }
});

test('free mode: a large angle, a weightless lift and a weak thread', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/pendulum');
  await expect(page.getByTestId('pendulum-scene')).toBeVisible();

  await page.getByTestId('pendulum-angle0').fill('60');
  await page.getByTestId('pendulum-angle0').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('не мал');

  await page.getByTestId('pendulum-frame').selectOption('elevator');
  await page.getByTestId('pendulum-a').fill('-10');
  await page.getByTestId('pendulum-a').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('невесомости');

  await page.getByTestId('pendulum-frame').selectOption('lab');
  await page.getByTestId('pendulum-m').fill('1');
  await page.getByTestId('pendulum-m').press('Tab');
  await page.getByTestId('pendulum-angle0').fill('90');
  await page.getByTestId('pendulum-angle0').press('Tab');
  await page.getByTestId('pendulum-strength').selectOption('20');
  await expect(page.getByTestId('lab-issues')).toContainText('нить порвалась');
});
