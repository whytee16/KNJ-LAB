import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';

// «Движения в пространстве»: the image of a cube vertex under a rotation about Oz, symmetries about
// a plane, an axis and O (orientation), a homothety (edge ×k, volume ×k³), a translation, a pyramid.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const contexts: BrowserContext[] = [];
let use: object;
async function newPage(browser: Browser, extra: object = {}): Promise<Page> {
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
    >`select id from public.labs where code = 'space-motions'`;
    // Projects run in parallel: the texts are replaced in one statement.
    await sql`delete from public.lab_translations where lab_id = ${lab!.id} and content_origin = 'ai_draft'`;
    await sql`insert into public.lab_translations (lab_id, locale, title, goal, steps, hints)
              values (${lab!.id}, 'ru', 'Движения в пространстве', 'Цель', ${['Шаг']}, ${[]})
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
  await page.goto('/ru/labs/space-motions');
  // The 3D switch turns on only after hydration: clicks earlier would be lost.
  await expect(page.getByRole('button', { name: '3D' })).toBeEnabled();
  await page.getByRole('button', { name: '2D' }).click();
}

test('rotation and symmetries: coordinates of the image, orientation', async ({ browser }) => {
  const page = await newPage(browser);
  await open(page);
  // Cube with A(1; 1; 0), a = 2: C1(3; 3; 2) turned by 90° about Oz → (−3; 3; 2), |CC′| = 6.
  await expect(page.getByTestId('readout-point')).toContainText('(3; 3; 2)');
  await expect(page.getByTestId('readout-image')).toContainText('(−3; 3; 2)');
  await expect(page.getByTestId('readout-dist')).toContainText('6');
  await expect(page.getByTestId('motion-status')).toContainText('Поворот вокруг оси Oz на 90°');

  await page.getByTestId('motion-kind-reflect').click();
  await expect(page.getByTestId('readout-image')).toContainText('(3; 3; −2)');
  await expect(page.getByTestId('readout-orientation')).toContainText('меняется');
  await page.getByTestId('motion-mirror-z').click();
  await expect(page.getByTestId('readout-image')).toContainText('(−3; −3; 2)');
  await expect(page.getByTestId('readout-orientation')).toContainText('сохраняется');
  await page.getByTestId('motion-mirror-O').click();
  await expect(page.getByTestId('readout-image')).toContainText('(−3; −3; −2)');
  await page.getByRole('tab', { name: 'Свойства' }).click();
  await expect(page.getByTestId('motion-props')).toContainText('точка O');

  await page.getByTestId('motion-play').click();
  await expect(page.getByTestId('motion-t')).toHaveValue('100');
});

test('homothety, translation, a pyramid; phone', async ({ browser }) => {
  const page = await newPage(browser, { viewport: { width: 390, height: 860 } });
  await open(page);
  await page.getByTestId('motion-kind-scale').click();
  // k = 2: the edge doubles, the volume grows 8 times.
  await expect(page.getByTestId('readout-edge')).toContainText('2 → 4');
  await expect(page.getByTestId('readout-volume')).toContainText('8 → 64');
  await expect(page.getByTestId('lab-insight')).toContainText('Это не движение');

  await page.getByTestId('motion-kind-translate').click();
  // C1(3; 3; 2) + p(3; −2; 1) = (6; 1; 3); one step less in a → (5; 1; 3).
  await expect(page.getByTestId('readout-image')).toContainText('(6; 1; 3)');
  await page.getByTestId('motion-px-minus').click();
  await expect(page.getByTestId('readout-image')).toContainText('(5; 1; 3)');

  await page.getByTestId('motion-figure-pyramid').click();
  await expect(page.getByTestId('motion-table').locator('tbody tr')).toHaveCount(5);
  await expect(page.getByTestId('readout-point')).toContainText('(2; 2; 2)');

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});
