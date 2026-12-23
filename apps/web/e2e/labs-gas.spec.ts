import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { checkWidths } from './page-checks';
import { createFamily, createPublishedTopic, hydrated, signIn } from './staff';

// Ф-21 «Газовые законы» (ADR-0017): a task «isothermal compression → p₂» opens with the gas in
// the cylinder; the final pressure, the manometer and the graphs stay hidden until the server
// accepts the answer, and the direct (instead of inverse) proportion is recognised. Free mode:
// heating at constant pressure, an isotherm, the piston at its stop, a burst cylinder, a mixture.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'GasLab2026pass';
const topic = { slug: `gas-${run}`, title: `Газовые законы ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'gas-laws'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Газовые законы: поршень и изопроцессы', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // p₁V₁ = p₂V₂: 100 kPa · 6 L = p₂ · 2 L, p₂ = 300 kPa.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '300',
      tolerance: { abs: 0.5 },
      unit: 'кПа',
      lab: {
        code: 'gas-laws',
        values: { p1: '100000', V1: '0.006', V2: '0.002' },
        options: { process: 'isothermal' },
        ask: 'p2',
        unit: 'kPa',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'Газ изотермически сжали от 6 л до 2 л. Начальное давление 100 кПа. Найдите конечное давление.',
                solution: 'p₂ = p₁V₁/V₂ = 300 кПа.',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a task about an isotherm opens with the gas under the piston, p₂ is hidden', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/gas-laws\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('gas-process')).toHaveValue('isothermal');
  await expect(page.getByTestId('gas-V1')).toHaveValue('6');
  await expect(page.getByTestId('gas-V2')).toHaveValue('2');
  await expect(page.getByTestId('readout-p2')).toContainText('?');
  await expect(page.getByTestId('readout-p1')).toContainText('?');
  await expect(page.getByTestId('gas-manometer')).toContainText('?');
  await expect(page.getByTestId('gas-charts')).toHaveCount(0);

  const answer = page.getByTestId('lab-answer');
  await hydrated(answer);
  await answer.fill('33.3');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('обратно пропорциональны');
  await expect(page.getByTestId('readout-p2')).toContainText('?');

  await answer.fill('300');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-p2')).toContainText('300 кПа');
  await expect(page.getByTestId('gas-charts')).toBeVisible();

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('gasInverse');
  } finally {
    await sql.end();
  }
});

test('free mode: isobar, isotherm, the stop, a burst cylinder, a mixture', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/gas-laws');
  await expect(page.getByTestId('kit-lab')).toBeVisible();
  await checkWidths(page);
  const scene = page.getByTestId('gas-scene');
  await expect(scene).toBeVisible();
  const setField = async (id: string, value: string) => {
    await page.getByTestId(id).fill(value);
    await page.getByTestId(id).press('Tab');
  };
  await hydrated(page.getByTestId('gas-T1'));
  // 0,1 mol of air at 300 K in 2 L: p = νRT/V ≈ 124,7 kPa; heated to 450 K at that pressure,
  // the volume grows 1,5 times.
  await expect(page.getByTestId('gas-process')).toHaveValue('isobaric');
  await expect(page.getByTestId('readout-p1')).toContainText('124,71 кПа');
  await expect(page.getByTestId('readout-V2')).toContainText('3 л');
  await expect(page.getByTestId('readout-p2')).toContainText('124,71 кПа');
  // 24,7 kPa over the atmosphere on 100 cm²: about 25 kg of weights hold the piston.
  await expect(page.getByTestId('readout-load1')).toContainText('24,71 кг');
  await expect(page.getByTestId('gas-charts')).toBeVisible();

  // Up to 1800 K the gas would take 12 L, but the piston stops at 10 L; the stop, not more weights,
  // holds the extra pressure.
  await setField('gas-T2', '1800');
  await expect(scene).toHaveAttribute('data-state', 'stop');
  await expect(page.getByTestId('lab-issues')).toContainText('упёрся в упор');
  await expect(page.getByTestId('readout-V2')).toContainText('10 л');
  await expect(page.getByTestId('readout-load2')).toContainText('24,71 кг');

  // An isotherm: compressed to half the volume, the pressure doubles.
  await page.getByTestId('gas-process').selectOption('isothermal');
  await expect(page.getByTestId('readout-V2')).toContainText('1 л');
  await expect(page.getByTestId('readout-p2')).toContainText('249,42 кПа');

  // Compressed to 0,04 L the gas would reach 6,2 MPa: above 50 atm the cylinder bursts.
  await setField('gas-V2', '0.04');
  await expect(scene).toHaveAttribute('data-state', 'burst');
  await expect(page.getByTestId('lab-issues')).toContainText('цилиндр разорвало');
  await setField('gas-V2', '1');

  // A mixture: 0,1 mol more of oxygen doubles the pressure; each gas has half of it.
  await setField('gas-nB', '0.1');
  await expect(page.getByTestId('readout-p1')).toContainText('249,42 кПа');
  await expect(page.getByTestId('readout-pA')).toContainText('124,71 кПа');
});
