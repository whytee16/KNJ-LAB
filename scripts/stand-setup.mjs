#!/usr/bin/env node
// Prepares the public TEST STAND database (Supabase Cloud project with fake data only, see docs/stand.md).
// Safe to run again: migrations already applied are skipped, drafts and accounts are never duplicated.
// Normally started from GitHub → Actions → «Тестовый стенд: база данных» (.github/workflows/stand-db.yml).
//
// Environment:
//   STAND_DB_URL          Postgres connection string of the stand (Supabase «Session pooler»), or
//   STAND_PROJECT_REF + STAND_DB_HOST + STAND_DB_PASSWORD  the same in parts
//   STAND_SUPABASE_URL    https://<project>.supabase.co
//   STAND_SERVICE_ROLE_KEY  service_role key of the stand project (server only)
//   STAND_PASSWORD        password for the test accounts (≥ 12 characters, not the public demo one)
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import postgres from 'postgres';

const root = join(import.meta.dirname, '..');
const ACCOUNTS = {
  student: { login: 'test.uchenik', name: 'Тестовый ученик', grade: 9 },
  parent: { email: 'roditel@stand.knj.invalid', name: 'Тестовый родитель' },
  reviewer: { email: 'metodist@stand.knj.invalid', name: 'Тестовый методист' },
};

const fail = (msg) => {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
};
const say = (msg) => console.log(`\n▶ ${msg}`);

// Either a full connection string, or the project ref + pooler host + database password.
const REF = process.env.STAND_PROJECT_REF?.trim();
const DB_URL =
  process.env.STAND_DB_URL?.trim() ||
  (REF && process.env.STAND_DB_PASSWORD
    ? `postgresql://postgres.${REF}:${encodeURIComponent(process.env.STAND_DB_PASSWORD)}@${process.env.STAND_DB_HOST}:5432/postgres`
    : undefined);
const API_URL = process.env.STAND_SUPABASE_URL?.trim().replace(/\/+$/, '');
const SERVICE_KEY = process.env.STAND_SERVICE_ROLE_KEY?.trim();
const PASSWORD = process.env.STAND_PASSWORD ?? '';

if (!DB_URL || !API_URL || !SERVICE_KEY)
  fail(
    'Не заданы строка подключения к базе (STAND_DB_URL или STAND_DB_PASSWORD), STAND_SUPABASE_URL или STAND_SERVICE_ROLE_KEY.',
  );
if (!/^postgres(ql)?:\/\//.test(DB_URL)) fail('STAND_DB_URL должен начинаться с postgresql://');
if (DB_URL.includes('[YOUR-PASSWORD]'))
  fail('В STAND_DB_URL вместо [YOUR-PASSWORD] нужно вставить пароль базы.');
if (!/^https:\/\//.test(API_URL)) fail('STAND_SUPABASE_URL должен начинаться с https://');
if (PASSWORD.length < 12 || PASSWORD === 'Demo2026knj')
  fail('STAND_PASSWORD: нужен свой пароль длиной от 12 символов (не пароль локального демо).');

function run(cmd, args, env = {}) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status !== 0) fail(`Команда не выполнилась: ${cmd} ${args[0]} …`);
}

// 1. Schema
say('Применяю миграции базы…');
run('pnpm', ['exec', 'supabase', 'db', 'push', `--remote=${DB_URL}`, '--include-all', '--yes']);

const sql = postgres(DB_URL, { max: 1, onnotice: () => {}, prepare: false });
try {
  // 2. Development legal drafts (registration requires some published document)
  const [{ n }] = await sql`select count(*)::int as n from public.legal_documents`;
  if (n === 0) {
    say('Загружаю черновики юридических текстов (помечены как черновики для разработки)…');
    await sql.file(join(root, 'supabase/seed.sql'));
  }

  // 3. Learning drafts (ai_draft; published by step 4 once they pass the checks)
  say('Загружаю учебные черновики…');
  run('node', ['--experimental-strip-types', '--no-warnings', 'scripts/import-drafts.ts'], {
    DATABASE_URL: DB_URL,
  });

  // 4. Topics are checked and published without a person (ADR-0022)
  say('Проверяю темы и публикую то, что прошло проверку…');
  run('node', ['--experimental-strip-types', '--no-warnings', 'scripts/autopublish.ts'], {
    DATABASE_URL: DB_URL,
  });

  // 5. Test accounts (created once)
  say('Проверяю тестовые аккаунты…');
  const existing = async (email) =>
    (await sql`select id from auth.users where email = ${email}`)[0]?.id;
  const createUser = async (email, name) => {
    const found = await existing(email);
    if (found) return { id: found, created: false };
    const res = await fetch(`${API_URL}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        apikey: SERVICE_KEY,
        // New-style secret keys (sb_secret_…) are not JWTs and go only in `apikey`.
        ...(SERVICE_KEY.startsWith('sb_') ? {} : { Authorization: `Bearer ${SERVICE_KEY}` }),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        password: PASSWORD,
        email_confirm: true,
        user_metadata: { display_name: name },
      }),
    });
    if (!res.ok) fail(`Не удалось создать ${email}: ${res.status} ${await res.text()}`);
    return { id: (await res.json()).id, created: true };
  };

  const parent = await createUser(ACCOUNTS.parent.email, ACCOUNTS.parent.name);
  if (parent.created)
    await sql`insert into public.consents (subject_profile_id, given_by_profile_id, type, document_version) values (${parent.id}, ${parent.id}, 'pd_processing', 'dev-0')`;

  const student = await createUser(
    `${ACCOUNTS.student.login}@student.knj.invalid`,
    ACCOUNTS.student.name,
  );
  if (student.created) {
    await sql`select public.register_student(${student.id}, ${parent.id}, ${ACCOUNTS.student.login}, ${ACCOUNTS.student.grade}::smallint, ${ACCOUNTS.student.name}, 'dev-0')`;
    await sql`insert into public.entitlements (student_id, ends_at, reason) values (${student.id}, now() + interval '365 days', 'Тестовый стенд')`;
  }

  const reviewer = await createUser(ACCOUNTS.reviewer.email, ACCOUNTS.reviewer.name);
  if (reviewer.created)
    await sql`update public.profiles set role = 'reviewer' where id = ${reviewer.id}`;
} finally {
  await sql.end();
}

console.log(`
✔ База стенда готова. Аккаунты (пароль — тот, что вы задали в секрете STAND_PASSWORD):
  Ученик:   ${ACCOUNTS.student.login}
  Методист: ${ACCOUNTS.reviewer.email}
  Родитель: ${ACCOUNTS.parent.email}
`);
