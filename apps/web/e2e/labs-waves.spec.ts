import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';

// «Механические волны»: λ = v/ν, the wave reaches the marked point x/v later, a longitudinal wave,
// a standing wave with n half-waves on the 4 m cord.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const contexts: BrowserContext[] = [];
let use: object;
async function newPage(browser: Browser, extra: object = {}): Promise<Page> {
  const ctx = await browser.newContext({ ...use, ...extra });
  contexts.push(ctx);
  return ctx.newPage();
}

test.beforeAll(async ({}, testInfo) => {
  use = testInfo.project.use;
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'waves'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Механические волны', 'Цель', ${['Шаг']}, ${[]})
              on conflict (lab_id, locale) do nothing`;
    await sql`update public.labs set status = 'published', published_at = now(), is_free_demo = true
              where id = ${lab!.id}`;
  } finally {
    await sql.end();
  }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

async function setParam(page: Page, label: RegExp, value: string) {
  // The 3D switch turns on only after hydration: typing earlier would be lost.
  await expect(page.getByRole('button', { name: '3D' })).toBeEnabled();
  const field = page.getByRole('textbox', { name: label });
  await field.fill(value);
  await field.press('Enter');
}

test('travelling wave: λ = v/ν, the delay of the point, a longitudinal wave', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/waves');
  await page.getByRole('button', { name: '2D' }).click();
  // v = 1,5 m/s, ν = 1 Hz: λ = 1,5 m; the point at 1,5 m starts 1 s later.
  await expect(page.getByTestId('readout-lambda')).toContainText('1,5');
  await expect(page.getByTestId('readout-delay')).toContainText('1');
  await expect(page.getByTestId('waves-status')).toContainText('Запуск');
  await setParam(page, /^Частота вибратора/, '0,5');
  await expect(page.getByTestId('readout-lambda')).toContainText('3');
  await expect(page.getByTestId('waves-steps')).toContainText('1,5 м/с : 0,5 Гц = 3 м');

  await page.getByRole('button', { name: 'Запуск' }).click();
  await expect(page.getByTestId('waves-status')).toContainText('с опозданием', { timeout: 10_000 });
  await page.getByRole('button', { name: 'Пауза' }).click();
  await expect(page.getByTestId('scene-2d').getByTestId('wave-cord')).toBeVisible();

  await page.getByRole('radio', { name: 'Продольная (пружина)' }).check();
  await expect(page.getByTestId('scene-2d').getByTestId('wave-cord')).toHaveCount(0);
  await expect(page.getByTestId('readout-s')).toContainText('0');
});

test('standing wave: nodes, harmonics, no horizontal scroll on a phone', async ({ browser }) => {
  const page = await newPage(browser, { viewport: { width: 390, height: 860 } });
  await page.goto('/ru/labs/waves');
  await expect(page.getByRole('button', { name: '3D' })).toBeEnabled();
  await page.getByRole('radio', { name: 'Стоячая' }).check();
  await page.getByRole('button', { name: '2D' }).click();
  // n = 3 on L = 4 m: λ = 8/3 ≈ 2,67 m, ν = 3·1,5/8 ≈ 0,56 Hz, 4 nodes.
  await expect(page.getByTestId('readout-lambda')).toContainText('2,67');
  await expect(page.getByTestId('readout-freq')).toContainText('0,56');
  await expect(page.getByTestId('readout-nodes')).toContainText('4');
  await expect(page.getByTestId('scene-2d').getByTestId('wave-node')).toHaveCount(4);
  await setParam(page, /^Номер гармоники/, '5');
  await expect(page.getByTestId('scene-2d').getByTestId('wave-node')).toHaveCount(6);
  await expect(page.getByTestId('waves-status')).toContainText('5-я гармоника');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});
