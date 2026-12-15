import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// М-04 «Тригонометрическая окружность» (ADR-0017, ADR-0019): a task about sin 150° opens with
// the point placed; sin stays hidden until the server accepts the answer and swapped sin/cos is
// recognised. Free mode: exact values, tg 90°, roots of sin x = a, |a| > 1, the Ferris wheel.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'TrigLab2026pass';
const topic = { slug: `trig-${run}`, title: `Окружность ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'trig'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Тригонометрическая окружность', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // sin 150° = 0,5; cos 150° = −√3/2 ≈ −0,866 is the swapped answer.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '0.5',
      tolerance: { abs: 0.01 },
      lab: { code: 'trig', values: { angle: '150' }, options: {}, ask: 'sin' },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement: 'Точка единичной окружности повёрнута на 150°. Найдите её ординату.',
                solution: 'sin 150° = sin 30° = 0,5.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about sin 150° opens with the point, sin is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/trig\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('trig-angle')).toHaveValue('150');
  await expect(page.getByTestId('readout-sin')).toContainText('?');
  await expect(page.getByTestId('trig-circle')).toContainText('P(?; ?)');

  await page.getByTestId('lab-answer').fill('-0.866');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('синус и косинус');
  await expect(page.getByTestId('readout-sin')).toContainText('?');

  await page.getByTestId('lab-answer').fill('0.5');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-sin')).toContainText('0,5');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('trigSinCos');
  } finally {
    await sql.end();
  }
});

test('free mode: exact values, drag to 90°, roots, |a| > 1, the Ferris wheel', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/trig');
  const circle = page.getByTestId('trig-circle');
  await expect(circle).toBeVisible();
  await expect(page.getByTestId('readout-sin')).toContainText('0,5');
  await expect(page.getByTestId('readout-cos')).toContainText('√3/2');
  await expect(page.getByText('Окружность единичная: центр в начале координат')).toBeAttached();

  // Drag the point to the top of the circle: α = 90°, tg is undefined.
  await circle.scrollIntoViewIfNeeded();
  const [cx, cy, r, w] = (await circle.getAttribute('data-center'))!.split(' ').map(Number);
  const box = (await circle.boundingBox())!;
  const k = box.width / w!;
  await page.mouse.click(box.x + cx! * k, box.y + (cy! - r!) * k);
  await expect(page.getByTestId('trig-angle')).toHaveValue('90');
  await expect(page.getByTestId('readout-tg')).toContainText('не определён');
  await expect(page.getByTestId('lab-issues')).toContainText('не определён');

  // sin x = 0,5 on [0°; 360°]: 30° and 150°; on [0°; 720°] four roots.
  await expect(page.getByTestId('readout-nRoots')).toContainText('2');
  await expect(page.getByTestId('readout-roots')).toContainText('30°; 150°');
  await page.getByTestId('trig-to').fill('720');
  await page.getByTestId('trig-to').press('Tab');
  await expect(page.getByTestId('readout-nRoots')).toContainText('4');

  await page.getByTestId('trig-a').fill('1.5');
  await page.getByTestId('trig-a').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('решений нет');
  await expect(page.getByTestId('trig-miss')).toBeVisible();

  await page.getByTestId('trig-a').fill('0.5');
  await page.getByTestId('trig-to').fill('360');
  await page.getByTestId('trig-op').selectOption('ge');
  await expect(page.getByTestId('readout-length')).toContainText('120°');

  await page.getByTestId('trig-scene').selectOption('wheel');
  await expect(page.getByTestId('trig-wheel-scene')).toBeVisible();
  await expect(page.getByTestId('readout-hMax')).toContainText('42');
  await page.getByTestId('trig-H').fill('10');
  await page.getByTestId('trig-H').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('под землю');
});
