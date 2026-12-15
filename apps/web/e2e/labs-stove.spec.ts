import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-24 «Печь и нагреватель» (ADR-0017): a kettle task opens with its heater; the stopwatch and
// the time readout stay hidden until the server accepts the answer, and a forgotten efficiency is
// recognised; free mode heats ice to steam, boils the water dry and refuses to melt copper in an
// aluminium pot.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'StoveLab2026pass';
const topic = { slug: `stove-${run}`, title: `Печь ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'stove'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Печь и нагреватель', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // 1 kg of water from 20 to 100 °C needs 336 000 J; an 1000 W kettle with η = 80 % gives
    // 800 W: τ = 420 s. Forgetting η gives 336 s.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '420',
      tolerance: { abs: 1 },
      unit: 'с',
      lab: {
        code: 'stove',
        values: { P: '1000', eta: '0.8', m: '1', t0: '20', tTarget: '100' },
        options: { heat: 'electric', content: 'water', target: 'temp' },
        ask: 'tau',
        tolerance: { abs: 1 },
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Электрочайник мощностью 1000 Вт с КПД 80 % нагревает 1 кг воды от 20 °C до 100 °C. Сколько секунд он работает?',
                solution: 'ηPτ = cm(t₂ − t₁)',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a kettle task opens with its heater, the time is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/stove\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('stove-content')).toHaveValue('water');
  await expect(page.getByTestId('stove-P')).toHaveValue('1000');
  await expect(page.getByTestId('stove-eta')).toHaveValue('80');
  await expect(page.getByTestId('readout-tau')).toContainText('?');
  await expect(page.getByTestId('stove-time')).toContainText('?');

  await page.getByTestId('lab-answer').fill('336');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('КПД не учтён');
  await expect(page.getByTestId('readout-tau')).toContainText('?');

  await page.getByTestId('lab-answer').fill('420');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-tau')).toContainText('7');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('etaIgnored');
  } finally {
    await sql.end();
  }
});

test('free mode: ice to steam, boiling dry, copper in an aluminium pot', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/stove');
  await expect(page.getByTestId('stove-scene')).toBeVisible();
  // 0,5 kg of ice at −20 °C in a 0,3 kg aluminium pot, 1000 W for 20 min: the water boils.
  await expect(page.getByTestId('readout-tEnd')).toContainText('100');
  await expect(page.getByTestId('stove-stages')).toContainText('плавление');
  await expect(page.getByTestId('stove-stages')).toContainText('кипение');

  await page.getByTestId('stove-time-in').fill('30');
  await page.getByTestId('stove-time-in').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('выкипела вся');

  await page.getByTestId('stove-content').selectOption('copper');
  await page.getByTestId('stove-target').selectOption('melt');
  await expect(page.getByTestId('lab-issues')).toContainText('сосуд расплавится раньше');
});
