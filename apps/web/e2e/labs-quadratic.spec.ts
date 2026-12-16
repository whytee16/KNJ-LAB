import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// М-03 «Квадратичная функция и квадратные уравнения» (ADR-0017, ADR-0019): a task about the larger
// root of x² − 5x + 6 = 0 opens with the parabola; the roots stay hidden until the server accepts
// the answer, and the smaller root is recognised as a mistake. Free mode: three forms, D, Vieta,
// no roots, one root, roots with √, a = 0, dragging the vertex.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'QuadLab2026pass';
const topic = { slug: `quadratic-${run}`, title: `Квадратные уравнения ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'quadratic'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Квадратичная функция и квадратные уравнения', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // x² − 5x + 6 = 0: the larger root is 3; the smaller one, 2, is the classic slip.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '3',
      tolerance: { abs: 0.01 },
      lab: { code: 'quadratic', values: { b: '-5', c: '6' }, ask: 'x2' },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement: 'Решите уравнение x² − 5x + 6 = 0. Укажите больший корень.',
                solution: 'D = 1, x = (5 ± 1)/2: 2 и 3.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about the larger root opens with the parabola, the roots are hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/quadratic\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('quad-general')).toContainText('x^2 - 5x + 6');
  await expect(page.getByTestId('quad-factored')).toContainText('?');
  await expect(page.getByTestId('readout-roots')).toContainText('?');
  await expect(page.getByTestId('readout-D')).toContainText('?');
  await expect(page.getByTestId('quad-root')).toHaveCount(0);

  await page.getByTestId('lab-answer').fill('2');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('другой корень');
  await expect(page.getByTestId('readout-roots')).toContainText('?');

  await page.getByTestId('lab-answer').fill('3');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('quad-factored')).toContainText('(x - 2)(x - 3)');
  await expect(page.getByTestId('quad-root')).toHaveCount(2);

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('quadWhichRoot');
  } finally {
    await sql.end();
  }
});

test('free mode: three forms, D and Vieta, no roots, one root, √, a = 0, the vertex', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/quadratic');
  await expect(page.getByTestId('quad-plane')).toBeVisible();
  // y = x² − 2x − 3 = (x − 1)² − 4 = (x + 1)(x − 3).
  await expect(page.getByTestId('quad-vertex')).toContainText('(x - 1)^2 - 4');
  await expect(page.getByTestId('quad-factored')).toContainText('(x + 1)(x - 3)');
  await expect(page.getByTestId('readout-D')).toContainText('16');
  await expect(page.getByTestId('readout-nRoots')).toContainText('2');
  await expect(page.getByTestId('readout-sum')).toContainText('2');
  await expect(page.getByTestId('readout-prod')).toContainText('−3');
  await expect(page.getByTestId('readout-vertex')).toContainText('(1; −4)');
  await expect(page.getByTestId('readout-ext')).toContainText('−4');
  await expect(page.getByTestId('quad-root')).toHaveCount(2);
  await expect(page.getByText('Корни ищем среди действительных чисел')).toBeAttached();

  const setField = async (id: string, value: string) => {
    await page.getByTestId(id).fill(value);
    await page.getByTestId(id).press('Tab');
  };
  // c = 4: D < 0, the parabola does not reach the x-axis.
  await setField('quad-c', '4');
  await expect(page.getByTestId('readout-nRoots')).toContainText('0');
  await expect(page.getByTestId('quad-no-roots')).toContainText('не пересекает ось x');
  await expect(page.getByTestId('lab-issues')).toContainText('действительных корней нет');
  await expect(page.getByTestId('quad-factored')).toContainText('не раскладывается');
  await expect(page.getByTestId('quad-root')).toHaveCount(0);

  // c = 1: the roots merge.
  await setField('quad-c', '1');
  await expect(page.getByTestId('readout-D')).toContainText('0');
  await expect(page.getByTestId('readout-nRoots')).toContainText('1');
  await expect(page.getByTestId('quad-factored')).toContainText('(x - 1)^2');

  // c = −1: roots with a square root, exactly.
  await setField('quad-c', '-1');
  await expect(page.getByTestId('readout-roots')).toContainText('1 - \\sqrt{2}');
  await expect(page.getByTestId('readout-roots')).toContainText('1 + \\sqrt{2}');

  // a = 0 is a linear equation.
  await setField('quad-a', '0');
  await expect(page.getByTestId('lab-issues')).toContainText('линейное уравнение');
  await setField('quad-a', '1');

  // Drag the vertex: a stays, b and c follow.
  const handle = page.getByTestId('quad-vertex-handle');
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 - 60, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('quad-a')).toHaveValue('1');
  await expect(page.getByTestId('quad-b')).not.toHaveValue('-2');
});
