import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { checkWidths } from './page-checks';
import { createFamily, createPublishedTopic, signIn } from './staff';

// «Работа, энергия, мощность» (ADR-0017): a task about the speed of a falling stone shows the path
// and the data; v stays hidden until the server accepts the answer, and v² instead of v is recognised
// as a mistake. A measured speed above the possible one is impossible. Free mode: the energy bar,
// friction on a slope, a pendulum, the work of a force at an angle, braking.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'EnergyLab2026pass';
const topic = {
  slug: `energy-lab-${run}`,
  title: `Механическая работа и энергия: закон сохранения энергии ${run}`,
};
const sssTopic = { slug: `energy-miss-${run}`, title: `Энергия 2 ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'energy'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Работа, энергия, мощность', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // A long topic title: its link under the lab has to wrap on a phone.
    await sql`insert into public.lab_topics (lab_id, topic_id) values (${lab!.id}, ${topicId})`;
    // A stone falls from 20 m: v = 20 m/s.
    await insert(
      topicId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '20',
        tolerance: { rel: 0.005 },
        lab: {
          code: 'energy',
          values: { m: '2', h0: '20', v0: '0', h1: '0' },
          options: { scene: 'energy', path: 'throw' },
          ask: 'v1',
        },
      },
      'Камень массой 2 кг падает с высоты 20 м. Найдите его скорость у земли (g = 10 Н/кг).',
    );
    // From 5 m the stone cannot reach 20 m/s.
    await insert(
      sssId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '1',
        tolerance: { rel: 0.005 },
        lab: {
          code: 'energy',
          values: { m: '1', h0: '5', v0: '0', h1: '0', vReal: '20' },
          options: { scene: 'energy', path: 'throw' },
          ask: 'loss',
        },
      },
      'Мяч падает с высоты 5 м и у земли имеет скорость 20 м/с. Сколько энергии ушло на сопротивление?',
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
  expect(href).toMatch(/^\/ru\/labs\/energy\?task=[0-9a-f-]{36}$/);
  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
}

test('a task about a falling stone: the path and the data, v hidden until it is right; too fast a ball', async ({
  browser,
}) => {
  const page = await newPage(browser);
  val = (id) => page.getByTestId(id).locator('div').nth(1);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await openFromTrainer(page, topic.slug);
  await expect(page.getByTestId('energy-scene-energy')).toHaveCount(0);
  await expect(page.getByTestId('energy-path-slope')).toHaveCount(0);
  await expect(val('energy-given-h0')).toHaveText('20');
  await expect(page.getByTestId('energy-path')).toBeVisible();
  await expect(val('readout-v1')).toHaveText('?');
  await expect(page.getByTestId('energy-now-Ek')).toHaveText('?');

  await page.getByTestId('lab-answer').fill('400');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('корень');
  await expect(val('readout-v1')).toHaveText('?');

  await page.getByTestId('lab-answer').fill('20');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(val('readout-v1')).toHaveText('20');
  await expect(val('readout-E')).toHaveText('400');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('enSqrt');
  } finally {
    await sql.end();
  }

  await openFromTrainer(page, sssTopic.slug);
  await expect(page.getByTestId('lab-issues')).toContainText('энергия не берётся из ниоткуда');
});

test('free mode: the energy bar, a slope, a pendulum, a force at an angle, braking', async ({
  browser,
}) => {
  const page = await newPage(browser);
  val = (id) => page.getByTestId(id).locator('div').nth(1);
  await page.goto('/ru/labs/energy');
  await expect(page.getByTestId('kit-lab')).toBeVisible();
  await expect(page.getByRole('link', { name: topic.title })).toBeVisible();
  await checkWidths(page);
  await expect(page.getByTestId('energy-path')).toBeVisible();

  await page.getByTestId('energy-preset-fall').click();
  await expect(page.getByTestId('energy-preset-fall')).toHaveAttribute('aria-pressed', 'true');
  // At the end of the fall all the energy is kinetic.
  await expect(page.getByTestId('energy-now-Ek')).toHaveText('400');
  await expect(page.getByTestId('energy-now-Ep')).toHaveText('0');
  await expect(val('readout-v1')).toHaveText('20');
  await page.getByTestId('energy-g-98').click();
  await expect(val('readout-E')).toHaveText('392');

  await page.getByTestId('energy-preset-slope').click();
  await expect(val('readout-Afr')).toHaveText('−10');
  await expect(val('readout-sStop')).toHaveText('10');
  await page.getByTestId('energy-mu').fill('0.8');
  await page.getByTestId('energy-mu').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('трение слишком велико');

  await page.getByTestId('energy-preset-pendulum').click();
  await expect(val('readout-T')).toHaveText('15');

  await page.getByTestId('energy-scene-work').click();
  await page.getByTestId('energy-preset-angle').click();
  await expect(val('readout-A')).toHaveText('500');
  await page.getByTestId('energy-preset-crane').click();
  await expect(val('readout-t')).toHaveText('25');

  await page.getByTestId('energy-scene-brake').click();
  await page.getByTestId('energy-preset-car').click();
  await expect(val('readout-s')).toHaveText('40');
  await page.getByTestId('energy-v1').fill('40');
  await page.getByTestId('energy-v1').press('Tab');
  await expect(val('readout-s')).toHaveText('160');
});
