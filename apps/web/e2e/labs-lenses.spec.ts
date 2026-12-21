import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, hydrated, signIn } from './staff';

// Ф-36 «Линзы» (ADR-0017): a task «d and F → f» opens with the object and the lens on the bench;
// the image, the rays and the ruler stay hidden until the server accepts the answer, and the
// formula with a plus is recognised. Free mode: the screen catches the sharp image, a dragged
// screen, a diverging lens, the object in the focus, two lenses, F = 0.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'LensLab2026pass';
const topic = { slug: `lenses-${run}`, title: `Линзы ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'lenses'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Линзы и оптические приборы', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // 1/f = 1/F − 1/d: F = 10 cm, d = 30 cm → f = 15 cm.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '15',
      tolerance: { abs: 0.05 },
      unit: 'см',
      lab: { code: 'lenses', values: { F: '0.1', d: '0.3' }, ask: 'f', unit: 'cm' },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Предмет на расстоянии 30 см от собирающей линзы с фокусным расстоянием 10 см. Найдите расстояние до изображения.',
                solution: '1/f = 1/F − 1/d, f = 15 см.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about the image distance opens with the bench, the image is hidden', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/lenses\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('lens-F1')).toHaveValue('10');
  await expect(page.getByTestId('lens-d')).toHaveValue('30');
  await expect(page.getByTestId('readout-f')).toContainText('?');
  await expect(page.getByTestId('readout-G')).toContainText('?');
  await expect(page.getByTestId('lens-image')).toHaveCount(0);
  await expect(page.getByTestId('lens-ray')).toHaveCount(0);

  const answer = page.getByTestId('lab-answer');
  await hydrated(answer);
  await answer.fill('7.5');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('вычитание, а не сложение');
  await expect(page.getByTestId('readout-f')).toContainText('?');

  await answer.fill('15');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-f')).toContainText('15 см');
  await expect(page.getByTestId('lens-image')).toBeVisible();
  await expect(page.getByTestId('lens-ray')).toHaveCount(3);

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('lensFormulaPlus');
  } finally {
    await sql.end();
  }
});

test('free mode: the screen, dragging, a diverging lens, the focus, two lenses', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/lenses');
  const scene = page.getByTestId('lens-scene');
  await expect(scene).toBeVisible();
  const setField = async (id: string, value: string) => {
    await page.getByTestId(id).fill(value);
    await page.getByTestId(id).press('Tab');
  };
  await hydrated(page.getByTestId('lens-s'));
  // F = 10 cm, d = 30 cm: a real image 15 cm behind the lens, half the size, inverted.
  await expect(scene).toHaveAttribute('data-image', 'real');
  await expect(page.getByTestId('readout-f')).toContainText('15 см');
  await expect(page.getByTestId('readout-G')).toContainText('0,5');
  await expect(page.getByTestId('readout-H')).toContainText('−1,5 см');
  await expect(page.getByTestId('readout-screen')).toContainText('размытое');

  // The screen at 15 cm catches a sharp image.
  await setField('lens-s', '15');
  await expect(page.getByTestId('readout-screen')).toContainText('чёткое изображение');
  await expect(page.getByTestId('lens-on-screen')).toBeVisible();

  // Dragging the screen to the right moves it away from the lens.
  await page.getByTestId('lens-screen-bar').scrollIntoViewIfNeeded();
  const box = (await page.getByTestId('lens-screen-bar').locator('rect').first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => Number((await page.getByTestId('lens-s').inputValue()).replace(',', '.')))
    .toBeGreaterThan(15);
  await expect(page.getByTestId('readout-screen')).toContainText('размытое');

  // The object in the focal plane: the rays leave parallel, there is no image.
  await setField('lens-d', '10');
  await expect(scene).toHaveAttribute('data-image', 'none');
  await expect(page.getByTestId('lab-issues')).toContainText('лучи идут параллельно');

  // Between the focus and the lens: a virtual, upright, larger image.
  await setField('lens-d', '5');
  await expect(scene).toHaveAttribute('data-image', 'virtual');
  await expect(page.getByTestId('readout-f')).toContainText('−10 см');
  await expect(page.getByTestId('readout-screen')).toContainText('мнимое');

  // A diverging lens gives only a virtual image.
  await page.getByTestId('lens-setup-diverging').click();
  await expect(scene).toHaveAttribute('data-image', 'virtual');
  await expect(page.getByTestId('lab-issues')).toContainText('Экран его не поймает');

  // Two lenses close together: the optical powers add up, 10 − 5 = 5 dptr.
  await page.getByTestId('lens-setup-converging').click();
  await page.getByTestId('lens-add').click();
  await setField('lens-F2', '-20');
  await setField('lens-l2', '0');
  await expect(page.getByTestId('readout-Dsum')).toContainText('5 дптр');
  await expect(page.getByTestId('readout-f')).toContainText('60 см');

  // A lens with F = 0 cannot exist.
  await setField('lens-F2', '0');
  await expect(page.getByTestId('lab-issues')).toContainText('не может быть равно нулю');
});
