import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { checkWidths } from './page-checks';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-08 «Блоки» (ADR-0017): an Atwood task opens with its masses, the acceleration stays hidden
// until the server accepts the answer; free mode finds the force of a polyspast and breaks a weak
// rope.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'PulleyLab2026pass';
const topic = { slug: `pulley-${run}`, title: `Атвуд ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'pulleys'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Блоки и нити', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // Atwood machine 3 kg and 2 kg: a = (3 − 2) · 10 / 5 = 2; dividing by one mass gives 5.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '(3 - 2) * 10 / (3 + 2)',
      tolerance: {},
      unit: 'м/с²',
      lab: {
        code: 'pulleys',
        values: { m1: '3', m2: '2' },
        options: { scheme: 'atwood' },
        ask: 'a',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Через блок перекинута нить с грузами 3 кг и 2 кг. Найдите ускорение грузов.',
                solution: 'a = (3 − 2) · 10 / 5',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('an Atwood task opens with its masses, the acceleration is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/pulleys\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('pulley-scheme')).toHaveValue('atwood');
  await expect(page.getByTestId('pulley-m1')).toHaveValue('3');
  await expect(page.getByTestId('pulley-m2')).toHaveValue('2');
  await expect(page.getByTestId('readout-a')).toContainText('?');
  await expect(page.getByTestId('pulley-accel')).toContainText('?');
  await expect(page.getByTestId('readout-T')).toContainText('24');

  await page.getByTestId('lab-answer').fill('5');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('сумму масс');
  await expect(page.getByTestId('readout-a')).toContainText('?');

  await page.getByTestId('lab-answer').fill('2');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-a')).toContainText('2');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('massOfOneBody');
  } finally {
    await sql.end();
  }
});

test('free mode: a polyspast divides the force, a weak rope breaks', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/pulleys');
  await expect(page.getByTestId('kit-lab')).toBeVisible();
  await checkWidths(page);
  await expect(page.getByTestId('pulley-scene')).toBeVisible();

  // 10 kg on 4 segments: F = 100 / 4 = 25 N; lifting 0,5 m takes 2 m of rope, A = 50 J.
  await page.getByTestId('pulley-scheme').selectOption('polyspast');
  await page.getByTestId('pulley-m1').fill('10');
  await page.getByTestId('pulley-m1').press('Tab');
  await page.getByTestId('pulley-lift').fill('0,5');
  await page.getByTestId('pulley-lift').press('Tab');
  await expect(page.getByTestId('readout-Feq')).toContainText('25');
  await expect(page.getByTestId('readout-gain')).toContainText('4');
  await expect(page.getByTestId('readout-handPath')).toContainText('2');
  await expect(page.getByTestId('readout-work')).toContainText('50');

  // Atwood 10 kg and 8 kg: T = 2 · 10 · 8 · 10 / 18 ≈ 88,9 N > 50 N.
  await page.getByTestId('pulley-scheme').selectOption('atwood');
  await page.getByTestId('pulley-m2').fill('8');
  await page.getByTestId('pulley-m2').press('Tab');
  await page.getByTestId('pulley-strength').selectOption('50');
  await expect(page.getByTestId('lab-issues')).toContainText('нить порвалась');
});
