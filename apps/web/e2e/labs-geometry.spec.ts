import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// М-16 «Геометрический конструктор» (ADR-0017): a stereometry task opens as a solid with its
// numbers, the asked value stays hidden until the server accepts the answer; free mode refuses
// an impossible triangle, builds an altitude and draws hidden edges dashed.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'GeoLab2026pass';
const topic = { slug: `geo-${run}`, title: `Пирамида ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'geometry'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Геометрический конструктор', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // Regular square pyramid a = 6, h = 4: V = 36 · 4 / 3 = 48; without 1/3 it is 144.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '6^2 * 4 / 3',
      tolerance: {},
      unit: 'см³',
      lab: {
        code: 'geometry',
        values: { n: '4', a: '6', h: '4' },
        options: { figure: 'pyramid', base: 'regular' },
        ask: 'volume',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Сторона основания правильной четырёхугольной пирамиды 6 см, высота 4 см. Найдите объём.',
                solution: 'V = 36 · 4 / 3',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a stereometry task opens as the solid, the volume is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/geometry\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('space-3d')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('solid-kind')).toHaveValue('pyramid');
  await expect(page.getByTestId('base-a')).toHaveValue('6');
  await expect(page.getByTestId('solid-h')).toHaveValue('4');
  await expect(page.getByTestId('value-volume')).toContainText('?');
  await expect(page.getByTestId('value-height')).toContainText('4');
  await expect(page.getByTestId('height-where')).toContainText('центр описанной окружности');

  await page.getByTestId('lab-answer').fill('144');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('1/3');
  await expect(page.getByTestId('value-volume')).toContainText('?');

  await page.getByTestId('lab-answer').fill('48');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('value-volume')).toContainText('48');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('volumeNoThird');
  } finally {
    await sql.end();
  }
});

async function tapPoint(page: Page, name: string) {
  // Centre the drawing: the site header is sticky and would cover the top of it.
  await page
    .getByTestId('plane-canvas')
    .evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const box = (await page.getByTestId(`pt-${name}`).locator('circle').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test('free mode: an impossible triangle is refused, an altitude is built, hidden edges are dashed', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/geometry');
  await expect(page.getByTestId('geometry-lab')).toBeVisible();
  await expect(page.getByTestId('space-2d')).toHaveAttribute('aria-pressed', 'true');

  // 1 + 2 < 5: the triangle inequality does not hold.
  await page.getByTestId('fig-a').fill('1');
  await page.getByTestId('fig-b').fill('2');
  await page.getByTestId('fig-c').fill('5');
  await page.getByTestId('fig-c').press('Tab');
  await expect(page.getByTestId('lab-issues').locator('[role=alert]')).toHaveCount(1);
  await expect(page.getByTestId('lab-issues')).toContainText('неравенство треугольника');

  // 3-4-5 back: the altitude from C to AB is 2,4.
  await page.getByTestId('fig-a').fill('3');
  await page.getByTestId('fig-b').fill('4');
  await page.getByTestId('fig-c').fill('5');
  await page.getByTestId('fig-c').press('Tab');
  await expect(page.getByTestId('lab-issues').locator('[role=alert]')).toHaveCount(0);
  await expect(page.getByTestId('value-hC')).toContainText('2,4');
  await page.getByTestId('tool-altitude').click();
  await tapPoint(page, 'C');
  await tapPoint(page, 'A');
  await tapPoint(page, 'B');
  await expect(page.getByTestId('geo-objects')).toContainText('Высота CH');
  await expect(page.getByTestId('pt-H')).toBeVisible();
  // Undo removes it, redo brings it back.
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('pt-H')).toHaveCount(0);
  await page.getByTestId('redo').click();
  await expect(page.getByTestId('pt-H')).toBeVisible();

  // A cube seen from above-left: 3 of its 12 edges are hidden and dashed.
  await page.getByTestId('space-3d').click();
  await page.getByTestId('solid-kind').selectOption('cube');
  await expect(page.getByTestId('space-canvas').locator('line[data-hidden]')).toHaveCount(3);
  await expect(page.getByTestId('value-volume')).toContainText('64');
  await page.getByTestId('view-net').click();
  await expect(page.getByTestId('net-canvas').locator('polygon')).toHaveCount(6);
});
