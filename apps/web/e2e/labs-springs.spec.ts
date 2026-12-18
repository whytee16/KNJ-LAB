import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-09 «Пружины и закон Гука» (ADR-0017): a task about the stretch of a 49 N/m spring under 0.5 kg
// opens with the stand; the stretch, the ruler and the length stay hidden until the server accepts
// the answer, and a forgotten g is recognised. Free mode: weights, the elastic limit and a ruined
// spring, series and parallel springs, closed coils in compression.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'SpringLab2026pass';
const topic = { slug: `springs-${run}`, title: `Закон Гука ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'springs'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Пружины и закон Гука', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // Δl = mg/k = 0.5 · 9.8 / 49 = 0.1 m = 10 cm; without g the answer is 1.02 cm.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '10',
      tolerance: { abs: 0.05 },
      unit: 'см',
      lab: { code: 'springs', values: { k: '49', m: '0.5', g: '9.8' }, ask: 'dl', unit: 'cm' },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'К пружине жёсткостью 49 Н/м подвесили груз массой 0,5 кг. На сколько сантиметров удлинилась пружина (g = 9,8 Н/кг)?',
                solution: 'Δl = mg/k = 0,1 м = 10 см.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about the stretch opens with the stand, the stretch is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/springs\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('spring-scene')).toBeVisible();
  await expect(page.getByTestId('spring-weight')).toContainText('m = 0,5');
  await expect(page.getByTestId('spring-k1')).toHaveValue('49');
  await expect(page.getByTestId('readout-dl')).toContainText('?');
  await expect(page.getByTestId('spring-ruler')).toContainText('?');
  await expect(page.getByTestId('spring-length')).toContainText('?');
  await expect(page.getByTestId('spring-ruler-scale')).toHaveCount(0);
  await expect(page.getByTestId('readout-F')).toContainText('4,9');

  await page.getByTestId('lab-answer').fill('1,02');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('Забыто g');
  await expect(page.getByTestId('readout-dl')).toContainText('?');

  await page.getByTestId('lab-answer').fill('10');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-dl')).toContainText('10 см');
  await expect(page.getByTestId('spring-ruler-scale')).toHaveCount(1);

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('forgotG');
  } finally {
    await sql.end();
  }
});

test('free mode: weights, the elastic limit, a ruined spring, series, parallel, closed coils', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/springs');
  await expect(page.getByTestId('spring-scene')).toBeVisible();
  // 200 g on 50 N/m: Δl = 1.96 / 50 = 3.92 cm.
  await expect(page.getByTestId('readout-dl')).toContainText('3,92 см');
  await expect(page.getByTestId('readout-F')).toContainText('1,96');
  await expect(page.getByText('Сила упругости F(Δl)')).toBeVisible();

  // +500 g: 6.86 N is past the elastic limit of 6 cm.
  await page.getByTestId('spring-add-500').click();
  await expect(page.getByTestId('lab-issues')).toContainText('больше предела упругости (6 см)');
  await expect(page.getByTestId('spring-1')).toHaveAttribute('data-broken', 'true');
  // Unloaded, the spring stays longer until it is replaced.
  await page.getByTestId('spring-unload').click();
  await expect(page.getByTestId('spring-ruined')).toContainText('остаточное удлинение');
  await expect(page.getByTestId('spring-1')).toHaveAttribute('data-broken', 'true');
  await page.getByTestId('spring-replace').click();
  await expect(page.getByTestId('spring-ruined')).toHaveCount(0);

  // Two 50 N/m springs in series: k = 25 N/m; in parallel: k = 100 N/m.
  await page.getByTestId('spring-add-200').click();
  await page.getByTestId('spring-connect').selectOption('series');
  await expect(page.getByTestId('readout-k')).toContainText('25');
  await expect(page.getByTestId('readout-dl')).toContainText('7,84 см');
  await expect(page.getByTestId('readout-spring-2')).toContainText('3,92 см');
  await page.getByTestId('spring-connect').selectOption('parallel');
  await expect(page.getByTestId('readout-k')).toContainText('100');
  await expect(page.getByTestId('readout-dl')).toContainText('1,96 см');

  // Compressed by 10 N, one spring closes its coils at 7 cm.
  await page.getByTestId('spring-connect').selectOption('single');
  await page.getByTestId('spring-dir').selectOption('compress');
  await page.getByTestId('spring-load').selectOption('force');
  await page.getByTestId('spring-F').fill('10');
  await page.getByTestId('spring-F').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('сомкнулись витки');
  await expect(page.getByTestId('readout-dl')).toContainText('7 см');
});
