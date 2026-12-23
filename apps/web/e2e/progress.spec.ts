import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { waitForLink } from './mailpit';
import { checkPage } from './page-checks';
import { createFamily, createPublishedNumberTemplate, createPublishedTopic, signIn } from './staff';

// Progress: a solved task moves XP, streak and the achievement; the topic shows what mastery needs;
// after 14 days the daily job writes the parent's report and sends a letter without any data.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'Progress2026x';
const topic = { slug: `progress-${run}`, title: `Прогресс ${run}` };
let family: Awaited<ReturnType<typeof createFamily>>;
let studentPage: Page;
let templateId: string;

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

/** Earlier trainer answers of the student: `ok` of `n` correct, some days ago. */
const history = (n: number, ok: number, daysAgo: number) =>
  db(async (sql) => {
    const [t] = await sql<
      { topic_id: string }[]
    >`select topic_id from public.task_templates where id = ${templateId}`;
    const [r] = await sql<{ id: string }[]>`
      insert into public.trainer_runs (student_id, topic_id, difficulty, status, solved, correct)
      values (${family.studentId}, ${t!.topic_id}, 'easy', 'finished', ${n}, ${ok}) returning id`;
    const [a] = await sql<{ id: string }[]>`
      insert into public.attempts (student_id, kind, trainer_run_id, finished_at)
      values (${family.studentId}, 'trainer', ${r!.id}, now()) returning id`;
    await sql`
      with i as (
        insert into public.task_instances (template_id, template_version, student_id, attempt_id, seed, locale, prompt)
        select ${templateId}, 1, ${family.studentId}, ${a!.id}, g, 'ru', '{}' from generate_series(1, ${n}) g returning id, seed
      )
      insert into public.attempt_answers (attempt_id, instance_id, answer, status, score, time_ms, idempotency_key, created_at)
      select ${a!.id}, id, '"1"', case when seed <= ${ok} then 'correct' else 'wrong' end::public.answer_status,
             case when seed <= ${ok} then 1 else 0 end, 60000, gen_random_uuid(), now() - make_interval(days => ${daysAgo}) from i`;
  });

test.beforeAll(async ({}, testInfo) => {
  use = testInfo.project.use;
  family = await createFamily(run, password);
  const topicId = await createPublishedTopic(topic.slug, topic.title);
  templateId = await createPublishedNumberTemplate(topicId, 'Сколько метров?', '7');
});
test.afterAll(async () => {
  for (const c of contexts) await c.close();
});

test('a new student starts at level 1 with nothing earned', async ({ browser }) => {
  studentPage = await newPage(browser);
  await signIn(studentPage, family.username, password);
  await expect(studentPage).toHaveURL(/\/ru\/app$/);
  await expect(studentPage.getByTestId('level')).toContainText('Уровень 1');
  await expect(studentPage.getByTestId('xp')).toHaveText('0 XP');
  await expect(studentPage.getByTestId('achievement-tasks_10')).toHaveAttribute(
    'data-earned',
    'false',
  );
});

test('the account page shows a student the login, not the technical address', async () => {
  await studentPage.goto('/ru/account');
  const main = studentPage.getByRole('main');
  await expect(main).toContainText(family.username);
  await expect(main).not.toContainText('@');
  await expect(main).toContainText('Пароль меняет родитель');
  await checkPage(studentPage);
});

test('a correct answer moves XP, the streak and the tenth-task achievement', async () => {
  await history(9, 4, 1);
  await studentPage.goto(`/ru/topics/${topic.slug}`);
  const mastery = studentPage.getByTestId('topic-mastery');
  await expect(mastery).toContainText('Как освоить тему');
  await expect(mastery).toContainText('от 10 задач');
  await studentPage.getByTestId('level-easy').getByRole('button', { name: 'Решать' }).click();
  await studentPage.getByLabel('Ответ', { exact: true }).fill('7');
  await studentPage.getByRole('button', { name: 'Проверить' }).click();
  await expect(studentPage.getByText('✓ Верно')).toBeVisible();

  await studentPage.goto('/ru/app');
  await expect(studentPage.getByTestId('solved')).toContainText('10');
  await expect(studentPage.getByTestId('streak')).toContainText('2');
  // 5 correct easy tasks × 5 XP + 20 XP for the achievement.
  await expect(studentPage.getByTestId('xp')).toHaveText('45 XP');
  await expect(studentPage.getByTestId('achievement-tasks_10')).toHaveAttribute(
    'data-earned',
    'true',
  );
  await checkPage(studentPage);
  // 5 of 10 are wrong: the topic is offered for repetition.
  await expect(studentPage.getByTestId('weak-topics')).toContainText(topic.title);
});

test('the daily job is closed to outsiders', async ({ request }) => {
  expect((await request.get('/api/cron/daily')).status()).toBe(404);
  const wrong = { Authorization: 'Bearer wrong-secret-value' };
  expect((await request.get('/api/cron/daily', { headers: wrong })).status()).toBe(404);
  // No payment provider is configured: there is no webhook to attack.
  expect((await request.post('/api/webhooks/payments/testpay', { data: {} })).status()).toBe(404);
});

test('the parent gets the 14-day report and a letter without the child’s data', async ({
  browser,
  request,
}) => {
  await history(8, 6, 10);
  await db(
    (sql) =>
      sql`update public.parent_student_links set created_at = now() - interval '16 days' where student_id = ${family.studentId}`,
  );
  const headers = { Authorization: 'Bearer e2e-only-cron-secret' };
  const res = await request.get('/api/cron/daily', { headers });
  expect(res.status()).toBe(200);
  expect(((await res.json()) as { mailErrors: number }).mailErrors).toBe(0);

  const link = await waitForLink(family.parentEmail, '/parent/reports/');
  const page = await newPage(browser);
  await signIn(page, family.parentEmail, password);
  await expect(page).toHaveURL(/\/ru\/parent$/);
  await page.goto('/ru/account');
  await expect(page.getByRole('main')).toContainText(family.parentEmail);
  await expect(page.getByRole('link', { name: 'Сменить пароль' })).toBeVisible();
  await page.goto('/ru/parent');
  await page.getByRole('link', { name: 'Успехи и отчёты' }).click();
  await expect(page.getByTestId('reports').getByRole('link')).toHaveCount(1);
  await expect(page.getByTestId('weak-topics')).toContainText(topic.title);
  await checkPage(page);
  await page.getByTestId('reports').getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Отчёт за 14 дней');
  expect(new URL(link).pathname).toBe(new URL(page.url()).pathname);
  // Only the answers of the period: 8 solved 10 days ago, the newer ones belong to the next report.
  await expect(page.getByTestId('period-figures')).toContainText('8');
  await expect(page.getByTestId('period-figures')).toContainText('75%');

  await checkPage(page);

  // Another run creates nothing new.
  await request.get('/api/cron/daily', { headers });
  const count = await db(
    (sql) =>
      sql<
        { n: number }[]
      >`select count(*)::int as n from public.parent_reports where student_id = ${family.studentId}`,
  );
  expect(count[0]!.n).toBe(1);
});

test('another parent cannot open the report', async ({ browser }) => {
  const other = await createFamily(`${run}b`, password);
  const page = await newPage(browser);
  await signIn(page, other.parentEmail, password);
  await expect(page).toHaveURL(/\/ru\/parent$/);
  const [r] = await db(
    (sql) =>
      sql<
        { id: string }[]
      >`select id from public.parent_reports where student_id = ${family.studentId}`,
  );
  await page.goto(`/ru/parent/reports/${r!.id}`);
  await expect(page.getByText('Отчёт за 14 дней')).toHaveCount(0);
  await page.goto(`/ru/parent/children/${family.studentId}`);
  await expect(page.getByText('Последние 30 дней')).toHaveCount(0);
});
