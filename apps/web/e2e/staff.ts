import { expect, type Locator, type Page } from '@playwright/test';
import { TOTP } from 'otpauth';
import postgres from 'postgres';

const DB =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

/**
 * Waits until React has hydrated the element. The server HTML is visible earlier: a value typed or
 * a click made before hydration is lost, and the test then fails only when the machine is slow.
 */
export async function hydrated(target: Locator) {
  await expect
    .poll(() => target.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps'))))
    .toBe(true);
}

/** Creates a confirmed account through the Auth admin API and gives it a role (local stack only). */
export async function createStaff(email: string, password: string, role: string, name: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase env is missing (apps/web/.env.local)');
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: name },
    }),
  });
  if (!res.ok) throw new Error(`createStaff failed: ${res.status} ${await res.text()}`);
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    await sql`update public.profiles p set role = ${role}::public.app_role from auth.users u
              where u.id = p.id and u.email = ${email}`;
  } finally {
    await sql.end();
  }
}

export function totpCode(secret: string, offsetSteps = 0): string {
  const totp = new TOTP({ secret, digits: 6, period: 30, algorithm: 'SHA1' });
  return totp.generate({ timestamp: Date.now() + offsetSteps * 30_000 });
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/ru/login');
  await page.getByLabel('E-mail или логин ученика').fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти' }).click();
}

/** First staff login: set up the authenticator and return its secret. */
export async function enrollTotp(page: Page): Promise<string> {
  await expect(page).toHaveURL(/\/ru\/security\/enroll/);
  await page.getByRole('button', { name: 'Подключить приложение' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent())!.trim();
  await page.getByLabel('Код из приложения').fill(totpCode(secret));
  await page.getByRole('button', { name: 'Подтвердить' }).click();
  await expect(page).toHaveURL(/\/ru\/studio/);
  return secret;
}

async function createAuthUser(email: string, password: string, name: string): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: name },
    }),
  });
  if (!res.ok) throw new Error(`createAuthUser failed: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { id: string }).id;
}

/** Parent (with accepted policy) and one student, created directly for tests that need a family. */
export async function createFamily(run: string, password: string) {
  const parentEmail = `family-${run}@example.test`;
  const username = `pupil.${run}`;
  const parentId = await createAuthUser(parentEmail, password, 'Сауле');
  const studentId = await createAuthUser(`${username}@student.knj.invalid`, password, 'Ерасыл');
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    await sql`select public.register_student(${studentId}, ${parentId}, ${username}, 8::smallint, 'Ерасыл', 'dev-0')`;
    await sql`insert into public.consents (subject_profile_id, given_by_profile_id, type, document_version)
              values (${parentId}, ${parentId}, 'pd_processing', 'dev-0')`;
  } finally {
    await sql.end();
  }
  return { parentEmail, username, studentId };
}

/** Published topic fixture (topic content is not what these tests are about). */
export async function createPublishedTopic(slug: string, title: string): Promise<string> {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const [t] = await sql<
      { id: string }[]
    >`insert into public.topics (slug, subject_code) values (${slug}, 'algebra') returning id`;
    await sql`insert into public.topic_drafts (topic_id, locale, title, theory, status) values (${t!.id}, 'ru', ${title}, 'Теория', 'approved')`;
    await sql`insert into public.topic_contents (topic_id, locale, title, theory) values (${t!.id}, 'ru', ${title}, 'Теория')`;
    return t!.id;
  } finally {
    await sql.end();
  }
}

/** Moves the deadline of the student's open test attempts into the past (simulates time running out). */
export async function expireOpenAttempts(studentId: string) {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    await sql`update public.attempts set deadline_at = now() - interval '5 minutes'
              where student_id = ${studentId} and kind = 'test' and finished_at is null`;
  } finally {
    await sql.end();
  }
}

/** Returns a registered lab to a clean draft (links removed) so the lab spec can run repeatedly. */
export async function resetLab(code: string) {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    await sql`delete from public.lab_tasks where lab_id = (select id from public.labs where code = ${code})`;
    await sql`delete from public.lab_topics where lab_id = (select id from public.labs where code = ${code})`;
    // The spec writes this lab's texts itself (the draft importer is limited to other bundles).
    await sql`delete from public.lab_translations where lab_id = (select id from public.labs where code = ${code})`;
    await sql`update public.labs set status = 'draft', is_free_demo = true, published_at = null
              where code = ${code}`;
  } finally {
    await sql.end();
  }
}

/** Published "number" template with a fixed answer (the lab spec is not about the template editor). */
export async function createPublishedNumberTemplate(
  topicId: string,
  statement: string,
  answer: string,
  extra: { figure?: unknown; unit?: string } = {},
): Promise<string> {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const spec = {
      type: 'number',
      params: [],
      constraints: [],
      answer,
      tolerance: {},
      unit: extra.unit ?? 'м',
      ...(extra.figure ? { figure: extra.figure } : {}),
    };
    const [t] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec, status, published_at)
      values (${topicId}, 'number', 'easy', ${sql.json(spec)}, 'published', now()) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${t!.id}, 'ru', ${sql.json({ statement, solution: `S = ${answer} м` })})`;
    await sql`update public.task_templates set status = 'published' where id = ${t!.id}`;
    return t!.id;
  } finally {
    await sql.end();
  }
}

/** Active pass for a student (the admin UI for passes is covered by the practice spec). */
export async function grantPass(studentId: string) {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    await sql`insert into public.entitlements (student_id, ends_at, reason)
              values (${studentId}, now() + interval '15 days', 'e2e')`;
  } finally {
    await sql.end();
  }
}

/** Clean slate for the given AI-draft labs (each spec resets only its own), then the importer runs. */
export async function resetDraftLabsAndImport(labs: { code: string; topic: string }[]) {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    // Links first (several labs can share a topic), then the topics and their templates.
    for (const { code } of labs) {
      await sql`delete from public.lab_tasks where lab_id = (select id from public.labs where code = ${code})`;
      await sql`delete from public.lab_topics where lab_id = (select id from public.labs where code = ${code})`;
      await sql`delete from public.lab_translations where lab_id = (select id from public.labs where code = ${code})`;
    }
    for (const { code, topic } of labs) {
      // Tasks already given to a student hold their template: without this a retry of the spec fails here.
      await sql`delete from public.task_instances where template_id in (
                  select tt.id from public.task_templates tt join public.topics t on t.id = tt.topic_id where t.slug = ${topic})`;
      await sql`delete from public.task_templates where topic_id = (select id from public.topics where slug = ${topic})`;
      await sql`delete from public.topics where slug = ${topic}`;
      await sql`update public.labs set status = 'draft', is_free_demo = false, published_at = null where code = ${code}`;
    }
  } finally {
    await sql.end();
  }
  const { execFileSync } = await import('node:child_process');
  execFileSync(
    process.execPath,
    ['--experimental-strip-types', '--no-warnings', 'scripts/import-drafts.ts'],
    {
      cwd: new URL('../../../', import.meta.url).pathname,
      env: {
        ...process.env,
        DATABASE_URL: DB,
        DRAFT_BUNDLES: labs.map((l) => `physics/${l.code}`).join(','),
      },
    },
  );
}

/**
 * Unpublished topic (draft text only) placed in the default curriculum, with one draft number
 * template: what a staff preview must show and a visitor must not.
 */
export async function createDraftTopicWithTask(
  slug: string,
  title: string,
  statement: string,
  answer: string,
): Promise<string> {
  const sql = postgres(DB, { max: 1, onnotice: () => undefined });
  try {
    const [t] = await sql<
      { id: string }[]
    >`insert into public.topics (slug, subject_code) values (${slug}, 'algebra') returning id`;
    await sql`insert into public.topic_drafts (topic_id, locale, title, theory) values (${t!.id}, 'ru', ${title}, 'Черновая теория')`;
    let [sec] = await sql<{ id: string }[]>`
      select s.id from public.curriculum_sections s join public.curricula c on c.id = s.curriculum_id
      where c.is_default and s.subject_code = 'algebra' and s.grade = 7 order by s.quarter, s.sort limit 1`;
    if (!sec) {
      [sec] = await sql<{ id: string }[]>`
        insert into public.curriculum_sections (curriculum_id, subject_code, grade, quarter)
        select id, 'algebra', 7, 1 from public.curricula where is_default returning id`;
      await sql`insert into public.curriculum_section_translations (section_id, locale, title)
                values (${sec!.id}, 'ru', 'Раздел для проверки')`;
    }
    await sql`insert into public.curriculum_topics (section_id, topic_id, sort) values (${sec!.id}, ${t!.id}, 99)`;
    const spec = { type: 'number', params: [], constraints: [], answer, tolerance: {} };
    const [tpl] = await sql<{ id: string }[]>`
      insert into public.task_templates (topic_id, type, difficulty, spec)
      values (${t!.id}, 'number', 'easy', ${sql.json(spec)}) returning id`;
    await sql`insert into public.task_template_texts (template_id, locale, texts)
              values (${tpl!.id}, 'ru', ${sql.json({ statement, solution: `Ответ ${answer}.` })})`;
    return t!.id;
  } finally {
    await sql.end();
  }
}

/** Ticks the three criteria of the teacher's check (ADR-0016) inside `scope`. */
export async function tickReviewCriteria(scope: Locator) {
  await scope.getByLabel(/^Правильность/).check();
  await scope.getByLabel(/^Сложность/).check();
  await scope.getByLabel(/^Педагогическая ценность/).check();
}

/** Teacher passes an automatically prepared text shown on the page (all three criteria met). */
export async function passAiDraftReview(page: Page) {
  const notice = page.getByTestId('ai-draft');
  await tickReviewCriteria(notice);
  await notice.getByRole('button', { name: 'Сохранить проверку' }).click();
}
