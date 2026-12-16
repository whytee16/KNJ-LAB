import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// М-06 «Производная и касательная» (ADR-0017, ADR-0019): a task about f′(0) of sin 3x opens with the
// graph; the formula of f′ and the tangent stay hidden until the server accepts the answer, and
// cos 3x without the inner factor is recognised as the chain-rule slip. Free mode: f′ and f″,
// tangent and secant (Δx → 0), the sign table, extrema, the corner of |x|, a point outside the
// domain, motion, dragging the point.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'DerivLab2026pass';
const topic = { slug: `derivative-${run}`, title: `Производная ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'derivative'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Производная и касательная', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // (sin 3x)′ at 0 is 3; «1» is cos 3x without the inner factor 3.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '3',
      tolerance: { abs: 0.01 },
      lab: {
        code: 'derivative',
        values: { pk: '3', x0: '0' },
        options: { f: 'sin(pk*x)' },
        ask: 'd',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement: 'Найдите f′(0), если f(x) = sin 3x.',
                solution: 'f′(x) = 3cos 3x, f′(0) = 3.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about f′(0) opens with the graph, f′ and the tangent are hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/derivative\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('deriv-f')).toContainText('\\sin(3x)');
  await expect(page.getByTestId('deriv-d1')).toHaveText('?');
  await expect(page.getByTestId('readout-d')).toContainText('?');
  await expect(page.getByTestId('readout-tangent')).toContainText('?');
  await expect(page.getByTestId('deriv-tangent')).toHaveCount(0);
  await expect(page.getByTestId('deriv-curve')).toBeVisible();

  await page.getByTestId('lab-answer').fill('1');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('внутренней функции');
  await expect(page.getByTestId('deriv-d1')).toHaveText('?');

  await page.getByTestId('lab-answer').fill('3');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('deriv-d1')).toContainText('3\\cos(3x)');
  await expect(page.getByTestId('deriv-tangent')).toHaveCount(1);

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('derivChain');
  } finally {
    await sql.end();
  }
});

test('free mode: f′, tangent, secant Δx → 0, signs, extrema, |x|, domain, motion, the point', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/derivative');
  await expect(page.getByTestId('deriv-plane')).toBeVisible();
  // f(x) = x³ − 3x at x₀ = 2: f = 2, f′ = 9, f″ = 12, tangent y = 9x − 16.
  await expect(page.getByTestId('deriv-d1')).toContainText('3x^{2} - 3');
  await expect(page.getByTestId('deriv-d2')).toContainText('6x');
  await expect(page.getByTestId('readout-y')).toContainText('2');
  await expect(page.getByTestId('readout-d')).toContainText('9');
  await expect(page.getByTestId('readout-d2')).toContainText('12');
  await expect(page.getByTestId('readout-tangent')).toContainText('y = 9x − 16');
  await expect(page.getByTestId('readout-nStat')).toContainText('2');
  await expect(page.getByTestId('readout-max')).toContainText('x = −1; f = 2');
  await expect(page.getByTestId('readout-min')).toContainText('x = 1; f = −2');
  await expect(page.getByTestId('readout-segMax')).toContainText('18');
  await expect(page.getByTestId('deriv-signs')).toContainText('↗');
  await expect(page.getByTestId('deriv-signs')).toContainText('↘');
  await expect(page.getByTestId('deriv-tangent')).toHaveCount(1);
  await expect(page.getByTestId('deriv-d1-curve')).toHaveCount(1);
  await expect(page.getByText('по правилам дифференцирования')).toBeAttached();

  const setField = async (id: string, value: string) => {
    await page.getByTestId(id).fill(value);
    await page.getByTestId(id).press('Tab');
  };
  // x² at 1: the secant slope tends to f′(1) = 2 as Δx → 0.
  await page.getByTestId('deriv-lib-x^2').click();
  await setField('deriv-x0', '1');
  await expect(page.getByTestId('readout-sec')).toContainText('3');
  await page.getByTestId('deriv-shrink').click();
  await expect(page.getByTestId('readout-sec')).toContainText('2,01');
  await expect(page.getByTestId('readout-d')).toContainText('2');

  // |x| at 0: no tangent, two half-tangents with slopes −1 and 1.
  await page.getByTestId('deriv-lib-|x|').click();
  await setField('deriv-x0', '0');
  await expect(page.getByTestId('lab-issues')).toContainText('касательной нет');
  await expect(page.getByTestId('deriv-half-tangents')).toHaveCount(1);
  await expect(page.getByTestId('deriv-tangent')).toHaveCount(0);
  await expect(page.getByTestId('readout-d')).toContainText('—');

  // √x at −1: outside the domain.
  await page.getByTestId('deriv-lib-sqrt(x)').click();
  await setField('deriv-x0', '-1');
  await expect(page.getByTestId('lab-issues')).toContainText('не входит в область определения');
  await expect(page.getByTestId('deriv-outside')).toHaveCount(1);

  // Motion: x(t) = t², v = 2t.
  await page.getByTestId('deriv-lib-x^2').click();
  await setField('deriv-x0', '3');
  await page.getByTestId('deriv-motion').check();
  await expect(page.getByTestId('readout-d')).toContainText('6');
  await expect(page.getByText('Скорость v(t₀)')).toBeVisible();

  // A bad formula blocks.
  await page.getByTestId('deriv-expr').fill('x^^2');
  await expect(page.getByTestId('lab-issues')).toContainText('не удалось прочитать');
  await page.getByTestId('deriv-expr').fill('x^2');

  // Drag the point P along the graph: x₀ changes.
  await setField('deriv-x0', '1');
  const point = page.getByTestId('deriv-point');
  await point.scrollIntoViewIfNeeded();
  const box = (await point.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('deriv-x0')).not.toHaveValue('1');
});
