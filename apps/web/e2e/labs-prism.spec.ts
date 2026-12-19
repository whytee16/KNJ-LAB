import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';

// «Призма и спектр»: white light spreads into a spectrum (violet deviates most), flint spreads it
// wider than crown, one colour has a minimum deviation, and at small incidence the light is
// reflected totally inside the prism.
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
    const [lab] = await sql<{ id: string }[]>`select id from public.labs where code = 'prism'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Призма и спектр', 'Цель', ${['Шаг']}, ${[]})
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

test('white light: the spectrum, flint against crown, one colour, total reflection', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/prism');
  // N-BK7, A = 60°, i = 50°: n(400 нм) = 1,5308, n(700 нм) = 1,5131, Δδ = 1,56°.
  await expect(page.getByTestId('readout-nViolet')).toContainText('1,5308');
  await expect(page.getByTestId('readout-nRed')).toContainText('1,5131');
  await expect(page.getByTestId('readout-spread')).toContainText('1,56');
  await expect(page.getByTestId('optics-status')).toContainText('фиолетовый отклоняется сильнее');
  // The wavelength matters only for light of one colour.
  await expect(page.getByRole('textbox', { name: /^Длина волны/ })).toHaveCount(0);

  // Dense flint at 70°: the spectrum is about six times wider.
  await page.getByRole('radio', { name: 'Тяжёлый флинт N-SF11' }).check();
  await setParam(page, /^Угол падения/, '70');
  await expect(page.getByTestId('readout-spread')).toContainText('8,71');

  // One colour: blue 450 nm in crown, δ = 41,23° at i = 40°.
  await page.getByRole('radio', { name: 'Крон N-BK7' }).check();
  await page.getByRole('radio', { name: 'Одного цвета' }).check();
  await setParam(page, /^Длина волны/, '450');
  await setParam(page, /^Угол падения/, '40');
  await expect(page.getByTestId('readout-n')).toContainText('1,5253');
  await expect(page.getByTestId('readout-delta')).toContainText('41,23');

  // Small incidence: the light does not leave through the second face.
  await setParam(page, /^Угол падения/, '20');
  await expect(page.getByTestId('optics-status')).toContainText('не выходит из призмы');
  await expect(page.getByTestId('optics-steps')).toContainText('> 1');
  await page.getByRole('button', { name: '2D' }).click();
  await expect(page.getByTestId('scene-2d').getByTestId('tir-label')).toBeVisible();
  await expect(page.getByTestId('scene-2d').locator('[data-ray="out"]')).toHaveCount(0);
});

test('phone: no horizontal scroll, no serious accessibility problems', async ({ browser }) => {
  const page = await newPage(browser, { viewport: { width: 390, height: 860 } });
  await page.goto('/ru/labs/prism');
  await expect(page.getByRole('button', { name: '3D' })).toBeEnabled();
  await page.getByRole('button', { name: '2D' }).click();
  await expect(page.getByTestId('scene-2d').getByTestId('prism-screen')).toBeVisible();
  await expect(page.getByTestId('prism-spectrum')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});
