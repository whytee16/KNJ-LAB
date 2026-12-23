import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { waitForLink } from './mailpit';
import { checkPage } from './page-checks';
import { createFamily, createStaff, enrollTotp, signIn } from './staff';

// Selling access without a payment provider: the admin opens the sale (price, offer, transfer
// details), the parent orders, the admin confirms the transfer, the pass opens; then a refund.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'Billing2026x';
const admin = `ba-${run}@example.test`;
let family: Awaited<ReturnType<typeof createFamily>>;
let adminPage: Page;
let parentPage: Page;
let number: string;

const contexts: BrowserContext[] = [];
let use: object;
async function newPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext(use);
  contexts.push(ctx);
  return ctx.newPage();
}
async function db<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    return await fn(sql);
  } finally {
    await sql.end();
  }
}
/** The sale settings are global: the spec starts and ends with a closed sale. */
const closeSale = () =>
  db(async (sql) => {
    await sql`update public.plans set is_active = false`;
    await sql`update public.billing_settings set manual_enabled = false`;
    await sql`delete from public.legal_documents where type = 'offer'`;
  });

test.beforeAll(async ({}, testInfo) => {
  use = testInfo.project.use;
  await closeSale();
  await createStaff(admin, password, 'admin', 'Админ');
  family = await createFamily(run, password);
});
test.afterAll(async () => {
  await closeSale();
  for (const c of contexts) await c.close();
});

test('the sale is closed until the admin opens it', async ({ browser }) => {
  parentPage = await newPage(browser);
  await signIn(parentPage, family.parentEmail, password);
  await expect(parentPage).toHaveURL(/\/ru\/parent$/);
  await parentPage.goto('/ru/parent/billing');
  await expect(
    parentPage.getByText('Продажа доступа ещё не открыта.', { exact: false }),
  ).toBeVisible();
  await expect(parentPage.getByTestId('order-form')).toHaveCount(0);
  await expect(parentPage.getByTestId(`access-${family.username}`)).toContainText('бесплатный');
});

test('the admin sets a price, publishes the offer and switches transfers on', async ({
  browser,
}) => {
  adminPage = await newPage(browser);
  await signIn(adminPage, admin, password);
  await enrollTotp(adminPage);
  await adminPage.goto('/ru/studio/billing');
  await expect(adminPage.getByTestId('billing-blockers').getByRole('listitem')).toHaveCount(3);

  // The year has no price yet: it cannot go on sale.
  const year = adminPage.getByTestId('plan-365');
  await year.getByLabel('Цена, ₸').fill('');
  await year.getByLabel('В продаже').check();
  await year.getByRole('button', { name: 'Сохранить' }).click();
  await expect(year.getByText('Без цены тариф нельзя включить.', { exact: false })).toBeVisible();

  const month = adminPage.getByTestId('plan-30');
  await month.getByLabel('Цена, ₸').fill('1990');
  await month.getByLabel('В продаже').check();
  await month.getByRole('button', { name: 'Сохранить' }).click();
  await expect(month.getByText('Сохранено.')).toBeVisible();

  const settings = adminPage.locator('section[aria-labelledby="settings"]');
  await settings.getByLabel('Принимать оплату переводом').check();
  await settings
    .getByLabel('Реквизиты и инструкция для родителя')
    .fill('Получатель: ТОО «Тест», счёт KZ00TEST');
  await settings.getByRole('button', { name: 'Сохранить' }).click();
  await expect(settings.getByText('Сохранено.')).toBeVisible();

  await adminPage.goto('/ru/studio/legal');
  await expect(adminPage.getByTestId('legal-offer')).toContainText('Без оферты продажа закрыта.');
  await checkPage(adminPage);
  await adminPage.getByLabel('Документ', { exact: true }).selectOption('offer');
  await adminPage.getByLabel('Версия').fill(`e2e-${run}`);
  await adminPage.getByLabel('Название на русском').fill('Публичная оферта (тест)');
  await adminPage
    .getByLabel('Текст на русском')
    .fill('Текст для автоматической проверки. '.repeat(5));
  await adminPage.getByRole('button', { name: 'Опубликовать' }).click();
  // Without the lawyer's approval nothing is published, and the text stays in the form.
  await expect(adminPage.getByText('Подтвердите, что текст согласован с юристом.')).toBeVisible();
  await expect(adminPage.getByLabel('Название на русском')).toHaveValue('Публичная оферта (тест)');
  await adminPage.getByLabel('Текст подготовлен юристом и согласован').check();
  await adminPage.getByRole('button', { name: 'Опубликовать' }).click();
  await expect(adminPage.getByText('Документ опубликован.')).toBeVisible();

  await adminPage.goto('/ru/studio/billing');
  await expect(adminPage.getByText('Продажа открыта.')).toBeVisible();
});

test('a visitor sees the price on the home page', async ({ browser }) => {
  const page = await newPage(browser);
  await page.goto('/ru');
  await expect(page.getByTestId('plans')).toContainText(/1\s990 ₸/);
});

test('the parent orders; the order itself opens nothing', async () => {
  await parentPage.goto('/ru/parent/billing');
  const form = parentPage.getByTestId('order-form');
  await form.getByRole('button', { name: 'Оформить заказ' }).click();
  await expect(form.getByText('Подтвердите согласие с офертой.')).toBeVisible();
  await form.getByLabel('Я принимаю условия', { exact: false }).check();
  await form.getByRole('button', { name: 'Оформить заказ' }).click();
  await expect(form.getByText('Заказ оформлен.', { exact: false })).toBeVisible();
  const order = parentPage.locator('[data-testid^="order-"]').filter({ hasText: 'Ждёт оплаты' });
  await expect(order).toContainText('счёт KZ00TEST');
  await checkPage(parentPage);
  number = (await order.getAttribute('data-testid'))!.replace('order-', '');
  await expect(parentPage.getByTestId(`access-${family.username}`)).toContainText('бесплатный');
});

test('the admin confirms the transfer and the pass opens', async () => {
  await adminPage.goto('/ru/studio/billing');
  const order = adminPage.getByTestId(`pending-${number}`);
  await checkPage(adminPage);
  await order.getByRole('button', { name: 'Деньги пришли, открыть доступ' }).click();
  await expect(order.getByText('Укажите номер или дату перевода.')).toBeVisible();
  await order.getByLabel('Номер или дата перевода').fill('выписка 15');
  await order.getByRole('button', { name: 'Деньги пришли, открыть доступ' }).click();
  await expect(order).toHaveCount(0);

  await parentPage.reload();
  await expect(parentPage.getByTestId(`access-${family.username}`)).toContainText(
    'Полный доступ до',
  );
  await expect(parentPage.getByTestId(`order-${number}`)).toContainText('Оплачен');
});

test('a reminder comes before the end', async ({ request }) => {
  await db(
    (sql) =>
      sql`update public.entitlements set starts_at = now() - interval '28 days', ends_at = now() + interval '2 days' where student_id = ${family.studentId}`,
  );
  const headers = { Authorization: 'Bearer e2e-only-cron-secret' };
  expect((await request.get('/api/cron/daily', { headers })).status()).toBe(200);
  await waitForLink(family.parentEmail, '/parent/billing');
});

test('a refund closes the pass', async () => {
  const order = parentPage.getByTestId(`order-${number}`);
  await order.getByText('Вернуть деньги').click();
  await order.getByLabel('Причина возврата').fill('Не подошло расписание');
  await order.getByRole('button', { name: 'Отправить заявку' }).click();
  await expect(order.getByText('Заявка на возврат на рассмотрении.')).toBeVisible();

  await adminPage.goto('/ru/studio/billing');
  const refund = adminPage.getByTestId(`refund-${number}`);
  await expect(refund).toContainText('Не подошло расписание');
  await refund.getByLabel('Сумма возврата, ₸').fill('5000');
  await refund.getByRole('button', { name: 'Деньги возвращены, закрыть доступ' }).click();
  await expect(refund.getByText('Проверьте сумму', { exact: false })).toBeVisible();
  await refund.getByLabel('Сумма возврата, ₸').fill('1990');
  await refund.getByRole('button', { name: 'Деньги возвращены, закрыть доступ' }).click();
  await expect(refund).toHaveCount(0);

  await parentPage.reload();
  await expect(parentPage.getByTestId(`order-${number}`)).toContainText('Возвращён');
  await expect(parentPage.getByTestId(`access-${family.username}`)).toContainText('бесплатный');
});

test('students and other staff do not reach the sales page', async ({ browser }) => {
  const page = await newPage(browser);
  await signIn(page, family.username, password);
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto('/ru/studio/billing');
  await expect(page).toHaveURL(/\/ru\/app$/);
  await page.goto('/ru/parent/billing');
  await expect(page).toHaveURL(/\/ru\/app$/);
});
