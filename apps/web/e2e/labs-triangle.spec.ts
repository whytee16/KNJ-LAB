import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// М-09 «Треугольник и тригонометрия» (ADR-0017): a task about sin A of the right triangle 3, 4, 5
// shows only the given sides; sin A stays hidden until the server accepts the answer, and cos A is
// recognised as a mistake. Two sides and an angle with sin > 1: no triangle. Free mode: the cases,
// two triangles, the impossible one, a story, the right triangle recomputed from the fields.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'TriLab2026pass';
const topic = { slug: `rt-trig-${run}`, title: `Синус острого угла ${run}` };
const sssTopic = { slug: `ssa-${run}`, title: `Решение треугольников ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'triangle'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Треугольник и тригонометрия', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // ∠C = 90°, a = 3, c = 5: sin A = 0.6; cos A = 0.8 is the classic slip.
    await insert(
      topicId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '0.6',
        tolerance: { abs: 0.005 },
        lab: {
          code: 'triangle',
          values: { a: '3', c: '5' },
          options: { right: true },
          ask: 'sinA',
        },
      },
      'В треугольнике ABC угол C прямой, BC = 3, AB = 5. Найдите sin A.',
    );
    // a = 2, ∠A = 60°, b = 5: sin B = 5·sin 60° / 2 > 1.
    await insert(
      sssId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '0',
        tolerance: { abs: 0.01 },
        lab: { code: 'triangle', values: { a: '2', A: '60', b: '5' }, ask: 'B' },
      },
      'В треугольнике a = 2, ∠A = 60°, b = 5. Найдите угол B.',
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
  expect(href).toMatch(/^\/ru\/labs\/triangle\?task=[0-9a-f-]{36}$/);
  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
}

test('a task about sin A: only the given sides are shown, sin A is hidden until it is right; sin > 1', async ({
  browser,
}) => {
  const page = await newPage(browser);
  val = (id) => page.getByTestId(id).locator('div').nth(1);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await openFromTrainer(page, topic.slug);
  await expect(page.getByTestId('tri-preset-sas')).toHaveCount(0);
  await expect(page.getByTestId('tri-given-a')).toContainText('3');
  await expect(page.getByTestId('tri-given-c')).toContainText('5');
  await expect(page.getByTestId('tri-right-C')).toHaveCount(0);
  await expect(page.getByTestId('readout-sinA')).toHaveText('?');
  await expect(page.getByTestId('readout-cosA')).toHaveText('?');
  await expect(val('readout-b')).toHaveText('?');
  await expect(page.getByTestId('tri-side-b')).toHaveText('b');

  await page.getByTestId('lab-answer').fill('0,8');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('Перепутаны синус и косинус');
  await expect(page.getByTestId('readout-sinA')).toHaveText('?');

  await page.getByTestId('lab-answer').fill('0,6');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-sinA')).toHaveText('0,6');
  await expect(val('readout-b')).toHaveText('4');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('triSinCos');
  } finally {
    await sql.end();
  }

  await openFromTrainer(page, sssTopic.slug);
  await expect(page.getByTestId('lab-issues')).toContainText('треугольник не строится');
  await expect(page.getByTestId('lab-issues')).toContainText('> 1');
  await expect(page.getByTestId('tri-none')).toBeVisible();
});

test('free mode: cases, two triangles, the impossible one, a story, fields', async ({
  browser,
}) => {
  const page = await newPage(browser);
  val = (id) => page.getByTestId(id).locator('div').nth(1);
  await page.goto('/ru/labs/triangle');
  await expect(page.getByTestId('tri-drawing')).toBeVisible();

  // b = 8, c = 3, ∠A = 60°: a = 7 by the law of cosines.
  await page.getByTestId('tri-preset-sas').click();
  await expect(page.getByTestId('tri-preset-sas')).toHaveAttribute('aria-pressed', 'true');
  await expect(val('readout-a')).toHaveText('7');
  await expect(page.getByText('a^2', { exact: false }).first()).toBeAttached();

  // a = 2, b = 3, ∠A = 30°: two triangles.
  await page.getByTestId('tri-preset-ssa').click();
  await expect(page.getByTestId('lab-issues')).toContainText('два разных треугольника');
  const b0 = await val('readout-B').innerText();
  await page.getByTestId('tri-variant-1').click();
  await expect(page.getByTestId('tri-drawing')).toHaveAttribute('data-variant', '1');
  await expect(val('readout-B')).not.toHaveText(b0);

  await page.getByTestId('tri-preset-impossible').click();
  await expect(page.getByTestId('lab-issues')).toContainText('неравенство треугольника');
  await expect(page.getByTestId('tri-none')).toBeVisible();

  await page.getByTestId('tri-preset-tower').click();
  await expect(page.getByTestId('tri-story')).toContainText('башн');
  await expect(val('readout-a')).toHaveText('20');

  // Right triangle 3, 4 → change a leg to 6: the hypotenuse becomes √52.
  await page.getByTestId('tri-preset-legs').click();
  await expect(val('readout-c')).toHaveText('5');
  await expect(page.getByTestId('readout-sinA')).toHaveText('0,6');
  await page.getByTestId('tri-a').fill('6');
  await page.getByTestId('tri-a').press('Tab');
  await expect(val('readout-c')).toHaveText('7,211');
  await page.getByTestId('tri-circum').check();
  await expect(page.getByTestId('tri-circum-circle')).toBeVisible();
  await page.getByTestId('tri-height-C').click();
  await expect(page.getByTestId('tri-height')).toBeVisible();
});
