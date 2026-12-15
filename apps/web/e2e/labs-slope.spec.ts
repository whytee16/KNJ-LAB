import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-07 «Наклонная плоскость» (ADR-0017): a sliding-down task opens with its slope; the
// acceleration and the motion readouts stay hidden until the server accepts the answer, and
// swapped sin/cos is recognised; free mode shows the block that stays and the push up and back.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'SlopeLab2026pass';
const topic = { slug: `slope-${run}`, title: `Склон ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'slope'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Наклонная плоскость', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // A frictionless slope of 30°, g = 10: a = g·sin 30° = 5 m/s². Swapping sin and cos gives 8,66.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '5',
      tolerance: { abs: 0.01 },
      unit: 'м/с²',
      lab: {
        code: 'slope',
        values: { alpha: '30', mu: '0', m: '2', g: '10' },
        options: {},
        ask: 'a',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Брусок соскальзывает с гладкой наклонной плоскости с углом 30°. Найдите ускорение. g = 10 м/с².',
                solution: 'a = g·sin 30° = 5 м/с².',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a sliding-down task opens with its slope, the acceleration is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/slope\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('slope-alpha')).toHaveValue('30');
  await expect(page.getByTestId('readout-a')).toContainText('?');
  await expect(page.getByTestId('slope-speedometer')).toContainText('?');
  await expect(page.getByTestId('slope-stopwatch')).toContainText('?');

  await page.getByTestId('lab-answer').fill('8.66');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('sin и cos');
  await expect(page.getByTestId('readout-a')).toContainText('?');

  await page.getByTestId('lab-answer').fill('5');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-a')).toContainText('5');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('sinCos');
  } finally {
    await sql.end();
  }
});

test('free mode: slides, stays when tgα ≤ μ, pushed up and back, «зашкал»', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/slope');
  await expect(page.getByTestId('slope-field')).toBeVisible();
  // 30°, μ = 0,2, g = 9,8: a = 9,8·(0,5 − 0,2·0,866) ≈ 3,2 m/s²; h = 1 m.
  await expect(page.getByTestId('readout-a')).toContainText('3,2');
  await expect(page.getByTestId('readout-h')).toContainText('1 м');

  await page.getByTestId('slope-muS').fill('0.7');
  await page.getByTestId('slope-muK').fill('0.7');
  await page.getByTestId('slope-muK').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('брусок стоит');
  await expect(page.getByTestId('readout-a')).toContainText('0 ');

  await page.getByTestId('slope-muS').fill('0.2');
  await page.getByTestId('slope-muK').fill('0.2');
  await page.getByTestId('slope-L').fill('10');
  await page.getByTestId('slope-start').selectOption('bottom');
  await page.getByTestId('slope-v0').fill('4');
  await page.getByTestId('slope-v0').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('поехал вниз с меньшим ускорением');
  await expect(page.getByTestId('readout-stop')).not.toContainText('—');

  await page.getByTestId('slope-proj').click();
  await expect(page.getByTestId('slope-projections')).toBeVisible();

  await page.getByTestId('slope-F').fill('20');
  await page.getByTestId('slope-F').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('зашкал');
});
