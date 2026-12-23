import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** No sideways scrolling on a phone, a tablet and a computer. */
export async function checkWidths(page: Page): Promise<void> {
  const before = page.viewportSize();
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        { message: `${page.url()} at ${width}px` },
      )
      .toBeLessThanOrEqual(0);
  }
  if (before) await page.setViewportSize(before);
}

/** Accessibility and no sideways scrolling on a phone, a tablet and a computer. */
export async function checkPage(page: Page): Promise<void> {
  await checkWidths(page);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}
