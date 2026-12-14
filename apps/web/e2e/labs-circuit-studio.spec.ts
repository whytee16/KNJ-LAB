import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

// The circuit studio over Ф-30 (owner's brief 13.12.2026): the ready experiment «лампа, резистор и
// ключ», the object inspector with the model's numbers, exploded view and X-ray, the switch, and
// the one lab theme setting that every lab follows.
test.describe.configure({ mode: 'serial' });
// The studio renders WebGL continuously; CI runs it on a software renderer next to other workers,
// where each step waits for animation frames. Give these tests the slow-test budget (×3).
test.beforeEach(() => test.slow());

const contexts: BrowserContext[] = [];
let use: object;
async function newPage(browser: Browser, extra: object = {}): Promise<Page> {
  const ctx = await browser.newContext({ ...use, ...extra });
  contexts.push(ctx);
  return ctx.newPage();
}
test.beforeAll(async ({}, testInfo) => {
  use = testInfo.project.use;
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('the ready circuit: inspector, exploded lamp, switch and the explanation', async ({
  browser,
}) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/board');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scene-3d')).toBeVisible();
  await expect(page.getByTestId('scene-3d')).toHaveAttribute('data-look', 'studio');

  await page.getByTestId('board-ready').click();
  // 4,5 V, r 0,5 Ω, R 5 Ω and a 3,5 V 0,28 A lamp (12,5 Ω): I = 4,5 / 18 = 0,25 A.
  await expect(page.getByTestId('readout-I')).toContainText('0,25 А');
  await expect(page.getByTestId('board-steps').locator('[data-done]')).toHaveCount(6);

  await page.locator('[data-part-kind="lamp"]').click();
  await expect(page.getByTestId('board-selected')).toContainText('лампочка');
  await expect(page.getByTestId('board-sel-values')).toContainText('3,125 В');
  await expect(page.getByTestId('board-brightness')).toContainText('80 %');
  await page.getByTestId('board-explode').click();
  await expect(page.getByTestId('board-explode')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('scene-3d')).toContainText('нить накаливания');

  await page.getByTestId('board-xray').click();
  await expect(page.getByTestId('board-xray')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('board-speed01').click();
  await expect(page.getByTestId('board-speed01')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('[data-part-kind="switch"]').click();
  await page.getByTestId('board-toggle').click();
  await expect(page.getByTestId('readout-I')).toContainText('0 А');
  await expect(page.getByTestId('board-explain')).toContainText('Ключ разомкнут');
  await expect(page.getByTestId('board-steps').locator('[data-done]')).toHaveCount(5);

  await page.getByTestId('board-empty').click();
  await expect(page.locator('[data-part-kind]')).toHaveCount(0);
  await expect(page.getByTestId('board-explain')).toContainText('нет источника тока');
});

test('the oscilloscope shows the source and a chosen part over time', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/board');
  await page.getByTestId('board-ready').click();
  const channels = page.getByTestId('scope-channels').locator('[data-channel]');
  await expect(channels).toHaveCount(1);
  await expect(channels.first()).toContainText('0,25 А');

  // The lamp on the second channel: in series, the same 0,25 A as the source.
  await page.locator('[data-part-kind="lamp"]').click();
  await page.getByTestId('board-probe').click();
  await expect(page.getByTestId('board-probe')).toHaveAttribute('aria-pressed', 'true');
  await expect(channels).toHaveCount(2);
  await expect(channels.nth(1)).toContainText('0,25 А');
  await page.getByTestId('scope-U').click();
  await expect(page.getByTestId('scope-U')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('board-scope')).toContainText('U(t)');

  await channels.nth(1).getByRole('button').click();
  await expect(channels).toHaveCount(1);
});

test('the studio opens full-screen and returns', async ({ browser }) => {
  const page = await newPage(browser);
  // Headless Chromium in CI grants or refuses the Fullscreen API at random, so the test runs the
  // window-covering mode that the lab uses where the API is missing (iPhone Safari); the button,
  // its state and the way back are the same.
  await page.addInitScript(() =>
    Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }),
  );
  await page.goto('/ru/labs/board');
  const full = () =>
    page.evaluate(
      () =>
        Boolean(document.fullscreenElement?.classList.contains('lab-studio')) ||
        Boolean(document.querySelector('.lab-studio[data-lab-full]')),
    );
  await page.getByTestId('lab-fullscreen').click();
  await expect.poll(full).toBe(true);
  await expect(page.getByTestId('lab-fullscreen')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('lab-fullscreen').click();
  await expect.poll(full).toBe(false);
});

test('the theme is one setting: chosen once, kept after a reload', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru/labs/board');
  // No choice yet: everything is light, the lab studio too.
  await expect(page.locator('html')).toHaveAttribute('data-lab-theme', 'light');
  await expect(page.getByTestId('lab-theme')).toHaveAttribute('data-theme', 'light');
  await page.getByTestId('lab-theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-lab-theme', 'dark');
  await page.goto('/ru/labs/board');
  await expect(page.locator('html')).toHaveAttribute('data-lab-theme', 'dark');
  await expect(page.getByTestId('lab-theme')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByTestId('site-theme')).toHaveAttribute('data-theme', 'dark');
});

test('the dark theme switches the whole platform, not only the labs', async ({ browser }) => {
  // The header switch shows from 640px; on phones the same switch is in the menu.
  const page = await newPage(browser, { viewport: { width: 1280, height: 900 } });
  await page.goto('/ru/learn');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(245, 239, 229)');
  await page.getByTestId('site-theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-lab-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(20, 18, 15)');
  await page.goto('/ru');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(20, 18, 15)');
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});

for (const width of [390, 1440])
  test(`circuit studio fits ${width}px and is accessible`, async ({ browser }) => {
    const page = await newPage(browser, { viewport: { width, height: 860 } });
    await page.goto('/ru/labs/board');
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await expect(page.getByTestId('scene-3d')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
  });
