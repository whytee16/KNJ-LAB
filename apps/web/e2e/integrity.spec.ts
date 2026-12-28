import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { checkPage } from './page-checks';
import {
  createFamily,
  createPublishedNumberTemplate,
  createPublishedTopic,
  createStaff,
  enrollTotp,
  hydrated,
  signIn,
} from './staff';

// Signs of copying: the student is told, the server records counts, the parent sees them in words.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'Practice2026x';
const topic = { slug: `integrity-${run}`, title: `Самостоятельность ${run}` };
const statement = 'Найдите длину стороны квадрата с периметром 28 метров.';
let family: Awaited<ReturnType<typeof createFamily>>;
let studentPage: Page;
let topicId: string;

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
  topicId = await createPublishedTopic(topic.slug, topic.title);
  await createPublishedNumberTemplate(topicId, statement, '7');
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

/** The student looks away for `ms`: another window takes the focus. The clock is the test's. */
async function lookAway(page: Page, ms: number) {
  await page.evaluate(() => {
    document.hasFocus = () => false;
    window.dispatchEvent(new Event('blur'));
  });
  await page.clock.fastForward(ms);
  await page.evaluate(() => {
    document.hasFocus = () => true;
    window.dispatchEvent(new Event('focus'));
  });
}

/** Real clipboard events with the given text, without the system clipboard. */
const paste = (page: Page, text: string, nth = 0) =>
  page
    .getByLabel('Ответ', { exact: true })
    .nth(nth)
    .evaluate((el, value) => {
      const data = new DataTransfer();
      data.setData('text/plain', value);
      el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, composed: true }),
      );
    }, text);
const copyStatement = (page: Page) =>
  page
    .getByTestId('task') // the topic page also shows the same task as a worked example
    .getByText(statement)
    .first()
    .evaluate((el) => {
      document.getSelection()!.selectAllChildren(el);
      el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, composed: true }));
    });

async function answer(page: Page, value: string) {
  await page.getByLabel('Ответ', { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Проверить' }).click();
  await expect(page.getByText('✓ Верно')).toBeVisible();
}

test('the student is told what is noticed and an honest answer leaves no trace', async ({
  browser,
}) => {
  studentPage = await newPage(browser);
  await studentPage.clock.install();
  await signIn(studentPage, family.username, password);
  await expect(studentPage).toHaveURL(/\/ru\/app$/);
  await studentPage.goto(`/ru/topics/${topic.slug}`);
  await studentPage.getByTestId('level-easy').getByRole('button', { name: 'Решать' }).click();
  await expect(studentPage.getByTestId('signals-notice')).toContainText(
    'родитель и администратор сайта видят',
  );
  await hydrated(studentPage.getByLabel('Ответ', { exact: true }));
  // A glance at a notification is not an absence.
  await lookAway(studentPage, 1000);
  await expect(studentPage.getByText('Выходов со страницы')).toHaveCount(0);
  await answer(studentPage, '7');
  await checkPage(studentPage);
});

test('absences, a copied statement and a pasted answer are recorded; a reload does not help', async () => {
  await studentPage.getByRole('button', { name: 'Следующая задача' }).click();
  await expect(studentPage.getByText('✓ Верно')).toHaveCount(0);
  await hydrated(studentPage.getByLabel('Ответ', { exact: true }));
  await copyStatement(studentPage);
  await lookAway(studentPage, 40_000);
  await expect(studentPage.getByText('Выходов со страницы: 1')).toBeVisible();
  await studentPage.reload();
  await expect(studentPage.getByText('Выходов со страницы: 1')).toBeVisible();
  await lookAway(studentPage, 50_000);
  await expect(studentPage.getByText('Выходов со страницы: 2')).toBeVisible();
  await paste(studentPage, '7');
  await answer(studentPage, '7');
});

test('in a test absences belong to the attempt and pastes to the task', async () => {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const [t] = await sql<{ id: string }[]>`
      insert into public.tests (scope, topic_id, counts, status, published_at)
      values ('topic', ${topicId}, '{"easy": 2}', 'published', now()) returning id`;
    await sql`insert into public.test_texts (test_id, locale, title)
              values (${t!.id}, 'ru', ${`Проверка ${run}`})`;
  } finally {
    await sql.end();
  }
  await studentPage.goto(`/ru/topics/${topic.slug}`);
  await studentPage.getByRole('button', { name: 'Начать тест' }).first().click();
  await expect(studentPage).toHaveURL(/\/app\/tests\/run\//);
  const fields = studentPage.getByLabel('Ответ', { exact: true });
  await expect(fields).toHaveCount(2);
  await hydrated(fields.first());
  for (let i = 0; i < 3; i++) await lookAway(studentPage, 30_000);
  await expect(studentPage.getByText('Выходов со страницы: 3')).toBeVisible();
  await fields.first().fill('7');
  await studentPage.clock.fastForward(61_000);
  await paste(studentPage, '7', 1);
  await fields.nth(1).fill('7');
  await studentPage.getByRole('button', { name: 'Сдать тест' }).click();
  await expect(studentPage).toHaveURL(/\/app\/results\//);
  await expect(studentPage.getByTestId('result-item-1')).not.toContainText('Ответ вставлен');
  await expect(studentPage.getByTestId('result-item-2')).toContainText('Ответ вставлен');
  await expect(studentPage.getByRole('main')).toContainText('Выходов со страницы: 3');
});

test('the parent sees the facts on the child’s page', async ({ browser }) => {
  const page = await newPage(browser);
  await signIn(page, family.parentEmail, password);
  await expect(page).toHaveURL(/\/ru\/parent$/);
  await page.goto(`/ru/parent/children/${family.studentId}`);
  const signals = page.getByTestId('signals');
  await expect(signals).toContainText('Признаки замечены: 2 раза');
  // Newest first: the test, then the trainer task. The honest answer is not in the list.
  const rows = signals.getByRole('list').first().locator('> li');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(`Тест «Проверка ${run}»`);
  await expect(rows.nth(0)).toContainText('Ответ вставлен');
  await expect(rows.nth(0)).not.toContainText('после возвращения');
  await expect(rows.nth(0)).toContainText('Выходов со страницы: 3, всего 2 мин');
  await expect(rows.nth(1)).toContainText(topic.title);
  await expect(rows.nth(1)).toContainText('Условие скопировано');
  await expect(rows.nth(1)).toContainText('Ответ вставлен сразу после возвращения');
  await expect(rows.nth(1)).toContainText('Выходов со страницы: 2, всего 2 мин');
  await expect(signals).toContainText('не доказательство');
  await checkPage(page);
});

test('the administrator sees the student in the studio, other staff and parents do not', async ({
  browser,
}) => {
  const admin = `ia-${run}@example.test`;
  const reviewer = `ir-${run}@example.test`;
  await createStaff(admin, password, 'admin', 'Админ');
  await createStaff(reviewer, password, 'reviewer', 'Методист');

  const page = await newPage(browser);
  await signIn(page, admin, password);
  await enrollTotp(page);
  await page.getByRole('link', { name: 'Списывание' }).first().click();
  await expect(page).toHaveURL(/\/studio\/signals$/);
  const student = page
    .getByTestId('signal-students')
    .locator('> li')
    .filter({ hasText: family.username });
  await expect(student).toContainText('Ерасыл · 8 класс');
  await expect(student).toContainText('Признаки замечены: 2 раза');
  await student.locator('summary').first().click();
  await expect(student.getByText('Ответ вставлен сразу после возвращения')).toBeVisible();
  // The result of the test stays with the family.
  await expect(student.getByRole('link')).toHaveCount(0);
  await checkPage(page);

  const other = await newPage(browser);
  await signIn(other, reviewer, password);
  await enrollTotp(other);
  await expect(other.getByRole('link', { name: 'Списывание' })).toHaveCount(0);
  await other.goto('/ru/studio/signals');
  await expect(other).toHaveURL(/\/ru\/studio$/);
  await expect(other.getByTestId('signal-students')).toHaveCount(0);

  const parent = await newPage(browser);
  await signIn(parent, family.parentEmail, password);
  await expect(parent).toHaveURL(/\/ru\/parent$/);
  await parent.goto('/ru/studio/signals');
  await expect(parent).toHaveURL(/\/ru\/parent$/);
});
