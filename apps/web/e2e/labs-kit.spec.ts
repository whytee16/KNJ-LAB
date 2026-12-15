import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Lab kit (ADR-0017), reference lab Ф-01 «Средняя скорость»: a trainer task opens in the lab with
// its numbers, the answer is checked on the server, the asked value stays hidden until it is right.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'LabKit2026pass';
const topic = { slug: `kit-${run}`, title: `Средняя скорость ${run}` };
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
    // The spec writes the lab's texts itself (imported AI drafts cannot be published unchecked).
    // The lab is a free demo here: access rules are covered by the labs spec.
    const [lab] = await sql<
      { id: string }[]
    >`select id from public.labs where code = 'average-speed'`;
    await sql`delete from public.lab_translations where lab_id = ${lab!.id}`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Средняя скорость', 'Цель', ${['Шаг']}, ${[]})`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // 12 km in 3 h, then 6 km in 2 h: v̄ = 18 / 5 = 3.6 km/h; the arithmetic mean of 4 and 3 is 3.5.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '(12 + 6) / (3 + 2)',
      tolerance: {},
      unit: 'км/ч',
      lab: {
        code: 'average-speed',
        values: { s1: '12', t1: '3', s2: '6', t2: '2' },
        options: { units: 'kmh', vehicle: 'walker' },
        ask: 'vAvg',
        unit: 'km/h',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Турист прошёл 12 км за 3 ч, а затем 6 км за 2 ч. Найдите среднюю скорость.',
                solution: 'v = 18 / 5 км/ч',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a trainer task opens in the lab with its numbers and is checked on the server', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const link = page.getByTestId('check-in-lab');
  await expect(link).toBeVisible();
  const href = (await link.getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/average-speed\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('lab-task')).toContainText('Турист прошёл 12 км');
  // The task's numbers are in the lab; the asked value is hidden.
  await expect(page.getByTestId('seg-0-s')).toHaveValue('12');
  await expect(page.getByTestId('seg-1-t')).toHaveValue('2');
  await expect(page.getByTestId('readout-vAvg')).toContainText('?');
  await expect(page.getByTestId('lab-explain-toggle')).toHaveCount(0);

  // The arithmetic mean of the speeds is recognised as a typical mistake.
  await page.getByTestId('lab-answer').fill('3,5');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('readout-vAvg')).toContainText('?');

  await page.getByTestId('lab-answer').fill('3,6');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-vAvg')).toContainText('3,6');
  await page.getByTestId('lab-explain-toggle').click();
  await expect(page.getByTestId('lab-explain')).toBeVisible();

  // Both checks are recorded for the student.
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('arithmeticMean');
  } finally {
    await sql.end();
  }
});

test('free mode: an impossible segment is refused, a stop lowers the average speed', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/average-speed');
  await expect(page.getByTestId('kit-lab')).toBeVisible();
  await expect(page.getByTestId('lab-mode-task')).toHaveCount(0);
  await expect(page.getByTestId('road')).toBeVisible();

  // s, v and t that disagree: the model says so instead of moving.
  const seg = page.getByTestId('segment-0');
  await expect(seg).toBeVisible();
  await page.getByTestId('seg-0-s').fill('100');
  await page.getByTestId('seg-0-v').fill('10');
  await page.getByTestId('seg-0-t').fill('5');
  await page.getByTestId('seg-0-t').press('Tab');
  await expect(page.getByTestId('lab-issues').locator('[role=alert]')).toHaveCount(1);
  await page.getByTestId('seg-0-t').fill('');
  await page.getByTestId('seg-0-t').press('Tab');
  await expect(page.getByTestId('lab-issues').locator('[role=alert]')).toHaveCount(0);
  const before = await page.getByTestId('readout-vAvg').innerText();
  await page.getByRole('button', { name: '+ остановка' }).click();
  await expect(page.getByTestId('readout-vAvg')).not.toHaveText(before);
});
