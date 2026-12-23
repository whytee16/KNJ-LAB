import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// Ф-22 «Первый закон термодинамики» (ADR-0017): a task about the heat of an isobaric expansion
// shows the p–V diagram and the data; Q stays hidden until the server accepts the answer, and ΔU
// instead of Q is recognised as a mistake. An engine better than Carnot is impossible. Free mode:
// the processes, the balance Q = ΔU + A, the cycle, the machines.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'ThermoLab2026pass';
const topic = { slug: `first-law-${run}`, title: `Первый закон термодинамики ${run}` };
const sssTopic = { slug: `engines-${run}`, title: `Тепловые двигатели ${run}` };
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
  const sssId = await createPublishedTopic(sssTopic.slug, sssTopic.title);
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  const insert = async (at: string, spec: object, statement: string) => {
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${at}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({ statement, solution: 'Решение.' })})`;
  };
  try {
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'thermo'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Первый закон термодинамики', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // p = 200 kPa, 1 → 3 L, a monatomic gas: A = 400 J, ΔU = 600 J, Q = 1000 J.
    await insert(
      topicId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '1000',
        tolerance: { rel: 0.005 },
        lab: {
          code: 'thermo',
          values: { p1: '200', V1: '1', V2: '3' },
          options: { scene: 'process', kind: 'isobaric' },
          ask: 'Q',
        },
      },
      'Одноатомный газ при давлении 200 кПа изобарно расширился от 1 до 3 л. Какое количество теплоты получил газ?',
    );
    // Q₁ = 100, Q₂ = 30: 70 % between 400 K and 300 K (Carnot 25 %).
    await insert(
      sssId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '70',
        tolerance: { rel: 0.005 },
        lab: {
          code: 'thermo',
          values: { Q1: '100', Q2: '30', Th: '400', Tc: '300' },
          options: { scene: 'engine', machine: 'engine' },
          ask: 'eta',
        },
      },
      'Изобретатель утверждает, что его двигатель между 400 K и 300 K получает 100 Дж и отдаёт 30 Дж. Найдите КПД.',
    );
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

/** The value of a readout card (its second line, under the label). */
let val: (id: string) => ReturnType<Page['getByTestId']>;

async function openFromTrainer(page: Page, slug: string) {
  await page.goto(`/ru/app/trainer/${slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/thermo\?task=[0-9a-f-]{36}$/);
  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
}

test('a task about the heat: the diagram and the data, Q hidden until it is right; too good an engine', async ({
  browser,
}) => {
  const page = await newPage(browser);
  val = (id) => page.getByTestId(id).locator('div').nth(1);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await openFromTrainer(page, topic.slug);
  await expect(page.getByTestId('thermo-scene-process')).toHaveCount(0);
  await expect(page.getByTestId('thermo-kind-isobaric')).toHaveCount(0);
  await expect(val('thermo-given-p1')).toHaveText('200');
  await expect(val('thermo-given-V2')).toHaveText('3');
  await expect(page.getByTestId('thermo-pv')).toBeVisible();
  await expect(val('readout-Q')).toHaveText('?');
  await expect(val('readout-dU')).toHaveText('?');
  await expect(page.getByTestId('thermo-bar-Q')).toHaveText('?');

  await page.getByTestId('lab-answer').fill('600');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('Найдено ΔU');
  await expect(val('readout-Q')).toHaveText('?');

  await page.getByTestId('lab-answer').fill('1000');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(val('readout-Q')).toHaveText('1000');
  await expect(val('readout-A')).toHaveText('400');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('thermoQasU');
  } finally {
    await sql.end();
  }

  await openFromTrainer(page, sssTopic.slug);
  await expect(page.getByTestId('lab-issues')).toContainText('второй закон термодинамики');
  await expect(page.getByTestId('thermo-flows')).toBeVisible();
});

test('free mode: processes, the balance, the cycle, the machines', async ({ browser }) => {
  const page = await newPage(browser);
  val = (id) => page.getByTestId(id).locator('div').nth(1);
  await page.goto('/ru/labs/thermo');
  await expect(page.getByTestId('thermo-pv')).toBeVisible();

  await page.getByTestId('thermo-preset-isobaric').click();
  await expect(page.getByTestId('thermo-preset-isobaric')).toHaveAttribute('aria-pressed', 'true');
  await expect(val('readout-A')).toHaveText('400');
  await expect(val('readout-dU')).toHaveText('600');
  await expect(page.getByTestId('thermo-bar-Q')).toHaveText('1000');
  // A diatomic gas: ΔU = 5/2 pΔV.
  await page.getByTestId('thermo-i-5').click();
  await expect(val('readout-dU')).toHaveText('1000');

  // An isochore needs its own end: the volume does not count.
  await page.getByTestId('thermo-i-3').click();
  await page.getByTestId('thermo-kind-isochoric').click();
  await expect(page.getByTestId('lab-issues')).toContainText('не задан конец процесса');
  await page.getByTestId('thermo-p2').fill('300');
  await page.getByTestId('thermo-p2').press('Tab');
  await expect(val('readout-A')).toHaveText('0');
  await expect(val('readout-Q')).toHaveText('150');

  await page.getByTestId('thermo-preset-adiabatic').click();
  await expect(val('readout-T2')).toContainText('380');

  await page.getByTestId('thermo-scene-cycle').click();
  await page.getByTestId('thermo-preset-rect').click();
  await expect(val('readout-Acycle')).toHaveText('100');
  await expect(page.getByTestId('readout-Q12')).toHaveText('150');
  await expect(val('readout-etaCarnot')).toHaveText('75');

  await page.getByTestId('thermo-scene-engine').click();
  await page.getByTestId('thermo-preset-impossible').click();
  await expect(page.getByTestId('lab-issues')).toContainText('второй закон термодинамики');
  await page.getByTestId('thermo-preset-fridge').click();
  await expect(val('readout-Q1')).toHaveText('2500');
  await page.getByTestId('thermo-preset-carnot').click();
  await expect(val('readout-W')).toHaveText('80');
  await expect(val('readout-etaMax')).toHaveText('40');
});
