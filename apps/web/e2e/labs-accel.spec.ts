import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { checkWidths } from './page-checks';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-02 «Равноускоренное движение» (ADR-0017): a braking task opens with its car; the tape and the
// braking distance stay hidden until the server accepts the answer, and a lost half is recognised;
// free mode stops before the stop line, turns back with constant acceleration and crashes.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'AccelLab2026pass';
const topic = { slug: `accel-${run}`, title: `Разгон ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'accel'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Равноускоренное движение', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // 20 m/s, braking at 5 m/s²: s = 400 / 10 = 40 m. Forgetting the half gives 80 m.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '40',
      tolerance: { abs: 0.1 },
      unit: 'м',
      lab: { code: 'accel', values: { v0: '20', a: '-5' }, options: {}, ask: 'brakeDist' },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Автомобиль едет со скоростью 20 м/с и тормозит с ускорением 5 м/с². Найдите тормозной путь.',
                solution: 's = v₀²/(2a)',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a braking task opens with its car, the distance is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/accel\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('accel-v0-0')).toHaveValue('20');
  await expect(page.getByTestId('accel-a-0')).toHaveValue('-5');
  await expect(page.getByTestId('readout-brakeDist')).toContainText('?');
  await expect(page.getByTestId('accel-tape')).toContainText('?');
  // The path equals the braking distance here (the car stops): it is hidden too (`concealer`).
  await expect(page.getByTestId('readout-path')).toContainText('?');
  // The note «остановилось через 4 с, пройдя 40 м» would give the answer away.
  await expect(page.getByTestId('kit-lab')).not.toContainText('пройдя');

  await page.getByTestId('lab-answer').fill('80');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('половина');
  await expect(page.getByTestId('readout-brakeDist')).toContainText('?');

  await page.getByTestId('lab-answer').fill('40');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-brakeDist')).toContainText('40');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('noHalf');
  } finally {
    await sql.end();
  }
});

test('free mode: the stop line, a turn back, a crash', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/accel');
  await expect(page.getByTestId('kit-lab')).toBeVisible();
  await checkWidths(page);
  await expect(page.getByTestId('accel-road')).toBeVisible();
  // 20 m/s braking at 4 m/s²: it stops after 5 s and 50 m, 10 m before the line at 60 m.
  await expect(page.getByTestId('readout-brakeDist')).toContainText('50');
  await expect(page.getByTestId('lab-issues')).toContainText('за 10 м до стоп-линии');

  await page.getByTestId('accel-mode').selectOption('const');
  await expect(page.getByTestId('lab-issues')).toContainText('поехало обратно');

  await page.getByTestId('accel-mode').selectOption('brake');
  await page.getByTestId('accel-obstacle-in').fill('42');
  await page.getByTestId('accel-obstacle-in').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('столкновение');
});
