import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-23 «Калориметр» (ADR-0017): a task with ice opens with its bodies; the thermometer, the
// curves and the «ice remains» note stay hidden until the server accepts the answer; free mode
// mixes water with copper and refuses ice above 0 °C and molten metal.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'CalorimeterLab2026pass';
const topic = { slug: `calorimeter-${run}`, title: `Калориметр ${run}` };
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
    const [lab] = await sql<
      { id: string }[]
    >`select id from public.labs where code = 'calorimeter'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Калориметр: тепловой баланс', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // 0,2 kg of water at 20 °C gives 16 800 J, melting 0,05 kg of ice needs 17 000 J:
    // not all ice melts, t = 0 °C. Forgetting λ gives 16 °C.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '0',
      tolerance: { abs: 0.1 },
      unit: '°C',
      lab: {
        code: 'calorimeter',
        values: { m1: '0.2', t1: '20', m2: '0.05', t2: '0' },
        options: { kind1: 'water', kind2: 'ice' },
        ask: 'tFinal',
        tolerance: { abs: 0.1 },
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'В 200 г воды при 20 °C бросили 50 г льда при 0 °C. Найдите конечную температуру.',
                solution: 'Q_отд = Q_пол',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('an ice task opens with its bodies, the temperature is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/calorimeter\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('cal-kind-1')).toHaveValue('water');
  await expect(page.getByTestId('cal-kind-2')).toHaveValue('ice');
  await expect(page.getByTestId('cal-m-2')).toHaveValue('0,05');
  await expect(page.getByTestId('readout-tFinal')).toContainText('?');
  await expect(page.getByTestId('cal-thermometer')).toContainText('?');
  // The note «растаял не весь лёд … при 0 °C» would give the answer away.
  await expect(page.getByTestId('kit-lab')).not.toContainText('растаял не весь');

  await page.getByTestId('lab-answer').fill('16');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('λm');
  await expect(page.getByTestId('readout-tFinal')).toContainText('?');

  await page.getByTestId('lab-answer').fill('0');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-tFinal')).toContainText('0');
  await expect(page.getByTestId('lab-issues')).toContainText('растаял не весь');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('meltIgnored');
  } finally {
    await sql.end();
  }
});

test('free mode: water and copper, ice above 0 °C, molten metal', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/calorimeter');
  await expect(page.getByTestId('cal-scene')).toBeVisible();
  // 0,2 kg of water at 20 °C and 0,1 kg of copper at 100 °C: t = 20 800 / 880 ≈ 23,64 °C.
  await expect(page.getByTestId('readout-tFinal')).toContainText('23,64');
  await expect(page.getByTestId('cal-heat')).toBeVisible();

  await page.getByTestId('cal-add').click();
  await page.getByTestId('cal-kind-3').selectOption('ice');
  await page.getByTestId('cal-t-3').fill('5');
  await page.getByTestId('cal-t-3').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('лёд при 5 °C');
  await page.getByTestId('cal-remove-3').click();

  await page.getByTestId('cal-t-2').fill('1200');
  await page.getByTestId('cal-t-2').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('расплавлен');
});
