-- Automatic checks, one-button topic approval, reports take tasks off the shelf (ADR-0018).
begin;
select plan(26);

create function pg_temp.new_user(p_id uuid, p_email text, p_role public.app_role) returns void
language plpgsql as $$
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '',
          '{"provider":"email"}', '{}', now(), now());
  if p_role <> 'parent' then update public.profiles set role = p_role where id = p_id; end if;
end $$;
create function pg_temp.as_user(p_id uuid, p_aal text default 'aal2') returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated', 'aal', p_aal)::text, true)
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true)
$$;
create function pg_temp.topic_hash() returns text language sql as $$
  select private.topic_text_hash(d.title, d.summary, d.objectives, d.theory, d.mistakes)
    from public.topic_drafts d where d.topic_id = 'f9000000-0000-0000-0000-000000000001' and d.locale = 'ru'
$$;
create function pg_temp.versions() returns jsonb language sql as $$
  select private.topic_template_versions('f9000000-0000-0000-0000-000000000001')
$$;

select pg_temp.new_user('e9000000-0000-0000-0000-000000000005', 'm9@example.test', 'content_manager');
select pg_temp.new_user('e9000000-0000-0000-0000-000000000006', 'r9@example.test', 'reviewer');
select pg_temp.new_user('e9000000-0000-0000-0000-000000000007', 's9@example.test', 'student');

insert into public.topics (id, slug, subject_code) values ('f9000000-0000-0000-0000-000000000001', 'autocheck-topic', 'physics');
insert into public.topic_drafts (topic_id, locale, title, theory, status, submitted_at, content_origin)
  values ('f9000000-0000-0000-0000-000000000001', 'ru', 'Влажность', 'Теория', 'in_review', now(), 'ai_draft');
insert into public.task_templates (id, topic_id, type, difficulty, spec, status, content_origin) values
  ('f9100000-0000-0000-0000-000000000001', 'f9000000-0000-0000-0000-000000000001', 'number', 'easy',
   '{"type":"number","answer":"1"}', 'draft', 'ai_draft'),
  ('f9100000-0000-0000-0000-000000000002', 'f9000000-0000-0000-0000-000000000001', 'number', 'easy',
   '{"type":"number","answer":"2"}', 'draft', 'human');
insert into public.task_template_texts (template_id, locale, texts) values
  ('f9100000-0000-0000-0000-000000000001', 'ru', '{"statement":"?"}'),
  ('f9100000-0000-0000-0000-000000000002', 'ru', '{"statement":"??"}');

-- Recording a result
select pg_temp.as_user('e9000000-0000-0000-0000-000000000007');
select throws_ok($$ select public.record_topic_autocheck('f9000000-0000-0000-0000-000000000001', 'ru',
                      pg_temp.topic_hash(), pg_temp.versions(), '[]', 200) $$,
  '42501', null, 'a student cannot record an automatic check');
select pg_temp.as_user('e9000000-0000-0000-0000-000000000005', 'aal1');
select throws_ok($$ select public.record_topic_autocheck('f9000000-0000-0000-0000-000000000001', 'ru',
                      pg_temp.topic_hash(), pg_temp.versions(), '[]', 200) $$,
  '42501', null, 'recording needs a second factor');
select pg_temp.as_user('e9000000-0000-0000-0000-000000000005');
select throws_ok($$ select public.record_topic_autocheck('f9000000-0000-0000-0000-000000000001', 'ru',
                      'stale', pg_temp.versions(), '[]', 200) $$,
  '40001', null, 'a result for another version of the text is refused');
select throws_ok($$ insert into public.content_autochecks (topic_id, template_versions, flags, errors, warnings, runs)
                    values ('f9000000-0000-0000-0000-000000000001', '{}', '[]', 0, 0, 1) $$,
  '42501', null, 'results cannot be written directly');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;
insert into ids select 'errors', public.record_topic_autocheck('f9000000-0000-0000-0000-000000000001', 'ru',
  pg_temp.topic_hash(), pg_temp.versions(),
  '[{"level":"error","code":"table_mismatch","template":"f9100000-0000-0000-0000-000000000001"},{"level":"warn","code":"no_solution"}]', 200);
select is((select errors || '/' || warnings from public.content_autochecks a join ids on ids.id = a.id where name = 'errors'), '1/1',
  'errors and warnings are counted from the flags');

-- Approval
select pg_temp.as_user('e9000000-0000-0000-0000-000000000005');
select throws_ok($$ select public.approve_topic_bundle('f9000000-0000-0000-0000-000000000001', 'ru', (select id from ids where name = 'errors'), true) $$,
  '42501', null, 'a content manager cannot approve');
select pg_temp.as_user('e9000000-0000-0000-0000-000000000006');
select throws_ok($$ select public.approve_topic_bundle('f9000000-0000-0000-0000-000000000001', 'ru', (select id from ids where name = 'errors'), true) $$,
  '23514', 'the automatic check found errors', 'a check with errors cannot be approved');

insert into ids select 'warn', public.record_topic_autocheck('f9000000-0000-0000-0000-000000000001', 'ru',
  pg_temp.topic_hash(), pg_temp.versions(), '[{"level":"warn","code":"no_solution"}]', 200);
select throws_ok($$ select public.approve_topic_bundle('f9000000-0000-0000-0000-000000000001', 'ru', (select id from ids where name = 'warn')) $$,
  '23514', 'the flagged items must be read', 'warnings must be read first');

-- Any change after the check makes it stale
select pg_temp.as_user('e9000000-0000-0000-0000-000000000005');
update public.task_template_texts set texts = '{"statement":"? исправлено"}' where template_id = 'f9100000-0000-0000-0000-000000000002';
select pg_temp.as_user('e9000000-0000-0000-0000-000000000006');
select throws_ok($$ select public.approve_topic_bundle('f9000000-0000-0000-0000-000000000001', 'ru', (select id from ids where name = 'warn'), true) $$,
  '23514', 'the material changed after the automatic check', 'a check of an older version cannot be approved');

insert into ids select 'fresh', public.record_topic_autocheck('f9000000-0000-0000-0000-000000000001', 'ru',
  pg_temp.topic_hash(), pg_temp.versions(), '[{"level":"warn","code":"no_solution"}]', 200);
select is(public.approve_topic_bundle('f9000000-0000-0000-0000-000000000001', 'ru', (select id from ids where name = 'fresh'), true), 3,
  'the reviewer approves the topic text and both templates with one call');
select is((select count(*)::int from public.content_reviews
            where target_id in ('f9000000-0000-0000-0000-000000000001', 'f9100000-0000-0000-0000-000000000001', 'f9100000-0000-0000-0000-000000000002')
              and method = 'bundle' and passed and autocheck_id = (select id from ids where name = 'fresh')), 3,
  'each material gets a passing review that names the check');
select is((select content_origin::text from public.topic_drafts where topic_id = 'f9000000-0000-0000-0000-000000000001'), 'ai_reviewed',
  'the automatic topic draft becomes publishable');
select is((select content_origin::text from public.task_templates where id = 'f9100000-0000-0000-0000-000000000001'), 'ai_reviewed',
  'the automatic template becomes publishable');
select is((select content_origin::text from public.task_templates where id = 'f9100000-0000-0000-0000-000000000002'), 'human',
  'a human template keeps its origin');
select lives_ok($$ select public.set_task_template_status('f9100000-0000-0000-0000-000000000001', 'published') $$,
  'the approved automatic template can be published');
select lives_ok($$ select public.publish_topic('f9000000-0000-0000-0000-000000000001', 'ru') $$,
  'the approved topic can be published');
select is((select checked_method from public.topic_contents where topic_id = 'f9000000-0000-0000-0000-000000000001'), 'bundle',
  'the published text says how it was checked');
select ok((select checked_at is not null from public.topic_contents where topic_id = 'f9000000-0000-0000-0000-000000000001'),
  'and when');

-- A report takes a published task off the shelf
select pg_temp.reset();
select is((select count(*)::int from public.audit_logs where action = 'content.bundle_approved'
            and entity_id = 'f9000000-0000-0000-0000-000000000001'), 1, 'the approval is audited');
insert into public.content_reports (id, reporter_id, template_id, message)
  values ('f9200000-0000-0000-0000-000000000001', 'e9000000-0000-0000-0000-000000000007',
          'f9100000-0000-0000-0000-000000000001', 'Ответ не сходится');
select is((select status::text from public.task_templates where id = 'f9100000-0000-0000-0000-000000000001'), 'in_review',
  'a reported task is no longer published');
select is((select suspended_report_id from public.task_templates where id = 'f9100000-0000-0000-0000-000000000001'),
  'f9200000-0000-0000-0000-000000000001'::uuid, 'the template remembers the report');
insert into public.content_reports (id, reporter_id, template_id, message)
  values ('f9200000-0000-0000-0000-000000000002', 'e9000000-0000-0000-0000-000000000007',
          'f9100000-0000-0000-0000-000000000001', 'Ещё раз');
select is((select suspended_version from public.content_reports where id = 'f9200000-0000-0000-0000-000000000002'), null,
  'a second report on a task already off the shelf changes nothing');

-- Rejecting the report
select pg_temp.as_user('e9000000-0000-0000-0000-000000000005');
select throws_ok($$ select public.reject_content_report('f9200000-0000-0000-0000-000000000001') $$,
  '42501', null, 'a content manager cannot reject reports');
select pg_temp.as_user('e9000000-0000-0000-0000-000000000006');
select is(public.reject_content_report('f9200000-0000-0000-0000-000000000001'), true,
  'rejecting the report returns the unchanged task to students');
select is((select status::text || coalesce(suspended_report_id::text, '-') from public.task_templates
            where id = 'f9100000-0000-0000-0000-000000000001'), 'published-', 'it is published again');

-- An edited task does not come back by itself
select pg_temp.reset();
insert into public.content_reports (id, reporter_id, template_id, message)
  values ('f9200000-0000-0000-0000-000000000003', 'e9000000-0000-0000-0000-000000000007',
          'f9100000-0000-0000-0000-000000000001', 'Опечатка');
update public.task_template_texts set texts = '{"statement":"?!"}' where template_id = 'f9100000-0000-0000-0000-000000000001';
select pg_temp.as_user('e9000000-0000-0000-0000-000000000006');
select is(public.reject_content_report('f9200000-0000-0000-0000-000000000003'), false,
  'a task changed after the report stays in review');

select pg_temp.reset();
select * from finish();
rollback;
