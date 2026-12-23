import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { createFamily, createPublishedTopic, hydrated, signIn } from './staff';

// Ф-30 «Свободная плата» (ADR-0017): a full-circuit task opens with its board; the ammeter and
// the source current stay hidden until the server accepts the answer; in free mode wires added
// by taps short a resistor and then the ideal source.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'BoardLab2026pass';
const topic = { slug: `board-${run}`, title: `Плата ${run}` };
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'board'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Свободная плата: постоянный ток', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
    // ε = 12 V, r = 1 Ω, R = 5 Ω: I = 2 A; without r it is 2,4 A.
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer: '12 / (5 + 1)',
      tolerance: {},
      unit: 'А',
      lab: {
        code: 'board',
        values: { E: '12', r: '1', R1: '5' },
        options: { scheme: 'series' },
        ask: 'I',
      },
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({
                statement:
                  'ЭДС источника 12 В, внутреннее сопротивление 1 Ом, внешнее 5 Ом. Найдите силу тока.',
                solution: 'I = ε/(R + r)',
              })})`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a full-circuit task opens with its board, the current is hidden until it is right', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto(`/ru/app/trainer/${topic.slug}`);
  await page.getByRole('button', { name: 'Начать' }).click();
  const href = (await page.getByTestId('check-in-lab').getAttribute('href'))!;
  expect(href).toMatch(/^\/ru\/labs\/board\?task=[0-9a-f-]{36}$/);

  await page.goto(href);
  // The flat board with school symbols (the 3D studio has its own spec).
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.getByTestId('lab-mode-task')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-kind="resistor"]')).toHaveCount(1);
  await expect(page.locator('[data-kind="resistor"]')).toContainText('5 Ом');
  await expect(page.locator('[data-kind="ammeter"]')).toContainText('?');
  await expect(page.getByTestId('readout-I')).toContainText('?');

  await page.getByTestId('lab-answer').fill('2,4');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'mistake');
  await expect(page.getByTestId('lab-check-result')).toContainText('внутреннее сопротивление');
  await expect(page.getByTestId('readout-I')).toContainText('?');

  await page.getByTestId('lab-answer').fill('2');
  await page.getByTestId('lab-check').click();
  await expect(page.getByTestId('lab-check-result')).toHaveAttribute('data-status', 'correct');
  await expect(page.getByTestId('readout-I')).toContainText('2 А');
  await expect(page.locator('[data-kind="ammeter"]')).toContainText('2 А');

  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const rows = await sql<{ status: string; mistake: string | null }[]>`
      select status, mistake from public.lab_checks where student_id = ${family.studentId}
      order by created_at`;
    expect(rows.map((r) => r.status)).toEqual(['mistake', 'correct']);
    expect(rows[0]!.mistake).toBe('noInternal');
  } finally {
    await sql.end();
  }
});

test('free mode: wires short a resistor, then the ideal source', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/board');
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.getByTestId('board-scene')).toBeVisible();
  // 4,5 V on 10 Ω + 5 Ω: I = 0,3 A.
  await expect(page.getByTestId('readout-I')).toContainText('0,3 А');
  await expect(page.locator('[data-flow]').first()).toBeAttached();

  await page.getByTestId('board-tool').selectOption('wire');
  await page.getByTestId('slot-2-0-v').click();
  await page.getByTestId('slot-2-1-v').click();
  // R2 is shorted: 4,5 / 10 = 0,45 A.
  await expect(page.getByTestId('readout-I')).toContainText('0,45 А');

  await page.getByTestId('slot-1-1-h').click();
  await expect(page.getByTestId('lab-issues')).toContainText('бесконечным');
  await expect(page.getByTestId('board-selected')).toBeVisible();
  await page.getByTestId('board-delete').click();
  await expect(page.getByTestId('kit-lab')).not.toContainText('бесконечным');

  await page.getByTestId('board-power').click();
  await expect(page.getByTestId('board-power')).toHaveText('Включить');
  await expect(page.getByTestId('readout-I')).toContainText('—');
});

test('the real board look shows the same circuit with dial meters', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/board');
  // The flat looks live in the 2D view of the circuit studio.
  await page.getByRole('button', { name: '2D', exact: true }).click();
  // The school diagram is the default, as in textbooks and the ЕНТ.
  await expect(page.getByTestId('board-scene')).toHaveAttribute('data-look', 'scheme');
  await page.getByTestId('board-look').selectOption('real');
  await expect(page.getByTestId('board-scene')).toHaveAttribute('data-look', 'real');
  await expect(page.locator('[data-needle]').first()).toBeVisible();
  await expect(page.getByTestId('readout-I')).not.toContainText('—');
});

test('free mode: a jumper joins two terminals that are not neighbours', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/board');
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.getByTestId('readout-I')).toContainText('0,3 А');

  await page.getByTestId('palette-jumper').click();
  await expect(page.getByTestId('kit-lab')).toContainText('Коснись клеммы, от которой');
  await page.getByTestId('node-2-0').click();
  await expect(page.getByTestId('node-2-0')).toHaveAttribute('data-from', 'true');
  // The same terminal again cancels; then the jumper goes from the top rail to the bottom one.
  await page.getByTestId('node-2-0').click();
  await expect(page.locator('[data-jumper]')).toHaveCount(0);
  await page.getByTestId('node-2-0').click();
  await page.getByTestId('node-2-2').click();
  await expect(page.locator('[data-jumper]')).toHaveCount(1);
  // R2 is shorted by the jumper: 4,5 / 10 = 0,45 A, and the charges run along it.
  await expect(page.getByTestId('readout-I')).toContainText('0,45 А');
  await expect(page.locator('[data-jumper] [data-flow]')).toBeAttached();
  await expect(page.getByTestId('board-selected')).toContainText('провод-перемычка');

  await page.getByTestId('board-delete').click();
  await expect(page.locator('[data-jumper]')).toHaveCount(0);
  await expect(page.getByTestId('readout-I')).toContainText('0,3 А');
});

test('free mode: a push button works while held; an LED burns without a resistor', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/board');
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.getByTestId('readout-I')).toContainText('0,3 А');
  // The tap target of a part (its caption makes the middle of the whole group miss it); the
  // symbol drawn over it belongs to the same part, so the hit check is skipped.
  const part = (sel: string) => page.locator(sel).locator('rect').first();

  // A button instead of the bottom wire: released, the circuit waits (no «open circuit» note).
  await part('[data-testid="el-e10"]').click({ force: true });
  await page.getByTestId('board-delete').click();
  await page.getByTestId('board-tool').selectOption('button');
  await page.getByTestId('slot-2-2-h').click();
  await expect(page.getByTestId('readout-I')).not.toContainText('0,3 А');
  await expect(page.getByTestId('kit-lab')).not.toContainText('цепь не замкнута');
  await part('[data-kind="button"]').hover({ force: true });
  await page.mouse.down();
  await expect(page.getByTestId('readout-I')).toContainText('0,3 А');
  await page.mouse.up();
  await expect(page.getByTestId('readout-I')).not.toContainText('0,3 А');
  // The same from the inspector: pressed while held.
  await page.getByTestId('board-press').hover();
  await page.mouse.down();
  await expect(page.getByTestId('board-press')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.up();
  await expect(page.getByTestId('board-press')).toHaveAttribute('aria-pressed', 'false');

  // Back to a wire there, then an LED instead of R2.
  await part('[data-kind="button"]').click({ force: true });
  await page.getByTestId('board-delete').click();
  await page.getByTestId('board-tool').selectOption('wire');
  await page.getByTestId('slot-2-2-h').click();
  await part('[data-testid="el-e6"]').click({ force: true });
  await page.getByTestId('board-delete').click();
  await page.getByTestId('board-tool').selectOption('led');
  await page.getByTestId('slot-2-0-h').click();
  // 4,5 V − 1,8 V over 10 Ω + 10 Ω = 0,135 A ≫ 20 mA.
  await expect(page.locator('[data-kind="led"]')).toHaveAttribute('data-burnt', 'true');
  await page.getByTestId('board-flip').click();
  await page.getByTestId('board-replace').click();
  await expect(page.getByTestId('kit-lab')).toContainText('светодиод включён наоборот');
});

test('free mode: a capacitor charges through a resistor and discharges through the button', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/board');
  const flat = page.getByRole('button', { name: '2D', exact: true });
  await hydrated(flat);
  await flat.click();
  await page.getByTestId('board-rc').click();
  const vm = page.locator('[data-kind="voltmeter"]');
  await expect(vm).toContainText('0 В');
  const part = (sel: string) => page.locator(sel).locator('rect').first();
  // Close the key: τ = RC = 1 s, in a few seconds the capacitor holds the source's 4,5 V.
  await part('[data-kind="switch"]').click({ force: true });
  await page.getByTestId('board-toggle').click();
  await expect(vm).toContainText('4,5 В', { timeout: 15_000 });
  await part('[data-kind="capacitor"]').click({ force: true });
  await expect(page.getByTestId('board-cap')).toContainText('τ = RC = 1 с');
  await expect(page.getByTestId('board-explain')).toContainText('Конденсатор заряжен до', {
    timeout: 15_000,
  });
  // Open the key and hold the button: it discharges through the second 1 kΩ.
  await part('[data-kind="switch"]').click({ force: true });
  await page.getByTestId('board-toggle').click();
  await part('[data-kind="button"]').hover({ force: true });
  await page.mouse.down();
  await expect(page.getByTestId('board-explain')).toContainText('Конденсатор разряжается');
  await expect(vm).toContainText(/[^,\d]0 В/, { timeout: 15_000 });
  await page.mouse.up();
});
