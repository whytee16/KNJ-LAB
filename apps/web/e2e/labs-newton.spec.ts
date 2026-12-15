import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-06 «Законы Ньютона и трение» (ADR-0017): a static-friction task opens with its block; the
// friction and μN stay hidden until the server accepts the answer, and «μN instead of the pull» is
// recognised; free mode shows the plateau, the elevator, a cable that cannot push and «зашкал».
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'NewtonLab2026pass';
const topic = { slug: `newton-${run}`, title: `Трение ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'newton'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Законы Ньютона и трение', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // A 1 kg block, μ = 0,3, g = 10, pulled with 2 N: it stays, the friction is 2 N (μN = 3 N).
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '2',
      tolerance: { abs: 0.01 },
      unit: 'Н',
      lab: {
        code: 'newton',
        values: { m: '1', mu: '0.3', F: '2', g: '10' },
        options: {},
        ask: 'friction',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Брусок массой 1 кг лежит на столе, μ = 0,3. Его тянут горизонтально с силой 2 Н. Найдите силу трения. g = 10 м/с².',
                solution: 'μmg = 3 Н > 2 Н: брусок стоит, Fтр = 2 Н.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a static-friction task opens with its block, the friction is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/newton\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('newton-m')).toHaveValue('1');
  await expect(page.getByTestId('newton-F')).toHaveValue('2');
  await expect(page.getByTestId('readout-friction')).toContainText('?');
  await expect(page.getByTestId('readout-frictionMax')).toContainText('?');
  await expect(page.getByTestId('readout-N')).toContainText('?');
  await expect(page.getByTestId('newton-speedometer')).toContainText('?');

  await page.getByTestId('lab-answer').fill('3');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('не μN');
  await expect(page.getByTestId('readout-friction')).toContainText('?');

  await page.getByTestId('lab-answer').fill('2');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-friction')).toContainText('2');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('staticIsMuN');
  } finally {
    await sql.end();
  }
});

test('free mode: static friction, sliding, the elevator, «зашкал»', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/newton');
  await expect(page.getByTestId('newton-field')).toBeVisible();
  // 1 kg, μ = 0,3, g = 9,8, pulled with 2 N: it stays; μN = 2,94 N.
  await expect(page.getByTestId('readout-friction')).toContainText('2 Н');
  await expect(page.getByTestId('readout-frictionMax')).toContainText('2,94');
  await expect(page.getByTestId('lab-issues')).toContainText('брусок не сдвинулся');

  await page.getByTestId('newton-F').fill('5');
  await page.getByTestId('newton-F').press('Tab');
  await expect(page.getByTestId('readout-a')).toContainText('2,06');

  await page.getByTestId('newton-scene').selectOption('elevator');
  await page.getByTestId('newton-g').selectOption('10');
  await page.getByTestId('newton-m').fill('60');
  await page.getByTestId('newton-m').press('Tab');
  await expect(page.getByTestId('readout-P')).toContainText('720');
  await expect(page.getByTestId('newton-scales')).toContainText('720');

  await page.getByTestId('newton-a-lift').fill('-12');
  await page.getByTestId('newton-a-lift').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('трос может только тянуть');

  await page.getByTestId('newton-scene').selectOption('pair');
  await page.getByTestId('newton-F').fill('12');
  await page.getByTestId('newton-F').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('зашкал');
});
