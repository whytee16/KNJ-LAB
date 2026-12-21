import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, signIn } from './staff';

// М-08 «Планиметрия и построения» (ADR-0017): ready-made scenes of the constructor М-16. A task about
// the inscribed angle opens with the circle; the asked angle is hidden until the server accepts the
// answer, and the central angle is recognised as a mistake. A triangle 2, 3, 6 by three sides: the
// compass arcs miss. Free mode: scenes, dragging a vertex keeps the property.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'PlaniLab2026pass';
const topic = { slug: `inscribed-${run}`, title: `Вписанные углы ${run}` };
const sssTopic = { slug: `sss-${run}`, title: `Треугольник по трём сторонам ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'planimetry'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Планиметрия и построения', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // The central angle 110°: the inscribed one is 55°; answering 110 is the classic slip.
    await insert(
      topicId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '55',
        tolerance: { abs: 0.01 },
        lab: {
          code: 'planimetry',
          values: { cen: '110' },
          options: { scene: 'inscribed' },
          ask: 'ins',
        },
      },
      'Центральный угол 110°. Найдите вписанный угол, опирающийся на ту же дугу.',
    );
    // Sides 2, 3 and 6: the arcs of the compass do not meet.
    await insert(
      sssId,
      {
        type: 'number',
        params: [],
        constraints: [],
        answer: '0',
        tolerance: { abs: 0.01 },
        lab: {
          code: 'planimetry',
          values: { a: '2', b: '3', c: '6' },
          options: { scene: 'sss' },
          ask: 'angC',
        },
      },
      'Постройте треугольник со сторонами 2, 3 и 6.',
    );
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

async function openFromTrainer(page: Page, slug: string) {
  await page.goto(`/ru/app/trainer/${slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/planimetry\?task=[0-9a-f-]{36}$/);
  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
}

test('a task about the inscribed angle: the angle is hidden until it is right; 2, 3, 6 cannot be built', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await openFromTrainer(page, topic.slug);
  await expect(page.getByTestId('plani-scene-inscribed')).toHaveCount(0);
  await expect(page.getByTestId('space-3d')).toHaveCount(0);
  await expect(page.getByTestId('measure-cen')).toContainText('110');
  await expect(page.getByTestId('measure-ins')).toContainText('?');

  await page.getByTestId('lab-answer').fill('110');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('Это центральный угол');
  await expect(page.getByTestId('measure-ins')).toContainText('?');

  await page.getByTestId('lab-answer').fill('55');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('measure-ins')).toContainText('55');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('inscribedAsCentral');
  } finally {
    await sql.end();
  }

  await openFromTrainer(page, sssTopic.slug);
  await expect(page.getByTestId('lab-issues')).toContainText('дуги циркуля не пересекаются');
  await expect(page.getByTestId('lab-issues')).toContainText('2 + 3 = 5 < 6');
  await expect(page.getByTestId('lab-issues')).toContainText('неравенство треугольника');
});

test('free mode: scenes, the compass midpoint survives dragging a vertex', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/planimetry');
  await expect(page.getByTestId('plani-scene-centers')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('plani-look')).toContainText('2 : 1');
  await expect(page.getByTestId('space-3d')).toHaveCount(0);

  await page.getByTestId('plani-scene-midpoint').click();
  await expect(page.getByTestId('measure-am')).toContainText('3');
  await expect(page.getByTestId('measure-mb')).toContainText('3');
  await page.getByTestId('plane-canvas').scrollIntoViewIfNeeded();
  const box = (await page.getByTestId('pt-B').locator('circle').first().boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 20, y - 40, { steps: 5 });
  await page.mouse.up();
  // The first number of the readout under its label («3,606» of «3,606 = √13»).
  const value = async (id: string) => {
    const text = (await page.getByTestId(id).innerText()).split('\n').slice(1).join(' ');
    return Number(/\d+(,\d+)?/.exec(text)![0].replace(',', '.'));
  };
  await expect.poll(() => value('measure-am')).not.toBe(3);
  expect(await value('measure-am')).toBeCloseTo(await value('measure-mb'), 2);
  await expect(page.getByTestId('measure-pmb')).toContainText('90');

  await page.getByTestId('plani-scene-inscribed').click();
  await expect(page.getByTestId('measure-cen')).toContainText('100');
  await expect(page.getByTestId('measure-ins')).toContainText('50');

  await page.getByTestId('plani-scene-trapezoid').click();
  await expect(page.getByTestId('measure-mnLen')).toContainText('7');
});
