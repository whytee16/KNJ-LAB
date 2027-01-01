# API — KNJ LAB

Версия 0.1. Внутренний API — **Server Actions** и **Route Handlers** Next.js. Публичного REST API на MVP нет. Все входные данные валидируются Zod; все ответы об ошибках — в едином формате.

## 1. Общие правила

- Каждое действие начинается с `authz.require(role, …)`; доступ к ученику — `authz.requireStudentAccess(studentId)` (сам ученик или родитель с `active` связью).
- Платный контент — `entitlements.assert(studentId, difficulty)`.
- Мутации с риском повторной отправки принимают `idempotencyKey` (UUID v4 от клиента).
- Rate limit (Postgres, `rate_limit_hit`, [ADR-0005](docs/adr/0005-rate-limiting-in-postgres.md)): лимиты auth — в таблице ниже; submitAnswer — 60/мин на ученика (этап 4); webhooks — без лимита, но с проверкой подписи.
- Ошибка: `{ ok: false, error: { code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION' | 'PAYWALL' | 'RATE_LIMITED' | 'CONFLICT' | 'INTERNAL', messageKey: string, fields?: Record<string,string> } }`. `messageKey` — ключ i18n, не текст.
- Успех: `{ ok: true, data }`.

## 2. Server Actions (по модулям)

### auth / accounts (реализовано, этап 2)

Все действия — Server Actions (`apps/web/src/features/auth/actions.ts`, `features/parent/actions.ts`), формы работают через `useActionState`, ответ — `FormState` с ключами i18n.

| Действие                                                       | Роль           | Описание                                                                                                   | Лимит                          |
| -------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `signIn(identifier, password, next)`                           | гость          | e-mail родителя или логин ученика; общий текст ошибки; редирект на `next` (только тот же язык) или кабинет | 10 / 10 мин на IP и на аккаунт |
| `registerParent(displayName, email, password, consent)`        | гость          | только при `REGISTRATION_ENABLED` и опубликованной политике; письмо подтверждения; согласие в `consents`   | 5 / час на IP                  |
| `requestPasswordReset(email)`                                  | гость          | одинаковый ответ для существующих и несуществующих адресов; ученикам письма не отправляются                | 3 / час на IP и на адрес       |
| `updatePassword(password, confirm)`                            | любой вошедший | после ссылки восстановления                                                                                |                                |
| `acceptPolicy(consent, next)`                                  | parent         | согласие с актуальной версией политики                                                                     |                                |
| `signOut()`                                                    | любой          |                                                                                                            |                                |
| `rememberLocale(locale)`                                       | любой вошедший | сохраняет язык интерфейса в профиле                                                                        |                                |
| `createChild(displayName, username, grade, password, consent)` | parent         | `auth.admin.createUser` → `register_student`; при ошибке созданный логин удаляется; не больше 10 детей     | 10 / сутки на родителя         |
| `setChildPassword(studentId, password, confirm)`               | parent         | только своему ребёнку (`assertParentOf`)                                                                   | 20 / час на родителя           |
| `deleteChild(studentId, confirmUsername)`                      | parent         | удаляет аккаунт ребёнка со всеми данными после ввода логина                                                |                                |

Не реализовано (позже): `inviteChild` (привязка второго родителя), отзыв согласия, изменение профиля.

### learning

| Действие                                                     | Роль           | Описание                                                                                                                                                                                                         |
| ------------------------------------------------------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getCurriculumTree({grade, subject})`                        | все            | дерево текущей программы ученика                                                                                                                                                                                 |
| `getTopic({slug, locale})`                                   | все            | теория/формулы; платные секции — по entitlement                                                                                                                                                                  |
| `startTrainer({topicId, difficulty})`                        | student        | создаёт `trainer_runs`                                                                                                                                                                                           |
| `getNextTask({runId})`                                       | student        | генерирует `task_instances`, возвращает условие без ответа                                                                                                                                                       |
| `submitAnswer({instanceId, answer, timeMs, idempotencyKey})` | student        | проверка на сервере; ответ и решение — только после верного решения (ADR-0025)                                                                                                                                   |
| `startPersonal()`                                            | student        | открывает незаконченный персональный набор или создаёт новый (ADR-0023)                                                                                                                                          |
| `skipTopic({instanceId})`                                    | student        | «мы это ещё не проходили»: только задача новой темы без ответа; тема не предлагается 30 дней                                                                                                                     |
| `startTest({testId})` / `finishTest({attemptId})`            | student        | таймер считается на сервере (`started_at + time_limit`)                                                                                                                                                          |
| `getResult({attemptId})`                                     | student/parent | разбор и рекомендации                                                                                                                                                                                            |
| `reportContentError({instanceId, message})`                  | student        | `content_reports`                                                                                                                                                                                                |
| `toggleFavorite({entityType, entityId})`                     | self           | справочник                                                                                                                                                                                                       |
| `saveLabSession({code, sessionId, params, durationS})`       | student        | параметры проверяются по модели; длительность ≤ времени с начала сессии; лимит `labSave`                                                                                                                         |
| `checkLabAnswer({code, instanceId, answer})`                 | student        | лаборатория набора (ADR-0017): задача ученика, ответ сравнивает модель на сервере; в ответе только статус, типичная ошибка и разрешение показать искомое; запись в `lab_checks`; лимит `labCheck` (30 за 10 мин) |
| `startLabQuestions({code})`                                  | student        | попытка `kind = 'lab'` по вопросам, доступным ученику (без пропуска — лёгкий уровень)                                                                                                                            |
| `saveLab` / `changeLabLink` / `setLabStatus`                 | staff (aal2)   | студия: тексты и параметры, темы и вопросы, публикация (reviewer)                                                                                                                                                |

### parent

Чтение — серверные компоненты через `features/progress/queries.ts`: `studentProgress`, `studentReports`, `reportById` (RLS: только свой ребёнок).

### billing (реализовано, этап 7)

| Действие                                          | Роль        | Описание                                                     |
| ------------------------------------------------- | ----------- | ------------------------------------------------------------ |
| `createOrder`, `cancelOrder`, `requestRefund`     | parent      | цена и срок из БД; без согласия с офертой заказа нет         |
| `confirmOrder`, `resolveRefund`                   | admin, aal2 | номер перевода обязателен; возврат закрывает доступ          |
| `savePlan`, `saveBillingSettings`, `publishLegal` | admin, aal2 | цены, реквизиты, тексты юриста; опубликованная версия вечная |

### studio (реализовано, этап 3)

Server Actions в `apps/web/src/features/studio/*`. Каждое действие проверяет роль и `aal2` в приложении (`actingStaff()`), затем работает от имени пользователя, поэтому RLS и SQL-функции проверяют то же самое ещё раз.

| Действие                                                                                    | Роль             | Описание                                                                 |
| ------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------ |
| `createTopic(slug, subject, title)`                                                         | staff            | тема + черновик RU                                                       |
| `saveTopicDraft(topicId, contentLocale, …)`                                                 | staff            | сохраняет черновик; сообщает об ошибках LaTeX                            |
| `runTopicWorkflow(intent = submit / publish / requestChanges / unpublish)`                  | staff / reviewer | переходы статуса; публикация и отправка запрещены при ошибках в формулах |
| `createFormula`, `saveFormula`, `setFormulaStatus`, `deleteFormula`                         | staff / reviewer | формулы справочника; LaTeX и обозначения проверяются до сохранения       |
| `addSection`, `renameSection`, `moveSection`, `deleteSection`, `attachTopic`, `detachTopic` | reviewer, admin  | редактор КТП                                                             |
| `findUser(email)`, `changeRole(userId, role)`                                               | admin            | роли сотрудников; аудит                                                  |

### security (этап 3)

`startEnrollment()` (QR-код и секрет TOTP), `confirmEnrollment(factorId, code)`, `verifyMfa(code)` — лимит 10 попыток за 10 минут на пользователя.

### public content (этап 3)

`toggleFavorite(formulaId)` — любой вошедший пользователь. Чтение тем, каталога и справочника — Server Components от имени посетителя (RLS отдаёт только опубликованное).

### practice и tests (этап 4)

Ученик (`src/features/practice/actions.ts`, `src/features/tests/actions.ts`):

| Действие                                                   | Описание                                                                                                                                      | Лимит             |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `startTrainer(slug, level)`                                | создаёт или продолжает серию; платный уровень — только с пропуском                                                                            |                   |
| `submitAnswer(instanceId, answer, timeMs, idempotencyKey)` | проверка на сервере; повтор с тем же ключом или второй ответ на задачу возвращает сохранённый результат; нераспознанный ввод не засчитывается | 60/мин на ученика |
| `reportTaskError(instanceId, message)`                     | сообщение в очередь методиста                                                                                                                 | 10/час            |
| `startTest(testId)`                                        | продолжает незавершённую попытку или создаёт новую и выдаёт все задания; при ошибке попытка удаляется                                         |                   |
| `submitTest(attemptId, answers)`                           | сдаёт один раз (попытка «захватывается» до проверки); после срока + 60 с ответы не принимаются                                                |                   |

Страница прохождения сама закрывает попытку, если срок экзамена истёк. Результат (`/app/results/[id]`) видят ученик и его родитель: доступ проверяет RLS, ключи читаются сервисной ролью только после этого.

Студия: `saveTaskTemplate` (сохранение + прогон 50 вариантов), `setTaskTemplateStatus` (отправка и публикация только при успешном прогоне), `deleteTaskTemplate`, `saveTest`, `setTestStatus` (нужны опубликованные шаблоны для каждого уровня области), `setReportStatus`; admin: `grantPass`, `revokePass`.

## 3. Route Handlers

| Метод и путь                                   | Назначение                        |
| ---------------------------------------------- | --------------------------------- |
| `POST /api/webhooks/payments/[provider]`       | приём уведомлений провайдера      |
| `GET /api/health`, `GET /api/health?ready`     | процесс жив; доступна ли база     |
| `GET /api/cron/daily`                          | Bearer `CRON_SECRET`, иначе 404   |
| `GET /api/reference/search?q=&subject=&grade=` | поиск по справочнику (кэшируемый) |

## 4. Контракт платёжного провайдера

Интерфейс — `apps/web/src/server/payments/provider.ts` (`createPayment`, `verifyWebhook`, `fetchStatus`), порядок подключения — [docs/payments.md](docs/payments.md).

Webhook: сырое тело (до 64 КБ) → проверка подписи, иначе 401 → `apply_payment_event`. Повтор → 200 без действий; неверная сумма → доступ не открыт, ошибка видна администратору; ошибка БД → 500, провайдер повторит. Незнакомый провайдер → 404. Поддельного адаптера в коде нет: события в тестах подаются напрямую.

## 5. Интерфейсы прочих провайдеров

```ts
interface FiscalProvider {
  issueReceipt(p: {
    paymentId: string;
    amountKzt: number;
    item: string;
  }): Promise<{ fiscalId: string; url: string }>;
}
interface Mailer {
  send(m: { to: string; template: string; locale: string; data: object }): Promise<void>;
}
interface TtsProvider {
  synthesize(t: {
    text: string;
    locale: string;
    voice: string;
  }): Promise<{ audio: Uint8Array; mime: string }>;
}
```
