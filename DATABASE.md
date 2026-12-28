# DATABASE — KNJ LAB

Версия 0.1 · предварительная схема. PostgreSQL 17, все изменения — только миграциями (`supabase/migrations`). Все таблицы в схеме `public` с включённым RLS; служебные — в `private`.

Соглашения: `id uuid primary key default gen_random_uuid()`, `created_at/updated_at timestamptz`, `locale` ∈ `('ru','kk')` (расширяемый enum `app_locale`), деньги — `amount_kzt integer` (тарифы в целых тенге; если провайдер оперирует тиынами — конвертация в адаптере).

## 1. Enums

```
app_role:        student | parent | content_manager | reviewer | admin | support
app_locale:      ru | kk            (en добавится миграцией)
difficulty:      easy | medium | sufficient | hard
content_status:  draft | in_review | published | archived
translation_status: draft | machine | in_review | approved
task_type:       single_choice | multi_choice | number | formula | cloze_word | cloze_formula | matching | ordering | geometry | physics_calc
payment_status:  created | pending | succeeded | failed | canceled | refunded | partially_refunded
link_status:     pending | active | revoked
```

## 2. Идентичность и согласия (реализовано, этап 2)

Миграция: `supabase/migrations/20261121120000_identity_and_access.sql`. Тесты: `supabase/tests/*.test.sql` (pgTAP).

| Таблица                | Ключевые поля                                                                                                               | Примечания                                                                      |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `profiles`             | `id` (=auth.users.id), `role app_role`, `display_name` (1–60), `locale`, `timezone`                                         | клиент может менять только `display_name`, `locale`, `timezone` (column grants) |
| `student_profiles`     | `profile_id`, `username` UNIQUE (`^[a-z0-9][a-z0-9_.]{2,31}$`), `grade 7..11`                                               | без e-mail, телефона, фото, ИИН; класс меняет родитель                          |
| `parent_student_links` | PK(`parent_id`, `student_id`), `status active/revoked`, `revoked_at`                                                        | пишет только сервер                                                             |
| `legal_documents`      | `type` (pd_processing, child_pd_processing, offer, terms), `version`, `locale`, `title`, `body`, `is_draft`, `published_at` | читают все опубликованное; черновики только в dev-seed                          |
| `consents`             | `subject_profile_id`, `given_by_profile_id`, `type`, `document_version`, `given_at`, `revoked_at`, `ip_hash`                | пишет только сервер; IP хранится только как солёный хэш                         |
| `audit_logs`           | `actor_id`, `action`, `entity`, `entity_id`, `details`, `at`                                                                | append-only: триггер запрещает UPDATE/DELETE/TRUNCATE даже владельцу            |
| `private.rate_limits`  | `key`, `window_start`, `hits`                                                                                               | фиксированное окно; ключи — хэши                                                |

Функции:

- `private.handle_new_user()` — триггер на `auth.users`: **любой** новый аккаунт получает профиль с ролью `parent`. Метаданные роль не выдают (admin API GoTrue пишет `app_metadata` отдельным запросом после INSERT, а `user_metadata` — ввод клиента).
- `public.register_student(...)` — только `service_role`: в одной транзакции превращает свежий (< 10 мин), ничем не связанный аккаунт в ученика данного родителя, создаёт профиль ученика, связь и согласие законного представителя. Проверяет, что версия согласия опубликована.
- `public.write_audit(...)`, `public.rate_limit_hit(...)` — только `service_role`.
- `private.current_app_role()`, `private.is_admin()`, `private.is_parent_of(uuid)` — хелперы для RLS (`security definer`, фиксированный `search_path`); схема `private` не публикуется через PostgREST.
- Смена `profiles.role` автоматически пишется в `audit_logs`.

## 3. Учебная программа и темы (реализовано, этап 3)

Миграция: `supabase/migrations/20261122090000_content_core.sql`. Тесты: `supabase/tests/02_content_access.test.sql`.

| Таблица                                                   | Ключевые поля                                                                                                                                      | Доступ                                             |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `subjects` + `subject_translations`                       | `code` (algebra, geometry, physics), `sort`; `name` по языкам                                                                                      | справочные данные миграции; читают все             |
| `curricula` + `curriculum_translations`                   | `code`, `academic_year`, `is_default` (одна программа по умолчанию)                                                                                | читают все; пишут reviewer/admin с aal2            |
| `curriculum_sections` + `curriculum_section_translations` | `curriculum_id`, `subject_code`, `grade 7..11`, `quarter 1..4`, `sort`; `title` по языкам                                                          | читают все; пишут reviewer/admin с aal2            |
| `curriculum_topics`                                       | PK(`section_id`, `topic_id`), `sort`                                                                                                               | то же                                              |
| `topics`                                                  | `slug` (kebab-case, UNIQUE), `subject_code`, `created_by`                                                                                          | видна всем после публикации хотя бы на одном языке |
| `topic_contents`                                          | PK(`topic_id`, `locale`), `title`, `summary`, `objectives[]`, `theory` (Markdown + LaTeX), `mistakes[]`, `version`, `published_at`, `published_by` | читают все; пишет только `publish_topic()`         |
| `topic_drafts`                                            | те же поля + `status` (draft / in_review / approved), `is_machine_translation`, `review_note`, `submitted_at`, `reviewed_by`                       | только сотрудники; статус меняют только функции    |

Распределение тем по четвертям **не заполняется автоматически**: структуру вводит методист в студии (`/studio/curriculum`). Модель — фиксированные уровни «предмет + класс + четверть → раздел → темы» вместо произвольного дерева `curriculum_nodes` из первоначального плана: проще редактировать и проверять.

Рабочий процесс темы (по каждому языку отдельно): черновик → `submit_topic_draft()` → `publish_topic()` (копирует черновик в `topic_contents`, версия +1) или `request_topic_changes()` (возврат с замечанием). Любое изменение текста черновика триггером возвращает его в `draft`; опубликованная версия при этом не меняется, пока методист не опубликует новую. `unpublish_topic()` снимает язык с публикации.

## 4. Справочник (реализовано, этап 3)

| Таблица                | Ключевые поля                                                                                                    | Доступ                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `formulas`             | `code` UNIQUE, `subject_code`, `grade_from..grade_to`, `latex`, `status` (draft / in_review / published)         | опубликованные читают все; автор правит только черновик; методист — всегда |
| `formula_translations` | PK(`formula_id`, `locale`), `name`, `description`, `variables` jsonb `[{symbol, meaning, unit}]`; trigram-индекс | как у формулы                                                              |
| `favorites`            | PK(`profile_id`, `formula_id`)                                                                                   | только свои строки, только опубликованные формулы                          |

Статус формулы меняет `set_formula_status()`: автор может только отправить черновик на проверку, остальное — методист. Для формул выбрана модель «статус в строке» (в отличие от тем): справочные формулы редко меняются, а исправление опубликованной формулы выполняет методист.

Константы, единицы и таблицы справочника — следующие итерации (та же модель, что у формул).

## Роли сотрудников и второй фактор (этап 3)

- `private.is_staff()`, `private.can_review()`, `private.has_aal2()`; все записи сотрудников в политиках и функциях требуют `aal2` (TOTP подтверждён в текущей сессии).
- `set_user_role()` — только admin с aal2; нельзя менять свою роль и роли учеников.
- `find_user_by_email()` — только `service_role` (поиск пользователя в админке после проверки прав в приложении).

## 5. Задачи, тренажёр, тесты, пропуска (реализовано, этап 4)

Миграция: `supabase/migrations/20261123090000_practice.sql`. Тесты: `supabase/tests/03_practice_access.test.sql`.

| Таблица                | Ключевые поля                                                                                                                                                                       | Доступ                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `task_templates`       | `topic_id`, `type` (single_choice, multi_choice, number, formula, cloze_word, matching, ordering), `difficulty` (easy, medium, sufficient, hard), `spec` jsonb, `status`, `version` | опубликованные читают все; автор правит черновик, методист — всегда (aal2) |
| `task_template_texts`  | PK(`template_id`, `locale`), `texts` jsonb: statement с `{{param}}`, options, matches, accepted, hints, solution                                                                    | как у шаблона                                                              |
| `task_instances`       | `template_id` (**restrict**: шаблон с историей не удалить), `template_version`, `student_id`, `attempt_id`, `position`, `seed`, `locale`, `params`, `prompt`                        | ученик — свои, родитель — детей; пишет только сервер                       |
| `task_instance_keys`   | `instance_id`, `expected`, `solution`                                                                                                                                               | **нет прав ни у одной клиентской роли**                                    |
| `trainer_runs`         | `student_id`, `topic_id`, `difficulty`, `target` 100, `solved`, `correct`, `status` (одна активная серия на тему и уровень)                                                         | ученик/родитель читают                                                     |
| `tests` + `test_texts` | `scope` (topic, section, quarter, grade, subject) + ссылки, `mode` (practice, exam), `time_limit_s` (обязателен для exam), `counts` по уровням, `status`                            | как у шаблонов                                                             |
| `attempts`             | `kind` (trainer, test), `trainer_run_id` / `test_id`, `deadline_at`, `finished_at`, `score`, `max_score`                                                                            | ученик/родитель читают                                                     |
| `attempt_answers`      | `instance_id` UNIQUE (один ответ на задачу), `answer`, `status`, `score` 0..1, `time_ms`, `idempotency_key` UNIQUE                                                                  | ученик/родитель читают; пишет сервер                                       |
| `entitlements`         | `student_id`, `starts_at`, `ends_at`, `source` (manual сейчас, order с этапа 7), `granted_by`, `reason`, `revoked_at`                                                               | ученик/родитель/admin читают; выдача — функцией                            |
| `content_reports`      | `reporter_id`, `instance_id`, `template_id`, `message`, `status`                                                                                                                    | сотрудники читают и закрывают                                              |
| `answer_signals`       | признаки списывания (ADR-0024): `attempt_id`, `instance_id` (null = весь тест), `leaves`, `away_s`, `pastes`, `copies`; только числа, хранение 90 дней                              | ученик/родитель читают; пишет сервер                                       |

Функции и триггеры:

- `private.task_instance_guard` — триггер: задачу можно выдать только по опубликованному шаблону, а платный уровень — только при действующем пропуске (`private.has_entitlement`). Работает даже для service role.
- `grant_entitlement(student, days, reason)` / `revoke_entitlement(id)` — только admin с aal2; новый пропуск продолжает действующий; аудит.
- `set_task_template_status`, `set_test_status` — тот же процесс, что у формул (автор отправляет, методист публикует).
- `record_trainer_answer(run, correct)` — атомарное обновление счётчиков серии (только service role).
- Любое изменение шаблона или его текстов увеличивает `version`; выданные задачи хранят свою версию.

## 6. Прогресс и геймификация (реализовано, этап 6)

Миграция `20270113090000_progress.sql`, тесты `10_progress.test.sql`, решения — [ADR-0020](docs/adr/0020-progress-from-answers.md).

- `progress_settings` — одна строка порогов освоения. `topic_mastery`, `user_achievements` — подтверждённые факты, пишутся только `refresh_progress(student, …)` (service role). `achievements` + переводы — справочник из 10 наград.
- `student_progress(student)`, `topic_progress(topic, student)` — чтение для самого ученика и его родителя; чужой получает отказ. XP, уровень, серия и время нигде не хранятся.
- `parent_reports` (`student_id`, `period_start`, `period_end`, `data`, `notified_at`) — UNIQUE по ученику и периоду; создаёт `generate_parent_reports()`.

### Персональные задания (ADR-0023)

Миграции `20270120090000_personal_kind.sql`, `20270120100000_personal_practice.sql`, тесты `14_personal_practice.test.sql`.

- `attempts.kind = 'personal'` — набор из 10 задач; незаконченный набор у ученика один (уникальный индекс).
- `task_instances.reason` (`mistake` / `weak` / `new` / `review`) — почему выдана задача; на одно место набора выдаётся одна задача (уникальный индекс).
- `personal_skips` (`student_id`, `topic_id`, `created_at`) — «мы это ещё не проходили»; читают ученик и родитель, пишет сервер.
- `personal_state(student)` — темы с последними 10 ответами и открытые ошибки; `finish_personal(attempt, size, force)` закрывает набор. Обе только для service role.

## 7. Лаборатории

Миграция `20261124090000_labs.sql` (этап 5a, [ADR-0008](docs/adr/0008-labs-models-in-code.md)).

| Таблица            | Ключевые поля                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `labs`             | `code` (= код модели в `packages/physics`), `subject_code`, `kind` (physics/geometry2d/geometry3d), `grade_from`, `default_params`, `is_free_demo`, `status`, `sort`     |
| `lab_translations` | PK(`lab_id`, `locale`), `title`, `goal`, `steps text[]` (≤ 12), `hints text[]` (≤ 10), `translation_status`                                                              |
| `lab_topics`       | PK(`lab_id`, `topic_id`) — лаборатория показывается на странице темы                                                                                                     |
| `lab_tasks`        | PK(`lab_id`, `template_id`), `position`; шаблон — `on delete restrict`                                                                                                   |
| `lab_sessions`     | `student_id`, `lab_id`, `params`, `answers` (`{correct, total}`), `duration_s`, `attempt_id`, `started_at`, `updated_at`                                                 |
| `lab_checks`       | `student_id`, `lab_id`, `instance_id` (→ `task_instances`, `on delete set null`), `ask`, `status` (correct/wrong/units/mistake/invalid/blocked), `mistake`, `created_at` |

- Строки `labs` добавляются только миграциями: у клиентов нет `insert`/`delete`, а `code` не изменяется.
- Вопросы — попытки `attempts.kind = 'lab'` (`attempts.lab_id`), задачи выдаёт и проверяет движок этапа 4.
- `lab_checks` — проверки ответа задачи в лаборатории набора (ADR-0017): пишет только сервер; читают сам ученик, его родитель и сотрудники. Оценок нет — это статистика для учителя.
- `private.lab_use_guard()` (триггер на `lab_sessions`, `lab_checks` и `attempts`): лаборатория опубликована, пользователь — ученик, а для лаборатории не из демо нужен активный пропуск, даже под service role.
- `set_lab_status(lab, status)`: отправляет на проверку сотрудник с aal2, публикует reviewer/admin с aal2; для публикации нужны название и цель на русском.
- RLS: опубликованное читают все, черновики — сотрудники; править черновики могут сотрудники с aal2, любые — reviewer/admin. `lab_sessions` читают сам ученик и его родитель, пишет только сервер.

### Происхождение контента (этап 5b)

Миграция `20261125090000_content_origin.sql`: поле `content_origin` (`human` / `ai_draft` / `ai_reviewed`) в `topic_drafts`, `lab_translations`, `task_templates`. Публикация `ai_draft` запрещена триггерами (`topic_contents`, `task_templates`, `labs`). Пометку снимает только проверка учителем `review_content(...)` по трём критериям (reviewer/admin с aal2, пишется в аудит; до ADR-0016 — `mark_content_reviewed`); прямое изменение поля отклоняется. В той же миграции регистрируется лаборатория `projectile`; `20261126090000_inclined_plane_lab.sql` регистрирует `inclined-plane`, `20261127090000_pendulum_labs.sql` — `math-pendulum` и `spring-pendulum`, `20261128090000_circuit_lab.sql` — `circuit`, `20261129090000_mechanics_scenarios.sql` — сценарии `elevator-scales`, `lamp-two-ropes`, `block-pulley`, `atwood`.

### Источник и экспертная проверка (ADR-0016)

Миграция `20261208090000_content_review.sql`:

- `source` (до 300 символов) в `topic_drafts`, `topic_contents`, `task_templates`; `topic_contents.checked_at` — дата проверки учителем именно этого текста (или `null`). Оба поля заполняет триггер при публикации темы.
- `content_reviews`: `kind` (`topic` / `template` / `lab`), `target_id`, `locale`, `target_version` (хеш текста темы/лаборатории или версия шаблона), `correctness_ok`, `difficulty_ok`, `pedagogy_ok`, `passed` (вычисляется), `note` (обязательна, если критерий не выполнен), `reviewer_id`, `created_at`. RLS: читают сотрудники, пишет только `review_content(...)` (reviewer/admin с aal2, аудит `content.reviewed`).
- Публикация версии, последняя проверка которой не пройдена, запрещена триггерами `topic_contents_review` и `task_templates_publish_review`.
- `content_review_status(kind, id, locale)` — последняя проверка и признак `is_current`.
- `mark_content_reviewed` удалена, её роль выполняет `review_content`.

### Автопроверка и одобрение темы (ADR-0018)

Миграция `20261217090000_autochecks.sql`:

- `content_autochecks`: результат автопроверки темы (`packages/task-engine/src/autocheck.ts`): `topic_id`, `locale`, `topic_version` (хеш текста), `template_versions` (`{id: версия}` всех шаблонов темы), `flags` (массив пометок `{level, code, template, detail}`), `errors`, `warnings`, `runs`, `ran_by`. Пишет только `record_topic_autocheck(...)` (сотрудник с aal2, аудит `content.autochecked`); результат для изменившихся версий отклоняется. `topic_autocheck_state(topic, locale)` отдаёт студии текущие версии.
- `approve_topic_bundle(topic, locale, autocheck, flags_read)`: reviewer/admin с aal2. Отказывает, если в автопроверке есть ошибки, если пометки не прочитаны или если тема/шаблоны изменились после неё. Пишет пройденную проверку (`content_reviews.method = 'bundle'`, `autocheck_id`) для текста темы и всех шаблонов, снимает `ai_draft`; аудит `content.bundle_approved`.
- `topic_contents.checked_method` (`manual` / `bundle`) заполняется при публикации; на сайте «автопроверка и методист, <дата>».
- Жалоба ученика (`content_reports`) на опубликованный шаблон переводит его в `in_review` (`task_templates.suspended_report_id`, `content_reports.suspended_version`), задача перестаёт выдаваться. `reject_content_report(report)` (reviewer/admin с aal2) возвращает шаблон в показ, если его версия не менялась.

### Автоматическая публикация (ADR-0022)

Миграция `20270116090000_autopublish.sql`, тесты `13_autopublish.test.sql`. Функции публикации — только для service role.

- `autopublish_queue(rules, limit)`: темы, где есть что публиковать, что-то изменилось после прошлой проверки или правила стали новее.
- `autopublish_topic(...)`: сверяет версии, пишет `content_autochecks` (`auto_run`, `rules`, `held`, `text_held`), публикует текст темы и задачи без пометок, снимает свои задачи, не прошедшие новые правила. Аудит `topic.autopublished`.
- `hold_low_success_templates(students, share)`: снимает `ai_draft`-задачи, которые почти никто не решает (`task_templates.held_version`). Аудит `template.held_low_success`.
- `task_templates.edited_by`: кто правил задачу в студии. Исправленный черновик ИИ публикуется только после отправки на проверку. Любое изменение опубликованной `ai_draft`-задачи возвращает её в `draft`.
- `ai_draft` публикуют только эти функции (и `reject_content_report`); `topic_contents.checked_method = 'auto'`.
- `autopublish_overview()`: сводка по темам для студии.

## 8. Монетизация (реализовано, этап 7)

Миграция `20270114090000_billing.sql`, тесты `11_billing.test.sql`, решения — [ADR-0021](docs/adr/0021-orders-and-transfers.md).

| Таблица                 | Назначение                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| `plans`, переводы       | срок и цена; без цены включить нельзя; по умолчанию всё выключено                                               |
| `billing_settings`      | приём переводов, реквизиты, число бесплатных тестов в день                                                      |
| `orders`                | номер, плательщик, ученик, снимок цены и срока, версия оферты, способ, статус; UNIQUE(провайдер, номер платежа) |
| `payment_events`        | проверенные события провайдера; UNIQUE(`provider`, `event_id`); `error` при расхождении                         |
| `entitlements.order_id` | пропуск по заказу; новый начинается после действующего                                                          |
| `refunds`               | заявка, сумма, решение администратора                                                                           |
| `entitlement_reminders` | какие напоминания уже отправлены                                                                                |

Запись — только функциями: `create_order`, `cancel_order`, `request_refund`, `attach_provider_payment`, `apply_payment_event`, `due_pass_reminders` (service role после проверки прав), `confirm_manual_order`, `resolve_refund`, `save_plan`, `save_billing_settings`, `publish_legal_document` (администратор со вторым фактором; пишут `audit_logs`). Карточные данные **не хранятся**. Таблицы чеков нет: касса не выбрана.

## 9. Отчёты, уведомления, аудит

`parent_reports` — см. §6. Не реализованы: `notifications` (`profile_id`, `type`, `payload`, `read_at`), реализовано: `audit_logs` (`actor_id`, `action`, `entity`, `entity_id`, `diff jsonb`, `ip_hash`, `at`) — append-only (REVOKE UPDATE/DELETE), `tts_assets` (`entity`, `entity_id`, `locale`, `voice`, `provider`, `storage_path`, `text_hash`), `feature_flags`.

## 10. ЕНТ (этап 9, отдельно)

`ent_subjects`, `ent_combinations`, `ent_item_bank` (+translations, `source`, `verified`), `ent_exam_sets` (`version`, `structure jsonb`), `ent_schedule` (интервал 14 дней), `ent_attempts`, `ent_answers`.

## 11. RLS — базовая матрица

| Таблица                 | student                                        | parent                               | content_manager | reviewer     | admin                     |
| ----------------------- | ---------------------------------------------- | ------------------------------------ | --------------- | ------------ | ------------------------- |
| profiles                | свой R/U                                       | свой R/U; дети R (ограниченные поля) | —               | —            | всё                       |
| student_profiles        | свой R                                         | связанные (active) R                 | —               | —            | всё                       |
| опубликованный контент  | R (free или entitlement — проверка на сервере) | R                                    | R/W draft       | R/W, publish | всё                       |
| task_instances.expected | —                                              | —                                    | —               | R            | R                         |
| attempts / answers      | свои R/I                                       | детей R                              | —               | агрегаты     | всё                       |
| orders / payments       | —                                              | свои R, orders I                     | —               | —            | всё                       |
| entitlements            | свои R                                         | детей R                              | —               | —            | всё                       |
| payment_events          | —                                              | —                                    | —               | —            | R (запись — service role) |
| audit_logs              | —                                              | —                                    | —               | —            | R                         |

Хелперы (`security definer`, `search_path` зафиксирован): `auth_role()`, `is_parent_of(student uuid)`, `has_entitlement(student uuid)`. Каждая политика покрывается pgTAP-тестом (`supabase/tests`).

## 12. Хранение файлов

Бакеты: `content-public` (иллюстрации опубликованного контента, публичное чтение), `content-draft` (только studio), `tts` (публичное чтение по подписанным URL), `reports` (PDF, позже; доступ только владельцу). Пользовательских загрузок от учеников на MVP нет.

## 13. Удаление и хранение данных

Удаление аккаунта ребёнка по запросу родителя → анонимизация `attempts` (для статистики контента) и удаление профиля; платежи хранятся по требованиям бухучёта. Сроки хранения утверждает юрист.
