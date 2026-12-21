import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, hydrated, signIn } from './staff';

// Ф-18 «Пружинный маятник» (ADR-0017): a task «m and k → period» opens with the load on the
// spring; the period, the stopwatch and the graphs stay hidden until the server accepts the answer,
// and a lost 2π is recognised. Free mode: period and largest speed, a vertical spring (equilibrium
// lower by mg/k, the same period), two springs in parallel, dry friction that stops the load, a
// push that ruins the spring, dragging the load.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'OscLab2026pass';
const topic = { slug: `oscillator-${run}`, title: `Пружинный маятник ${run}` };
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
    >`select id from public.labs where code = 'spring-oscillator'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Колебания груза на пружине', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // T = 2π√(0,4 / 40) = 0,2π ≈ 0,628 s.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '0.628',
      tolerance: { abs: 0.005 },
      unit: 'с',
      lab: { code: 'spring-oscillator', values: { m: '0.4', k: '40' }, ask: 'T' },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Груз массой 0,4 кг колеблется на пружине жёсткостью 40 Н/м. Найдите период.',
                solution: 'T = 2π√(m/k) = 2π · 0,1 ≈ 0,628 с.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about the period opens with the load on the spring, the period is hidden', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/spring-oscillator\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('osc-scene')).toHaveAttribute('data-orient', 'horizontal');
  await expect(page.getByTestId('osc-m')).toHaveValue('0,4');
  await expect(page.getByTestId('osc-k')).toHaveValue('40');
  await expect(page.getByTestId('readout-T')).toContainText('?');
  await expect(page.getByTestId('readout-omega')).toContainText('?');
  await expect(page.getByTestId('osc-time')).toContainText('?');
  await expect(page.getByTestId('osc-charts')).toHaveCount(0);

  const answer = page.getByTestId('lab-answer');
  await hydrated(answer);
  await answer.fill('0.1');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('потерян множитель 2π');
  await expect(page.getByTestId('readout-T')).toContainText('?');

  await answer.fill('0.628');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-T')).toContainText('0,628 с');
  await expect(page.getByTestId('osc-charts')).toBeVisible();

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('oscNoTwoPi');
  } finally {
    await sql.end();
  }
});

test('free mode: vertical spring, two springs, friction, a ruined spring, dragging', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/spring-oscillator');
  const scene = page.getByTestId('osc-scene');
  await expect(scene).toBeVisible();
  const setField = async (id: string, value: string) => {
    await page.getByTestId(id).fill(value);
    await page.getByTestId(id).press('Tab');
  };
  await hydrated(page.getByTestId('osc-x0'));
  // 0,5 kg on 50 N/m pulled by 5 cm: T = 0,2π s, v_max = Aω = 0,5 m/s.
  await expect(page.getByTestId('readout-T')).toContainText('0,628 с');
  await expect(page.getByTestId('readout-vmax')).toContainText('0,5 м/с');
  await expect(page.getByTestId('osc-charts')).toBeVisible();

  // Dragging the load to the right pulls the spring further: x₀ grows.
  await page.getByTestId('osc-load').scrollIntoViewIfNeeded();
  const box = (await page.getByTestId('osc-load').locator('rect').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => Number((await page.getByTestId('osc-x0').inputValue()).replace(',', '.')))
    .toBeGreaterThan(5);
  await setField('osc-x0', '5');

  // A vertical spring: the load hangs 10 cm lower, the period is the same.
  await page.getByTestId('osc-orient').selectOption('vertical');
  await expect(scene).toHaveAttribute('data-orient', 'vertical');
  await expect(page.getByTestId('readout-dl0')).toContainText('0,1 м');
  await expect(page.getByTestId('readout-T')).toContainText('0,628 с');
  await expect(page.getByTestId('lab-issues')).toContainText('груз висит ниже');
  await page.getByTestId('osc-orient').selectOption('horizontal');

  // Two springs of 50 N/m in parallel: k = 100 N/m, T = 2π√0,005 ≈ 0,444 s.
  await page.getByTestId('osc-connect').selectOption('parallel');
  await expect(page.getByTestId('readout-keff')).toContainText('100 Н/м');
  await expect(page.getByTestId('readout-T')).toContainText('0,444 с');
  await page.getByTestId('osc-connect').selectOption('single');

  // Friction μ = 0,1: μmg/k = 1 cm, the swing shrinks by 4 cm a period; from 5,5 cm the load
  // stops after 5,5 → −3,5 → 1,5 → −0,5 cm.
  await setField('osc-x0', '5.5');
  await setField('osc-mu', '0.1');
  await expect(page.getByTestId('readout-dA')).toContainText('0,04 м');
  await expect(page.getByTestId('lab-issues')).toContainText('трение остановило груз');
  await expect(page.getByTestId('readout-tStop')).toContainText('0,94 с');
  await setField('osc-mu', '0');

  // A push of 5 m/s: the stretch would reach 50 cm, beyond the elastic limit of 15 cm.
  await setField('osc-v0', '5');
  await expect(scene).toHaveAttribute('data-state', 'ruined');
  await expect(page.getByTestId('lab-issues')).toContainText('пружина испорчена');
});
