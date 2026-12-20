import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';

// «Симулятор вероятностей»: P(A) = m/n against the frequency of a seeded run (the same series number
// gives the same throws), a new series, one more trial, two dice, the drum with balls.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const contexts: BrowserContext[] = [];
let use: object;
async function newPage(browser: Browser, extra: object = {}): Promise<Page> {
  // Reduced motion: a run is shown at once, no waiting for the animation.
  const ctx = await browser.newContext({ ...use, reducedMotion: 'reduce', ...extra });
  contexts.push(ctx);
  return ctx.newPage();
}

test.beforeAll(async ({}, testInfo) => {
  use = testInfo.project.use;
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const [lab] = await sql<
      { id: string }[]
    >`select id from public.labs where code = 'probability'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Симулятор вероятностей', 'Цель', ${['Шаг']}, ${[]})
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

async function open(page: Page) {
  await page.goto('/ru/labs/probability');
  // The 3D switch turns on only after hydration: clicks earlier would be lost.
  await expect(page.getByRole('button', { name: '3D' })).toBeEnabled();
  await page.getByRole('button', { name: '2D' }).click();
}

test('a die: P(six) = 1/6, a seeded run, a new series, one more trial, two dice', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await open(page);
  await expect(page.getByTestId('readout-p')).toContainText('0,167');
  await expect(page.getByTestId('prob-status')).toContainText('выпало 6');
  await page.getByTestId('prob-trials-10').click();
  await page.getByTestId('prob-run').click();
  // Series 1 of 10 throws: 2, 5, 2, 2, 5, 6, 1, 6, 1, 2 — two sixes.
  await expect(page.getByTestId('prob-progress')).toContainText('Опыт 10 из 10');
  await expect(page.getByTestId('readout-n')).toContainText('10');
  await expect(page.getByTestId('readout-hits')).toContainText('2');
  await expect(page.getByTestId('readout-freq')).toContainText('0,2');
  await expect(page.getByTestId('readout-mean')).toContainText('3,2');
  await expect(page.getByTestId('prob-flat').getByTestId('prob-face')).toHaveAttribute(
    'data-value',
    '2',
  );
  await expect(page.getByTestId('prob-status')).toContainText('После 10 опытов');

  await page.getByTestId('prob-new').click();
  await expect(page.getByTestId('prob-progress')).toContainText('Опыт 0 из 10 · серия № 2');
  await page.getByTestId('prob-step').click();
  await expect(page.getByTestId('prob-progress')).toContainText('Опыт 1 из 10');
  await expect(page.getByTestId('prob-flat').getByTestId('prob-face')).toHaveAttribute(
    'data-value',
    '3',
  );

  // Two dice: the sum 7 comes out in 6 of 36 pairs, M(X) = 7.
  await page.getByTestId('prob-exp-twoDice').click();
  await expect(page.getByTestId('prob-focus')).toHaveValue('5');
  await expect(page.getByTestId('readout-p')).toContainText('0,167');
  await expect(page.getByTestId('readout-mean')).toContainText('M(X) = 7');
  await page.getByTestId('prob-focus').selectOption('0');
  await expect(page.getByTestId('readout-p')).toContainText('0,028');
});

test('the drum: P = red/all, a colour that is not there, an empty drum; phone', async ({
  browser,
}) => {
  const page = await newPage(browser, { viewport: { width: 390, height: 860 } });
  await open(page);
  await page.getByTestId('prob-exp-urn').click();
  // 3 red of 6 balls.
  await expect(page.getByTestId('readout-p')).toContainText('0,5');
  await page.getByTestId('prob-run').click();
  await expect(page.getByTestId('prob-progress')).toContainText('Опыт 1000 из 1000');
  await expect(page.getByTestId('prob-flat').getByTestId('prob-ball')).toBeVisible();
  for (let k = 0; k < 3; k++) await page.getByTestId('prob-red-minus').click();
  await expect(page.getByTestId('prob-red-value')).toHaveText('0');
  await expect(page.getByTestId('readout-p')).toContainText('0');
  await expect(page.getByText('событие A невозможно')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  for (let k = 0; k < 2; k++) await page.getByTestId('prob-blue-minus').click();
  await page.getByTestId('prob-green-minus').click();
  await expect(page.getByTestId('prob-run')).toBeDisabled();
  await expect(page.getByTestId('prob-status')).toContainText('нет шаров');
});
