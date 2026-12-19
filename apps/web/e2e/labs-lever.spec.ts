import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-13 «Рычаги и моменты сил» (ADR-0017): a task about the force on the right arm opens with the
// lever; the force and the moments stay hidden until the server accepts the answer, and the turned
// proportion is recognised. Free mode: balance, a lever on its stop, the dynamometer (it cannot push,
// a slanted force has a shorter arm), a support outside the lever, dragging a weight.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'LeverLab2026pass';
const topic = { slug: `lever-${run}`, title: `Рычаг ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'lever'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Рычаги и моменты сил', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // F₁l₁ = F₂l₂: 10 N · 20 cm = F · 50 cm, F = 4 N; the turned proportion gives 25 N.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '4',
      tolerance: { abs: 0.01 },
      unit: 'Н',
      lab: { code: 'lever', values: { p1: '10', d1: '0.2', dF: '0.5' }, ask: 'F' },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'На левое плечо рычага 20 см действует сила 10 Н, правое плечо 50 см. Какая сила на правом плече уравновесит рычаг?',
                solution: 'F₁l₁ = F₂l₂, F₂ = 10 · 20 / 50 = 4 Н.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about the right force opens with the lever, the force is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/lever\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('lever-scene')).toHaveAttribute('data-tilt', '0');
  await expect(page.getByTestId('lever-weight-1')).toContainText('10 Н');
  await expect(page.getByTestId('lever-dyn-force')).toContainText('F = ?');
  await expect(page.getByTestId('readout-F')).toContainText('?');
  await expect(page.getByTestId('lever-M1')).toContainText('?');
  await expect(page.getByTestId('lever-balance')).toContainText('после ответа');
  await expect(page.getByTestId('lever-d1')).toHaveValue('4');
  await expect(page.getByTestId('lever-dyn-d')).toHaveValue('10');

  await page.getByTestId('lab-answer').fill('25');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('Пропорция перевёрнута');
  await expect(page.getByTestId('readout-F')).toContainText('?');

  await page.getByTestId('lab-answer').fill('4');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-F')).toContainText('4 Н');
  await expect(page.getByTestId('lever-M1')).toContainText('2 Н·м');
  await expect(page.getByTestId('lever-balance')).toContainText('равновесии');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('leverInverse');
  } finally {
    await sql.end();
  }
});

test('free mode: balance, the stop, the dynamometer, a support outside, dragging', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/lever');
  const scene = page.getByTestId('lever-scene');
  await expect(scene).toBeVisible();
  const setField = async (id: string, value: string) => {
    await page.getByTestId(id).fill(value);
    await page.getByTestId(id).press('Tab');
  };
  // 200 g on 4 divisions balances 100 g on 8 divisions.
  await expect(scene).toHaveAttribute('data-tilt', '0');
  await expect(page.getByTestId('lever-balance')).toContainText('равновесии');
  await expect(page.getByTestId('lever-M1')).toContainText('0,392 Н·м');
  await expect(page.getByTestId('lever-M2')).toContainText('0,392 Н·м');

  // 300 g on the left: the lever turns and rests on the stop.
  await setField('lever-m1', '0.3');
  await expect(scene).toHaveAttribute('data-tilt', '12');
  await expect(page.getByTestId('lab-issues')).toContainText('лёг на упор');
  await setField('lever-m1', '0.2');

  // One weight and the dynamometer on the right: pulling up would need a push.
  await page.getByTestId('lever-remove2').click();
  await page.getByTestId('lever-dyn').check();
  await expect(page.getByTestId('lab-issues')).toContainText('может только тянуть');
  await page.getByTestId('lever-dyn-pull').selectOption('down');
  // 0.2 · 9.8 · 0.2 = F · 0.3: F = 1.307 N; at 30° the arm halves and F doubles.
  await expect(page.getByTestId('readout-F')).toContainText('1,307 Н');
  await setField('lever-dyn-angle', '30');
  await expect(page.getByTestId('readout-F')).toContainText('2,613 Н');
  await expect(page.getByTestId('readout-armF')).toContainText('0,15 м');
  await expect(page.getByTestId('lever-dyn-arm')).toBeVisible();
  await expect(page.getByTestId('lab-issues')).toContainText('d·sin α');

  // Dragging the weight one way along the lever changes its arm.
  await page.getByTestId('lever-weight-1').scrollIntoViewIfNeeded();
  const box = (await page.getByTestId('lever-weight-1').locator('rect').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('lever-d1')).not.toHaveValue('4');

  // The support beyond the end: the lever falls off.
  await setField('lever-pivot', '25');
  await expect(page.getByTestId('lab-issues')).toContainText('Опора за пределами рычага');
});
