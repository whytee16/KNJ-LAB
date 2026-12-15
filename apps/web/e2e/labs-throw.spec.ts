import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-03 «Свободное падение и бросок тела» (ADR-0017): a throw-up task opens with its ball; the
// height ruler and the rise stay hidden until the server accepts the answer, and a lost 2 is
// recognised; free mode shows the unreachable target, the wall and a throw down from the ground.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'ThrowLab2026pass';
const topic = { slug: `throw-${run}`, title: `Бросок ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'throw'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Свободное падение и бросок тела', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // Up at 20 m/s, g = 10: h = 400 / 20 = 20 m. Losing the 2 gives 40 m.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '20',
      tolerance: { abs: 0.1 },
      unit: 'м',
      lab: {
        code: 'throw',
        values: { v0: '20', angle: '90', g: '10' },
        options: {},
        ask: 'rise',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Мяч бросили вертикально вверх со скоростью 20 м/с. На какую высоту он поднимется? g = 10 м/с².',
                solution: 'h = v₀²/(2g)',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a throw-up task opens with its ball, the height is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/throw\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('throw-v0-0')).toHaveValue('20');
  await expect(page.getByTestId('throw-angle-0')).toHaveValue('90');
  await expect(page.getByTestId('readout-rise')).toContainText('?');
  await expect(page.getByTestId('throw-tape-y')).toContainText('?');
  await expect(page.getByTestId('readout-H')).toContainText('?');

  await page.getByTestId('lab-answer').fill('40');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('двойка');
  await expect(page.getByTestId('readout-rise')).toContainText('?');

  await page.getByTestId('lab-answer').fill('20');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-rise')).toContainText('20');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('noTwoInRise');
  } finally {
    await sql.end();
  }
});

test('free mode: the unreachable target, the wall, a throw down from the ground', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/throw');
  await expect(page.getByTestId('throw-field')).toBeVisible();
  // 20 m/s at 45°, g = 9,8: L = 400 / 9,8 ≈ 40,8 m.
  await expect(page.getByTestId('readout-L')).toContainText('40,8');

  await page.getByTestId('throw-add-target').click();
  await page.getByTestId('throw-target-x').fill('50');
  await page.getByTestId('throw-target-x').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('даже под 45° дальность только');

  await page.getByTestId('throw-target-x').fill('30');
  await page.getByTestId('throw-target-x').press('Tab');
  await expect(page.getByTestId('readout-aim')).not.toContainText('—');

  await page.getByTestId('throw-add-wall').click();
  await page.getByTestId('throw-angle-0').fill('10');
  await page.getByTestId('throw-angle-0').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('врезался в стену');

  await page.getByTestId('throw-angle-0').fill('-30');
  await page.getByTestId('throw-angle-0').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('сразу на земле');
});
