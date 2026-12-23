import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { checkWidths } from './page-checks';
import { createFamily, createPublishedTopic, signIn } from './staff';

// «Импульс и столкновения» (ADR-0017): a task about two carts that couple shows the track up to the
// impact and the data; u stays hidden until the server accepts the answer, and v₁ instead of the
// common velocity is recognised as a mistake. Carts that never meet are impossible. Free mode: the
// collisions, a wall, a recoil, the impulse of a force.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'CollisionsLab2026pass';
const topic = { slug: `momentum-lab-${run}`, title: `Импульс ${run}` };
const sssTopic = { slug: `momentum-miss-${run}`, title: `Импульс 2 ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'collisions'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Импульс и столкновения', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // 2 kg at 3 m/s couples with a resting 1 kg cart: u = 2 m/s.
    await insert(
      topicId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '2',
        tolerance: { rel: 0.005 },
        lab: {
          code: 'collisions',
          values: { m1: '2', v1: '3', m2: '1', v2: '0' },
          options: { scene: 'collide', kind: 'inelastic' },
          ask: 'u',
        },
      },
      'Тележка массой 2 кг со скоростью 3 м/с сцепляется с неподвижной тележкой 1 кг. Найдите их общую скорость.',
    );
    // The second cart runs away faster: they never meet.
    await insert(
      sssId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '1',
        tolerance: { rel: 0.005 },
        lab: {
          code: 'collisions',
          values: { m1: '1', v1: '1', m2: '1', v2: '2' },
          options: { scene: 'collide', kind: 'inelastic' },
          ask: 'u',
        },
      },
      'Тележка 1 кг со скоростью 1 м/с догоняет тележку 1 кг, едущую со скоростью 2 м/с. Найдите общую скорость после сцепки.',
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
  expect(href).toMatch(/^\/ru\/labs\/collisions\?task=[0-9a-f-]{36}$/);
  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
}

test('a task about coupling carts: the track and the data, u hidden until it is right; carts that never meet', async ({
  browser,
}) => {
  const page = await newPage(browser);
  val = (id) => page.getByTestId(id).locator('div').nth(1);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await openFromTrainer(page, topic.slug);
  await expect(page.getByTestId('collisions-scene-collide')).toHaveCount(0);
  await expect(page.getByTestId('collisions-kind-elastic')).toHaveCount(0);
  await expect(val('collisions-given-m1')).toHaveText('2');
  await expect(val('collisions-given-v1')).toHaveText('3');
  await expect(page.getByTestId('collisions-track')).toBeVisible();
  // The animation stops at the impact: what follows is the answer.
  await expect(page.getByTestId('collisions-phase')).toHaveText('удар');
  await expect(val('readout-u')).toHaveText('?');
  await expect(page.getByTestId('collisions-p-after')).toHaveText('?');

  await page.getByTestId('lab-answer').fill('3');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('сумму масс');
  await expect(val('readout-u')).toHaveText('?');

  await page.getByTestId('lab-answer').fill('2');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(val('readout-u')).toHaveText('2');
  await expect(page.getByTestId('collisions-p-after')).toHaveText('6');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('collForgotMass');
  } finally {
    await sql.end();
  }

  await openFromTrainer(page, sssTopic.slug);
  await expect(page.getByTestId('lab-issues')).toContainText('тела не столкнутся');
});

test('free mode: collisions, a wall, a recoil, the impulse of a force', async ({ browser }) => {
  const page = await newPage(browser);
  val = (id) => page.getByTestId(id).locator('div').nth(1);
  await page.goto('/ru/labs/collisions');
  await expect(page.getByTestId('kit-lab')).toBeVisible();
  await checkWidths(page);
  await expect(page.getByTestId('collisions-track')).toBeVisible();

  await page.getByTestId('collisions-preset-couple').click();
  await expect(page.getByTestId('collisions-preset-couple')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('collisions-phase')).toHaveText('после удара');
  await expect(val('readout-u')).toHaveText('2');
  await expect(page.getByTestId('collisions-p-before')).toHaveText('6');
  await expect(page.getByTestId('collisions-p-after')).toHaveText('6');
  await expect(val('readout-Q')).toHaveText('3');

  // The same carts, elastic: the energy is kept.
  await page.getByTestId('collisions-kind-elastic').click();
  await expect(val('readout-u2')).toHaveText('4');
  await expect(val('readout-Q')).toHaveText('0');

  await page.getByTestId('collisions-preset-wall').click();
  await expect(val('readout-dp1')).toHaveText('−4');
  await expect(val('readout-F1')).toHaveText('−400');

  // A cart that runs away is not hit.
  await page.getByTestId('collisions-preset-couple').click();
  await page.getByTestId('collisions-v2').fill('5');
  await page.getByTestId('collisions-v2').press('Tab');
  await expect(page.getByTestId('lab-issues')).toContainText('тела не столкнутся');

  await page.getByTestId('collisions-scene-split').click();
  await page.getByTestId('collisions-preset-rifle').click();
  await expect(val('readout-u2')).toHaveText('−1,5');
  await expect(page.getByTestId('lab-issues')).toContainText('отдача');

  await page.getByTestId('collisions-scene-push').click();
  await page.getByTestId('collisions-preset-ramp').click();
  await expect(page.getByTestId('collisions-chart')).toBeVisible();
  await expect(val('readout-v')).toHaveText('10');
  await page.getByTestId('collisions-ramp').uncheck();
  await expect(val('readout-v')).toHaveText('20');
});
