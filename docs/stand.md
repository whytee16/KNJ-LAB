# Публичный тестовый стенд (Vercel + Supabase Cloud)

Стенд — это сайт KNJ LAB по ссылке в интернете, чтобы показать его и проверить без установки на компьютер.

**Только выдуманные данные.** По [ADR-0001](adr/0001-kz-data-residency.md) Vercel и Supabase Cloud находятся за рубежом и допустимы только для превью без реальных персональных данных. Реальных учеников и родителей на стенд не приглашаем, регистрация на нём выключена. Платежи не подключены.

Всё бесплатно (бесплатные тарифы Supabase и Vercel). Займёт около 30 минут. Секреты (пароли и ключи) вводятся только на сайтах Supabase, Vercel и GitHub, их не нужно никому пересылать.

## 1. База данных: Supabase

1. Откройте https://supabase.com → **Start your project** → войдите через GitHub.
2. **New project**: имя `knj-lab-stand`, регион **Central EU (Frankfurt)**. Пароль базы создайте кнопкой **Generate a password** и сохраните его (понадобится в шаге 3).
3. Когда проект создастся (1–2 минуты), сохраните три значения:
   - **Адрес проекта**: кнопка **Connect** вверху или **Project Settings → Data API**, вида `https://abcd.supabase.co`.
   - **Строка подключения к базе**: кнопка **Connect** → вкладка **Connection String** → тип **Session pooler**. Скопируйте строку `postgresql://postgres.abcd:[YOUR-PASSWORD]@…pooler.supabase.com:5432/postgres` и замените `[YOUR-PASSWORD]` паролем из пункта 2 (без квадратных скобок).
   - **Ключи**: **Project Settings → API Keys**. Если есть вкладка **Legacy API keys**, берите оттуда `anon` (публичный) и `service_role` (секретный). Если её нет, берите **Publishable key** (`sb_publishable_…`) и **Secret key** (`sb_secret_…`).

## 2. Сайт: Vercel

1. Откройте https://vercel.com → **Sign Up** → **Continue with GitHub**, тариф **Hobby**.
2. **Add New… → Project** → напротив репозитория `KNJ-LAB` нажмите **Import** (если его нет в списке, нажмите **Adjust GitHub App Permissions** и разрешите доступ к нему).
3. **Root Directory** → **Edit** → выберите `apps/web`. Framework определится сам (Next.js).
4. Раскройте **Environment Variables** и добавьте:

| Имя                             | Значение                                                          |
| ------------------------------- | ----------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | адрес проекта Supabase                                            |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `anon` или Publishable key                                        |
| `SUPABASE_SERVICE_ROLE_KEY`     | `service_role` или Secret key                                     |
| `IP_HASH_SALT`                  | любые 32 случайные буквы и цифры (например, из менеджера паролей) |
| `REGISTRATION_ENABLED`          | `false`                                                           |
| `NOINDEX`                       | `true` (стенд не попадёт в поисковики)                            |
| `ENABLE_EXPERIMENTAL_COREPACK`  | `1` (Vercel возьмёт ту же версию pnpm, что в проекте)             |

5. **Deploy**. Через 3–5 минут появится адрес вида `https://knj-lab-xxxx.vercel.app`. Это и есть ссылка на стенд.
6. В Vercel: **Settings → Environment Variables** → добавьте `APP_URL` = этот адрес, затем **Deployments → … → Redeploy**.

После этого Vercel сам обновляет стенд при каждом изменении основной ветки репозитория.

Сервер стенда работает во Франкфурте (`regions` в `apps/web/vercel.json`), рядом с базой Supabase: страница делает до десяти запросов к базе, и через океан каждый из них занимал бы около 0,1 с. Если база переедет в другой регион, поменяйте регион и там.

## 3. Связать вход с адресом стенда

В Supabase: **Authentication → URL Configuration**:

- **Site URL** — адрес стенда (`https://knj-lab-xxxx.vercel.app`);
- **Redirect URLs** → **Add URL** → `https://knj-lab-xxxx.vercel.app/**`.

## 4. Заполнить базу и создать тестовые аккаунты

Адрес проекта Supabase стенда (`ozyskowctmrtkjpklrsf`) уже записан в `.github/workflows/stand-db.yml`. Для другого проекта поменяйте там `STAND_PROJECT_REF`, `STAND_DB_HOST` (Supabase → **Connect** → Session pooler) и `STAND_SUPABASE_URL`.

1. В Supabase: **Project Settings → Database → Reset database password** → **Generate a password** → скопируйте и сохраните пароль.
2. В GitHub откройте репозиторий → **Settings → Secrets and variables → Actions → New repository secret** и добавьте три секрета:

| Имя                      | Значение                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| `STAND_DB_PASSWORD`      | пароль базы из пункта 1                                                                  |
| `STAND_SERVICE_ROLE_KEY` | Supabase → **Project Settings → API Keys → Legacy API keys → service_role** (**Reveal**) |
| `STAND_PASSWORD`         | пароль для тестовых аккаунтов, от 12 символов (придумайте новый)                         |

3. **Actions** → слева **«Тестовый стенд: база данных»** → **Run workflow** → **Run workflow**. Через 2–4 минуты появится зелёная галочка.

Этот же запуск проверяет темы и публикует те, где нет замечаний ([ADR-0022](adr/0022-autopublish.md)). Почасовой проверки на стенде нет: после изменений в студии запустите его ещё раз.

Запуск можно повторять (например, после новых миграций): уже применённое пропускается, аккаунты и черновики не дублируются.

## 5. Аккаунты стенда

Пароль у всех — тот, что вы записали в `STAND_PASSWORD`.

| Роль                             | Логин                        |
| -------------------------------- | ---------------------------- |
| Ученик (9 класс, пропуск на год) | `test.uchenik`               |
| Методист (студия)                | `metodist@stand.knj.invalid` |
| Родитель ученика                 | `roditel@stand.knj.invalid`  |

Методисту при первом входе в студию нужно подключить приложение-аутентификатор (Google Authenticator и т. п.). Как проверять контент, описано в [demo.md](demo.md), разделы 5–6: на стенде всё так же, только вместо `http://localhost:3000` — адрес стенда.

## Ограничения

- Письма (сброс пароля, подтверждение) бесплатная почта Supabase отправляет только участникам проекта Supabase и не больше нескольких в час. Для проверки пользуйтесь готовыми аккаунтами.
- Бесплатный проект Supabase засыпает после 7 дней без посещений. Разбудить — **Restore project** в панели Supabase.
- Тариф Vercel Hobby рассчитан на некоммерческое использование. Для внутреннего показа и аудита этого хватает; для пилота с реальными пользователями нужен хостинг в РК.
- Стенд не для реальных детей и не для продакшна: продакшн будет в облаке РК (ADR-0001).
