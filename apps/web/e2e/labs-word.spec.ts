import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// М-14 «Текстовые задачи» (ADR-0017): a task about two cars driving towards each other shows the
// road and the data; the meeting time stays hidden until the server accepts the answer, and the
// difference of the speeds is recognised as a mistake. A drain faster than the pipe: the tank never
// fills. Free mode: the scenes, the time slider, a chase that never ends, the river, percents.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'WordLab2026pass';
const topic = { slug: `word-motion-${run}`, title: `Задачи на движение ${run}` };
const sssTopic = { slug: `word-work-${run}`, title: `Задачи на работу ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'word'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Текстовые задачи', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // 280 km, 60 and 80 km/h: they meet in 2 h; 280 / (80 − 60) = 14 is the classic slip.
    await insert(
      topicId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '2',
        tolerance: { rel: 0.005 },
        lab: {
          code: 'word',
          values: { s: '280', v1: '60', v2: '80' },
          options: { scene: 'motion', mode: 'towards' },
          ask: 'tMeet',
        },
      },
      'Из двух городов, расстояние между которыми 280 км, навстречу выехали автомобили со скоростями 60 и 80 км/ч. Через сколько часов они встретятся?',
    );
    // A pipe fills the tank in 6 h, the drain empties it in 3 h.
    await insert(
      sssId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '0',
        tolerance: { abs: 0.01 },
        lab: {
          code: 'word',
          values: { a: '6', b: '3' },
          options: { scene: 'work', drain: true },
          ask: 'tJoint',
        },
      },
      'Труба наполняет бассейн за 6 ч, слив опорожняет его за 3 ч. За сколько часов наполнится бассейн?',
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
  expect(href).toMatch(/^\/ru\/labs\/word\?task=[0-9a-f-]{36}$/);
  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
}

test('a task about the meeting time: the road and the data, the time hidden until it is right; a drain', async ({
  browser,
}) => {
  const page = await newPage(browser);
  val = (id) => page.getByTestId(id).locator('div').nth(1);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await openFromTrainer(page, topic.slug);
  await expect(page.getByTestId('word-scene-motion')).toHaveCount(0);
  await expect(page.getByTestId('word-preset-towards')).toHaveCount(0);
  await expect(val('word-given-s')).toHaveText('280');
  await expect(val('word-given-v2')).toHaveText('80');
  await expect(page.getByTestId('word-road')).toBeVisible();
  await expect(val('readout-tMeet')).toHaveText('?');
  await expect(val('readout-xMeet')).toHaveText('?');
  await expect(page.getByTestId('word-meet-point')).toHaveCount(0);

  await page.getByTestId('lab-answer').fill('14');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('скорости складываются');
  await expect(val('readout-tMeet')).toHaveText('?');

  await page.getByTestId('lab-answer').fill('2');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(val('readout-tMeet')).toHaveText('2');
  await expect(val('readout-xMeet')).toHaveText('120');
  await expect(page.getByTestId('word-meet-point')).toBeVisible();

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('wordSpeedsSubtracted');
  } finally {
    await sql.end();
  }

  await openFromTrainer(page, sssTopic.slug);
  await expect(page.getByTestId('lab-issues')).toContainText('никогда не наполнится');
  await expect(page.getByTestId('word-tank')).toBeVisible();
});

test('free mode: scenes, the time slider, a chase that never ends, the river, percents', async ({
  browser,
}) => {
  const page = await newPage(browser);
  val = (id) => page.getByTestId(id).locator('div').nth(1);
  await page.goto('/ru/labs/word');
  await expect(page.getByTestId('word-road')).toBeVisible();

  await page.getByTestId('word-preset-towards').click();
  await expect(page.getByTestId('word-preset-towards')).toHaveAttribute('aria-pressed', 'true');
  await expect(val('readout-tMeet')).toHaveText('2');
  await expect(page.getByTestId('word-meet-point')).toBeVisible();
  // At t = 1 h they are 280 − 140 = 140 km apart.
  await expect(val('readout-dist')).toHaveText('140');
  await page.getByTestId('word-time').fill('2');
  await expect(val('readout-dist')).toHaveText('0');

  await page.getByTestId('word-preset-chase').click();
  await expect(val('readout-tCatch')).toHaveText('1');
  await page.getByTestId('word-v2').fill('10');
  await page.getByTestId('word-v2').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('никогда не догонит');

  await page.getByTestId('word-preset-river').click();
  await expect(val('readout-tRound')).toHaveText('5');
  await expect(val('readout-vAvg')).toHaveText('14,4');

  await page.getByTestId('word-scene-work').click();
  await page.getByTestId('word-preset-pipes').click();
  await expect(val('readout-tJoint')).toHaveText('2');
  // Filling 1/3 and draining 1/6 per hour: 6 h.
  await page.getByTestId('word-drain').check();
  await expect(val('readout-tJoint')).toHaveText('6');

  await page.getByTestId('word-scene-mixture').click();
  await page.getByTestId('word-preset-mix').click();
  await expect(val('readout-q')).toHaveText('22');
  await expect(page.getByTestId('word-mix')).toBeVisible();

  await page.getByTestId('word-scene-percent').click();
  await page.getByTestId('word-preset-chain').click();
  await expect(val('readout-c2')).toHaveText('960');
  await expect(val('readout-total')).toHaveText('−4');
});
