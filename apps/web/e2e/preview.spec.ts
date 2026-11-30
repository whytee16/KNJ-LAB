import { expect, test } from '@playwright/test';
import { createDraftTopicWithTask, createStaff, signIn } from './staff';

// Staff preview (ADR 0013): content staff see unpublished topics and tasks on the public pages,
// marked as drafts; visitors and students do not.
test.describe('staff preview of drafts', () => {
  const password = 'Preview-Pass-2026!';
  let slug = '';
  let title = '';
  let email = '';

  test.beforeAll(async () => {
    // Fresh names per run of this block (each browser project runs it again).
    const run = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    slug = `preview-${run}`;
    title = `Тема для превью ${run}`;
    email = `preview-${run}@example.test`;
    await createDraftTopicWithTask(slug, title, 'Сколько будет $6 \\cdot 7$?', '42');
    await createStaff(email, password, 'content_manager', 'Методист превью');
  });

  test('a visitor does not see the draft topic', async ({ page }) => {
    await page.goto('/ru/learn/algebra/7');
    await expect(page.getByRole('link', { name: title })).toHaveCount(0);
    const res = await page.goto(`/ru/topics/${slug}`);
    expect(res?.status()).toBe(404);
  });

  test('a content manager previews the topic and solves its draft task', async ({ page }) => {
    await signIn(page, email, password);
    await page.waitForURL(/\/ru\/(security|studio)/);
    await page.goto('/ru/learn/algebra/7');
    await expect(page.getByText('Режим предпросмотра')).toBeVisible();
    await page.getByRole('link', { name: title }).click();
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByText('Черновик темы')).toBeVisible();

    const preview = page.getByTestId('topic-tasks-preview');
    await expect(preview.getByTestId('preview-task')).toHaveCount(1);
    await preview.getByLabel('Ответ').fill('41');
    await preview.getByRole('button', { name: 'Проверить' }).click();
    await expect(preview.getByText('✗ Неверно')).toBeVisible();
    await expect(preview.getByText('42').first()).toBeVisible();
    await preview.getByRole('button', { name: 'Другой вариант' }).click();
    await preview.getByLabel('Ответ').fill('42');
    await preview.getByRole('button', { name: 'Проверить' }).click();
    await expect(preview.getByText('✓ Верно')).toBeVisible();
  });
});
