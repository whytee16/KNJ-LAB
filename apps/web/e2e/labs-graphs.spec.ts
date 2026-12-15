import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// М-01 «Графики функций и преобразования» (ADR-0017, ADR-0019): a task about the inverse of
// f(x) = 2x + 1 opens with the line drawn; f⁻¹(11) stays hidden until the server accepts it and
// the value of f itself is recognised as a mistake. Free mode: the default parabola, shifts,
// |f(x)|, a second curve and intersections, √x outside its domain, a bad formula, drawing.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'GraphsLab2026pass';
const topic = { slug: `graphs-${run}`, title: `Графики ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'graphs'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Графики функций и преобразования', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // f⁻¹(11) = 5 for f(x) = 2x + 1; f(11) = 23 is the classic slip.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '5',
      tolerance: { abs: 0.01 },
      lab: {
        code: 'graphs',
        values: { k: '2', b: '1', yq: '11' },
        options: { fam: 'lin' },
        ask: 'inv',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement: 'Найдите значение обратной функции к f(x) = 2x + 1 в точке 11.',
                solution: '2x + 1 = 11, x = 5.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about f⁻¹(11) opens with the line, the answer is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/graphs\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('graphs-formula-0')).toContainText('2x+1');
  await expect(page.getByTestId('graphs-yq')).toHaveValue('11');
  await expect(page.getByTestId('readout-inv')).toContainText('?');

  await page.getByTestId('lab-answer').fill('23');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('обратной функции');
  await expect(page.getByTestId('readout-inv')).toContainText('?');

  await page.getByTestId('lab-answer').fill('5');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-inv')).toContainText('5');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('graphInverseValue');
  } finally {
    await sql.end();
  }
});

test('free mode: parabola, |f(x)|, intersections, √x outside the domain, formula, drawing', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/graphs');
  await expect(page.getByTestId('graphs-plane')).toBeVisible();
  await expect(page.getByTestId('graphs-curve-0')).toBeAttached();
  // y = (x − 1)² − 2: f(1) = −2, zeros 1 ± √2, vertex (1; −2).
  await expect(page.getByTestId('readout-y')).toContainText('−2');
  await expect(page.getByTestId('readout-nZeros')).toContainText('2');
  await expect(page.getByTestId('readout-vertex')).toContainText('(1; −2)');
  await expect(page.getByTestId('readout-monotony')).toContainText('убывает на [−10; 1]');
  await expect(
    page.getByText('Нули, вершины и точки пересечения лаборатория находит'),
  ).toBeAttached();

  // |f(x)|: the part under the axis goes up, the least value becomes 0.
  await page.getByTestId('graphs-mod-0').selectOption('absOut');
  await expect(page.getByTestId('readout-yMin')).toContainText('0');
  await page.getByTestId('graphs-mod-0').selectOption('none');

  // y = x² and y = |x| + 2 meet at (−2; 4) and (2; 4).
  await page.getByTestId('graphs-a-0').fill('0');
  await page.getByTestId('graphs-a-0').press('Tab');
  await page.getByTestId('graphs-b-0').fill('0');
  await page.getByTestId('graphs-b-0').press('Tab');
  const row = page.getByTestId('graphs-row-1');
  await row.getByRole('checkbox').check();
  await page.getByTestId('graphs-fam-1').selectOption('abs');
  await page.getByTestId('graphs-b-1').fill('2');
  await page.getByTestId('graphs-b-1').press('Tab');
  await expect(page.getByTestId('readout-nInter')).toContainText('2');
  await expect(page.getByTestId('readout-inter')).toContainText('(−2; 4), (2; 4)');
  await expect(page.getByTestId('graphs-inter')).toHaveCount(2);

  // √x at x₀ = −4: the point is marked, not computed.
  await page.getByTestId('graphs-fam-0').selectOption('sqrt');
  await page.getByTestId('graphs-x0').fill('-4');
  await page.getByTestId('graphs-x0').press('Tab');
  await expect(page.getByTestId('graphs-point-undefined')).toContainText(
    'здесь функция не определена',
  );
  await expect(page.getByTestId('lab-issues')).toContainText('не определена');

  // The student's own formula; a broken one stops the lab.
  await page.getByTestId('graphs-fam-0').selectOption('expr');
  await page.getByTestId('graphs-expr-0').fill('2x +');
  await expect(page.getByTestId('lab-issues')).toContainText('не удалось прочитать');
  await page.getByTestId('graphs-expr-0').fill('x^2 - 2x - 3');
  await page.getByTestId('graphs-x0').fill('2');
  await page.getByTestId('graphs-x0').press('Tab');
  await expect(page.getByTestId('readout-y')).toContainText('−3');
  await expect(page.getByTestId('readout-zeros')).toContainText('−1; 3');

  // Draw it by hand, then lay the true graph over the drawing.
  await page.getByTestId('graphs-draw').click();
  await expect(page.getByTestId('graphs-curve-0')).toHaveCount(0);
  const plane = page.getByTestId('graphs-plane');
  await plane.scrollIntoViewIfNeeded();
  const box = (await plane.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.7, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('graphs-drawn')).toHaveCount(1);
  await page.getByTestId('graphs-overlay').click();
  await expect(page.getByTestId('graphs-curve-0')).toBeAttached();
  await expect(page.getByTestId('graphs-score')).toContainText('Совпадение');
});
