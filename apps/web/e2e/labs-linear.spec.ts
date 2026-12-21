import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// М-02 «Линейная функция и системы уравнений» (ADR-0017, ADR-0019): a task about x of the system
// 2x + 3y = 7, 3x − y = 5 opens with both lines; the solution stays hidden until the server accepts
// the answer, and y instead of x is recognised as a mistake. Free mode: k, b, zero, exact fractions
// by Cramer, parallel and coincident lines, a line through two points, a system of inequalities.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'LinLab2026pass';
const topic = { slug: `linear-systems-${run}`, title: `Системы линейных уравнений ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'linear'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Линейная функция и системы уравнений', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // 2x + 3y = 7, 3x − y = 5: x = 2, y = 1; answering y (1) is the classic slip.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '2',
      tolerance: { abs: 0.01 },
      lab: {
        code: 'linear',
        values: { A1: '2', B1: '3', C1: '7', A2: '3', B2: '-1', C2: '5' },
        ask: 'x',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement: 'Решите систему 2x + 3y = 7, 3x − y = 5. Найдите x.',
                solution: 'y = 3x − 5, 2x + 9x − 15 = 7, x = 2.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about x of the system opens with both lines, the solution is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/linear\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('lin-eq1')).toContainText('2x + 3y = 7');
  await expect(page.getByTestId('lin-eq2')).toContainText('3x - y = 5');
  await expect(page.getByTestId('readout-solution')).toContainText('?');
  await expect(page.getByTestId('readout-det')).toContainText('?');
  await expect(page.getByTestId('lin-solution')).toHaveCount(0);
  await expect(page.getByTestId('lin-setup-cross')).toHaveCount(0);

  await page.getByTestId('lab-answer').fill('1');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('Перепутаны x и y');
  await expect(page.getByTestId('readout-solution')).toContainText('?');

  await page.getByTestId('lab-answer').fill('2');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-solution')).toContainText('(2; 1)');
  await expect(page.getByTestId('lin-solution')).toHaveCount(1);

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('linSwapXY');
  } finally {
    await sql.end();
  }
});

test('free mode: k and b, exact fractions, parallel, coincident, two points, inequalities', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/linear');
  await expect(page.getByTestId('lin-plane')).toBeVisible();
  // y = 2x − 1 and y = −x + 5 meet at (2; 3).
  await expect(page.getByTestId('lin-eq1')).toContainText('y = 2x - 1');
  await expect(page.getByTestId('readout-solution')).toContainText('(2; 3)');
  await expect(page.getByTestId('readout-nSol')).toContainText('1');
  await expect(page.getByTestId('readout-k1')).toContainText('2');
  await expect(page.getByTestId('readout-b1')).toContainText('−1');
  await expect(page.getByTestId('readout-zero1')).toContainText('0,5');
  await expect(page.getByTestId('lin-solution')).toHaveCount(1);
  await expect(page.getByText('Решение ищем точно, в обыкновенных дробях')).toBeAttached();

  const setField = async (id: string, value: string) => {
    await page.getByTestId(id).fill(value);
    await page.getByTestId(id).press('Tab');
  };
  // 2x + 3y = 8, 3x − y = 5: Δ = −11, x = 23/11 exactly.
  await page.getByTestId('lin-setup-cross').click();
  await expect(page.getByTestId('readout-solution')).toContainText('(2; 1)');
  await setField('lin-C1', '8');
  await expect(page.getByTestId('readout-solution')).toContainText('23/11');
  await expect(page.getByTestId('readout-det')).toContainText('−11');

  // Parallel lines: no point of intersection, no solutions.
  await page.getByTestId('lin-setup-parallel').click();
  await expect(page.getByTestId('lin-plane')).toHaveAttribute('data-relation', 'parallel');
  await expect(page.getByTestId('lin-no-point')).toContainText('решений нет');
  await expect(page.getByTestId('lab-issues')).toContainText('Прямые параллельны');
  await expect(page.getByTestId('readout-nSol')).toContainText('0');
  await expect(page.getByTestId('lin-solution')).toHaveCount(0);

  // Coincident lines: infinitely many.
  await page.getByTestId('lin-setup-same').click();
  await expect(page.getByTestId('readout-nSol')).toContainText('∞');
  await expect(page.getByTestId('lab-issues')).toContainText('бесконечно много');

  // Line 1 through two points: the same line, k and b are recomputed from the points.
  await page.getByTestId('lin-setup-parallel').click();
  await page.getByTestId('lin-mode1').selectOption('points');
  await expect(page.getByTestId('lin-p1')).toBeVisible();
  await expect(page.getByTestId('readout-k1')).toContainText('2');
  await setField('lin-y21', '5');
  await expect(page.getByTestId('readout-k1')).toContainText('4');
  await expect(page.getByTestId('lin-eq1')).toContainText('y = 4x + 1');

  // A system of inequalities: the region and the test point Q.
  await page.getByTestId('lin-setup-region').click();
  await expect(page.getByTestId('lin-region')).toBeVisible();
  await expect(page.getByTestId('readout-inQ')).toContainText('лежит в области');
  await setField('lin-qy', '5');
  await expect(page.getByTestId('readout-inQ')).toContainText('не лежит');
});
