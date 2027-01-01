import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import { checkPage } from './page-checks';
import { createFamily, createPublishedTopic, hydrated, signIn } from './staff';

// Personal practice (ADR-0023): the first set checks different topics, a mistake comes back with
// other numbers, the weak topic is found, and the mistakes page explains what went wrong.
test.describe.configure({ mode: 'serial' });

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const password = 'Personal2026x';
const title = (name: string) => `${name} ${run}`;
let family: Awaited<ReturnType<typeof createFamily>>;
let context: BrowserContext;
let page: Page;
let sectionId: string;

async function db<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    return await fn(sql);
  } finally {
    await sql.end();
  }
}

test.beforeAll(async ({ browser }, testInfo) => {
  family = await createFamily(run, password);
  const topics: string[] = [];
  for (const name of ['Слабая', 'Сильная', 'Будущая'])
    topics.push(await createPublishedTopic(`personal-${topics.length}-${run}`, title(name)));
  await db(async (sql) => {
    // Grade 11 keeps this student apart from the topics other specs publish.
    await sql`update public.student_profiles set grade = 11 where profile_id = ${family.studentId}`;
    const [s] = await sql<{ id: string }[]>`
      insert into public.curriculum_sections (curriculum_id, subject_code, grade, quarter, sort)
      select id, 'algebra', 11, 1, 900 from public.curricula where is_default returning id`;
    sectionId = s!.id;
    for (const [i, topic] of topics.entries()) {
      await sql`insert into public.curriculum_topics (section_id, topic_id, sort) values (${sectionId}, ${topic}, ${i})`;
      const spec = {
        type: 'number',
        params: [{ name: 'a', kind: 'int', min: 11, max: 99 }],
        constraints: [],
        answer: 'a',
        tolerance: {},
      };
      const [t] = await sql<{ id: string }[]>`
        insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
        values (${topic}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
      await sql`insert into public.task_template_texts (template_id, locale, texts)
                values (${t!.id}, 'ru', ${sql.json({ statement: 'Запишите число {{a}}.', solution: 'Это {{a}}.' })})`;
    }
  });
  context = await browser.newContext(testInfo.project.use);
  page = await context.newPage();
  await signIn(page, family.username, password);
});
test.afterAll(async () => {
  await context.close();
  // The section must not show up for students of other specs.
  await db((sql) => sql`delete from public.curriculum_sections where id = ${sectionId}`);
});

const reason = () => page.getByTestId('task-reason');
async function answer(correct: boolean) {
  const statement = page.getByRole('main').getByText(/Запишите число \d+/);
  const value = Number((await statement.textContent())!.match(/\d+/)![0]);
  const field = page.getByLabel('Ответ', { exact: true });
  await hydrated(field);
  await field.fill(String(correct ? value : -value));
  await page.getByRole('button', { name: 'Проверить' }).click();
  await expect(page.getByText(correct ? '✓ Верно' : '✗ Неверно')).toBeVisible();
}

test('a new student is offered diagnostics', async () => {
  await expect(page).toHaveURL(/\/ru\/app$/);
  const card = page.getByTestId('personal-card');
  await expect(card).toContainText('Сначала проверим разные темы');
  await card.getByRole('button', { name: 'Найти слабые места' }).click();
  await expect(page).toHaveURL(/\/ru\/app\/practice$/);
  await expect(page.getByTestId('set-progress')).toHaveText('Задача 1 из 10');
  await expect(reason()).toHaveText('Проверяем тему');
  await checkPage(page);
});

test('the set finds the weak topic and brings the mistake back', async () => {
  test.slow();
  const reasons: string[] = [];
  let skipped = false;
  for (let n = 1; n <= 10; n++) {
    await expect(page.getByTestId('set-progress')).toHaveText(`Задача ${n} из 10`);
    if (await page.getByText(title('Будущая')).count()) {
      // A topic not taught yet is withdrawn and does not use up a task of the set.
      await page.getByRole('button', { name: 'Мы это ещё не проходили' }).click();
      await expect(page.getByText(title('Будущая'))).toHaveCount(0);
      await expect(page.getByTestId('set-progress')).toHaveText(`Задача ${n} из 10`);
      skipped = true;
    }
    const weak = (await page.getByText(title('Слабая')).count()) > 0;
    reasons.push(`${weak ? 'weak' : 'strong'}: ${await reason().textContent()}`);
    await answer(!weak);
    if (weak && n === 1) {
      await expect(page.getByTestId('slip')).toContainText('потерян знак');
      await expect(page.getByTestId('after-mistake')).toContainText('в два разных дня');
      await checkPage(page);
    }
    await page.getByRole('button', { name: n < 10 ? 'Дальше' : 'Закончить набор' }).click();
  }
  expect(skipped).toBe(true);
  expect(reasons).toContain('weak: Работа над ошибкой');
  expect(reasons).toContain('weak: Слабая тема');
  expect(reasons).not.toContain('strong: Работа над ошибкой');
  await expect(page.getByTestId('set-summary')).toContainText(/Верно \d из 10/);
  await expect(page.getByTestId('personal-weak')).toContainText(title('Слабая'));
  await expect(page.getByTestId('personal-weak')).not.toContainText(title('Сильная'));
  await checkPage(page);
});

test('the mistakes page shows the answer and when it comes back, not the right answer', async () => {
  await page.getByRole('link', { name: 'Все ошибки' }).click();
  await expect(page).toHaveURL(/\/ru\/app\/practice\/mistakes$/);
  await expect(page.getByTestId('mistakes-count')).toContainText('1 открытая ошибка');
  const card = page.getByTestId('mistake');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(title('Слабая'));
  await expect(card).toContainText('Вернётся в ближайших наборах');
  await expect(card).not.toContainText('Правильный ответ');
  await expect(card).not.toContainText('Решение');
  await checkPage(page);
});

test('correct answers on two different days fix the mistake', async () => {
  const older = (days: number) =>
    db(
      (
        sql,
      ) => sql`update public.attempt_answers a set created_at = a.created_at - make_interval(days => ${days})
                    from public.attempts t where t.id = a.attempt_id and t.student_id = ${family.studentId}`,
    );
  await older(3);
  await page.getByRole('button', { name: 'Начать набор' }).click();
  await expect(reason()).toHaveText('Работа над ошибкой');
  await answer(true);
  await page.goto('/ru/app/practice/mistakes');
  await expect(page.getByTestId('mistake')).toContainText('Один раз уже решено верно');
  await older(1);
  await page.getByRole('button', { name: 'Продолжить набор' }).click();
  // The topic has one task here, so its next correct answer is the second day of the mistake,
  // whether it is given as a mistake or as a weak topic.
  await expect(page.getByTestId('set-progress')).toHaveText('Задача 2 из 10');
  const weak = page.getByText(title('Слабая'));
  for (let n = 2; n < 10 && !(await weak.count()); n++) {
    await answer(true);
    await page.getByRole('button', { name: 'Дальше' }).click();
    await expect(page.getByTestId('set-progress')).toHaveText(`Задача ${n + 1} из 10`);
  }
  await answer(true);
  await page.goto('/ru/app/practice/mistakes');
  await expect(page.getByTestId('mistakes-count')).toContainText('Открытых ошибок нет');
  await expect(page.getByTestId('mistakes-count')).toContainText('Исправлено за 60 дней: 1');
});

test('a parent cannot open the pages of the student', async ({ browser }) => {
  const ctx = await browser.newContext();
  const parent = await ctx.newPage();
  await signIn(parent, family.parentEmail, password);
  await expect(parent).toHaveURL(/\/ru\/parent$/);
  await parent.goto('/ru/app/practice/mistakes');
  await expect(parent).toHaveURL(/\/ru\/parent$/);
  await ctx.close();
});
