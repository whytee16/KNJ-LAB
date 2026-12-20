import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-15 «Закон Архимеда и плавание тел» (ADR-0017): a task «weights in air and in water → density»
// opens with the body on the dynamometer; the density stays hidden until the server accepts the
// answer, and the weight in water used instead of F_A is recognised. Free mode: F_A and the weight in
// water, lifting the body out, floating and the slack thread, salt, overflow into the catch beaker,
// a raft that sinks under a load, a body wider than the vessel, dragging the body.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'ArchLab2026pass';
const topic = { slug: `archimedes-${run}`, title: `Архимед ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'archimedes'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Закон Архимеда и плавание тел', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // F_A = 10 − 6 = 4 N, V = 4 · 10⁻⁴ m³, ρ = 10 / (10 · 4 · 10⁻⁴) = 2500 kg/m³.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '2500',
      tolerance: { abs: 1 },
      unit: 'кг/м³',
      lab: { code: 'archimedes', values: { P: '10', Pw: '6', g: '10' }, ask: 'rho' },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Вес тела в воздухе 10 Н, в воде — 6 Н. Найдите плотность тела (g = 10 Н/кг).',
                solution: 'F_A = 4 Н, V = F_A / (ρ_в g) = 4 · 10⁻⁴ м³, ρ = P / (gV) = 2500 кг/м³.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about the density opens with the body on the dynamometer, the density is hidden', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/archimedes\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('arch-scene')).toHaveAttribute('data-pose', 'thread');
  await expect(page.getByTestId('arch-dyn')).toBeVisible();
  await expect(page.getByTestId('readout-P')).toContainText('10 Н');
  await expect(page.getByTestId('readout-Pw')).toContainText('6 Н');
  await expect(page.getByTestId('readout-rho')).toContainText('?');
  await expect(page.getByTestId('arch-material-hidden')).toContainText('?');

  await page.getByTestId('lab-answer').fill('1667');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('архимедова сила P − P_ж');
  await expect(page.getByTestId('readout-rho')).toContainText('?');

  await page.getByTestId('lab-answer').fill('2500');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-rho')).toContainText(/2\s?500 кг\/м³/);
  await expect(page.getByTestId('readout-FA')).toContainText('4 Н');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('archDensityRatio');
  } finally {
    await sql.end();
  }
});

test('free mode: F_A, floating, salt, overflow, a raft, a body too big, dragging', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/archimedes');
  const scene = page.getByTestId('arch-scene');
  await expect(scene).toBeVisible();
  const setField = async (id: string, value: string) => {
    await page.getByTestId(id).fill(value);
    await page.getByTestId(id).press('Tab');
  };
  // An aluminium cube 4 cm fully in water: F_A = 1000 · 9.8 · 64 cm³ = 0.63 N, P = 1.69 N.
  await expect(scene).toHaveAttribute('data-pose', 'thread');
  await expect(page.getByTestId('readout-FA')).toContainText('0,63 Н');
  await expect(page.getByTestId('readout-Pw')).toContainText('1,07 Н');
  await expect(page.getByTestId('readout-dh')).toContainText('0,44 см');

  // Dragging the body up lifts it out of the water: the reading grows to the weight in air.
  await page.getByTestId('arch-body').scrollIntoViewIfNeeded();
  const box = (await page.getByTestId('arch-body').locator('rect').first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y - 120, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('arch-dip')).toHaveValue('0');
  await expect(page.getByTestId('readout-FA')).toContainText('0 Н');

  await page.getByTestId('arch-dip').fill('100');
  // Wood floats: the thread goes slack, 60 % of the volume is under water; salt makes it 58.8 %.
  await page.getByTestId('arch-material').selectOption('wood6');
  await expect(page.getByTestId('lab-issues')).toContainText('Нить провисла');
  await page.getByTestId('arch-support').selectOption('free');
  await expect(scene).toHaveAttribute('data-pose', 'floats');
  await expect(page.getByTestId('readout-share')).toContainText('60 %');
  await page.getByTestId('arch-salt').click();
  await expect(page.getByTestId('arch-rhoL')).toHaveValue('1020');
  await expect(page.getByTestId('readout-share')).toContainText('58,8 %');
  await page.getByTestId('arch-liquid').selectOption('water');

  // A raft of two blocks carries 51.2 g; 100 g sinks it.
  await setField('arch-n', '2');
  await expect(page.getByTestId('readout-mMax')).toContainText('0,051 кг');
  await page.getByTestId('arch-load-plus').click();
  await expect(scene).toHaveAttribute('data-pose', 'bottom');
  await expect(page.getByTestId('lab-issues')).toContainText('плот утонул');
  await page.getByTestId('arch-load-minus').click();
  await setField('arch-n', '1');

  // Iron in a vessel filled almost to the top: the water pours into the catch beaker.
  await page.getByTestId('arch-material').selectOption('iron');
  await setField('arch-h0', '19.9');
  await expect(scene).toHaveAttribute('data-pose', 'bottom');
  await expect(page.getByTestId('lab-issues')).toContainText('перелилась через край');
  await expect(page.getByTestId('arch-spill-readout')).toContainText('49,6 см³');

  // A body wider than the vessel does not fit.
  await setField('arch-a', '13');
  await expect(page.getByTestId('lab-issues')).toContainText('шире сосуда');
});
