-- Topics are checked and published without a person (ADR-0022).
begin;
select plan(38);

create function pg_temp.new_user(p_id uuid, p_email text, p_role public.app_role) returns void
language plpgsql as $$
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '',
          '{"provider":"email"}', '{}', now(), now());
  if p_role <> 'parent' then update public.profiles set role = p_role where id = p_id; end if;
end $$;
create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.as_service() returns void language sql as $$
  select set_config('role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true)
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true)
$$;
create function pg_temp.topic() returns uuid language sql as $$ select 'fd000000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.tpl(n integer) returns uuid language sql as $$
  select ('fd100000-0000-0000-0000-00000000000' || n)::uuid
$$;
create function pg_temp.status(n integer) returns text language sql as $$
  select status::text from public.task_templates where id = pg_temp.tpl(n)
$$;
/** One run for the current versions; p_held are the numbers of flagged templates. */
create function pg_temp.run(p_held integer[] default '{}', p_text_ok boolean default true, p_rules integer default 1)
returns jsonb language sql as $$
  select public.autopublish_topic(pg_temp.topic(), s.topic_version, s.template_versions,
    coalesce((select jsonb_agg(jsonb_build_object('level', 'error', 'code', 'x', 'template', pg_temp.tpl(h))) from unnest(p_held) h), '[]')
      || case when p_text_ok then '[]'::jsonb else '[{"level":"error","code":"theory_arithmetic"}]'::jsonb end,
    coalesce((select array_agg(pg_temp.tpl(h)) from unnest(p_held) h), '{}'), p_text_ok, 200, p_rules)
    from public.topic_autocheck_state(pg_temp.topic(), 'ru') s
$$;
create function pg_temp.queued(p_rules integer default 1) returns boolean language sql as $$
  select exists (select 1 from public.autopublish_queue(p_rules) q where q.topic_id = pg_temp.topic())
$$;

select pg_temp.new_user('ed000000-0000-0000-0000-000000000005', 'm13@example.test', 'content_manager');
select pg_temp.new_user('ed000000-0000-0000-0000-000000000006', 'r13@example.test', 'reviewer');
select pg_temp.new_user('ed000000-0000-0000-0000-000000000007', 's13@example.test', 'student');

insert into public.topics (id, slug, subject_code) values (pg_temp.topic(), 'autopublish-topic', 'physics');
insert into public.topic_drafts (topic_id, locale, title, theory, content_origin)
  values (pg_temp.topic(), 'ru', 'Тема', 'Теория', 'ai_draft');
-- 1, 2, 3: automatic drafts; 4: a teacher's own unfinished draft; 5: a teacher's submitted task
insert into public.task_templates (id, topic_id, type, difficulty, spec, status, content_origin)
  select pg_temp.tpl(n), pg_temp.topic(), 'number', 'easy', jsonb_build_object('type', 'number', 'answer', n::text),
         case when n = 5 then 'in_review' else 'draft' end::public.formula_status,
         case when n < 4 then 'ai_draft' else 'human' end::public.content_origin
    from generate_series(1, 5) n;
insert into public.task_template_texts (template_id, locale, texts)
  select pg_temp.tpl(n), 'ru', '{"statement":"?"}' from generate_series(1, 5) n;

-- Access
select pg_temp.as_user('ed000000-0000-0000-0000-000000000006');
select throws_ok($$ select public.autopublish_queue(1) $$, '42501', null, 'the queue is for the server only');
select throws_ok($$ select public.autopublish_topic(pg_temp.topic(), null, '{}', '[]', '{}', true, 200, 1) $$, '42501', null,
  'even a reviewer cannot publish through the automatic function');
select throws_ok($$ select public.hold_low_success_templates() $$, '42501', null, 'nor take tasks off by statistics');
select throws_ok($$ select public.set_task_template_status(pg_temp.tpl(1), 'published') $$, '23514', null,
  'by hand an unread automatic draft is still refused');

-- A flag on the topic text holds back everything
select pg_temp.as_service();
select ok(pg_temp.queued(), 'a new topic is queued');
select throws_ok($$ select public.autopublish_topic(pg_temp.topic(), 'stale', '{}', '[]', '{}', true, 200, 1) $$, '40001', null,
  'a result for other versions is refused');
select is(pg_temp.run('{}', false), '{"text":false,"tasks":0,"held":0,"withdrawn":0}'::jsonb, 'a flagged text publishes nothing');
select ok(not pg_temp.queued(), 'and is not checked again until something changes');
select ok(pg_temp.queued(2), 'newer rules are a reason to check again');

-- Publishing everything but the flagged task
select is(pg_temp.run('{2}', true, 2), '{"text":true,"tasks":3,"held":1,"withdrawn":0}'::jsonb, 'the text and the clean tasks are published');
select is((select string_agg(pg_temp.status(n), ',' order by n) from generate_series(1, 5) n),
  'published,draft,published,draft,published', 'the flagged task and an unfinished human draft stay');
select is((select checked_method || (checked_at is not null) || coalesce(published_by::text, '-') from public.topic_contents where topic_id = pg_temp.topic()),
  'autotrue-', 'the page can say that only the automatic check has seen the text');
select is((select content_origin::text from public.topic_drafts where topic_id = pg_temp.topic()), 'ai_draft',
  'the draft does not pretend to be read by a teacher');
select ok(not pg_temp.queued(2), 'nothing is left to do');
select pg_temp.reset();
select is((select count(*)::integer from public.audit_logs where action = 'topic.autopublished' and entity_id = pg_temp.topic()::text), 1,
  'publishing is audited');

-- A correction from the bank
update public.task_templates set spec = '{"type":"number","answer":"11"}' where id = pg_temp.tpl(1);
select is(pg_temp.status(1), 'draft', 'a changed automatic task leaves the shelf until it is checked');
select pg_temp.as_service();
select ok(pg_temp.queued(2), 'the topic is queued again');
select is(pg_temp.run('{2}', true, 2) ->> 'tasks', '1', 'and the corrected task returns');

-- Newer rules find a defect in a published task
select is(pg_temp.run('{2,3,5}', true, 3), '{"text":false,"tasks":0,"held":3,"withdrawn":1}'::jsonb, 'only the machine''s own task is withdrawn');
select is(pg_temp.status(3) || ',' || pg_temp.status(5), 'draft,published', 'a teacher''s task is only flagged');
select is(pg_temp.run('{2}', true, 4) ->> 'tasks', '1', 'a task that passes again returns');

-- A person's decisions win
select pg_temp.as_user('ed000000-0000-0000-0000-000000000006');
select public.set_task_template_status(pg_temp.tpl(3), 'draft');
update public.task_templates set spec = '{"type":"number","answer":"12"}' where id = pg_temp.tpl(1);
select pg_temp.as_service();
select is(pg_temp.run('{2}', true, 5) ->> 'tasks', '0', 'a withdrawn task and an edited one are left alone');
select is(pg_temp.status(1) || ',' || pg_temp.status(3), 'draft,draft', 'both stay off the shelf');
select pg_temp.as_user('ed000000-0000-0000-0000-000000000005');
select public.set_task_template_status(pg_temp.tpl(1), 'in_review');
select pg_temp.as_service();
select ok(pg_temp.queued(5), 'a submitted task is queued');
select is(pg_temp.run('{2}', true, 5) ->> 'tasks', '1', 'and published after the check');

select pg_temp.as_user('ed000000-0000-0000-0000-000000000006');
select public.unpublish_topic(pg_temp.topic(), 'ru');
select pg_temp.as_service();
select is(pg_temp.run('{2}', true, 6) ->> 'text', 'false', 'a topic withdrawn by a person does not come back');
select pg_temp.as_user('ed000000-0000-0000-0000-000000000005');
update public.topic_drafts set theory = 'Новая теория' where topic_id = pg_temp.topic();
select pg_temp.as_service();
select is(pg_temp.run('{2}', true, 6) ->> 'text', 'false', 'an edited text waits until it is submitted');
select pg_temp.as_user('ed000000-0000-0000-0000-000000000005');
select public.submit_topic_draft(pg_temp.topic(), 'ru');
select pg_temp.as_service();
select is(pg_temp.run('{2}', true, 6) ->> 'text', 'true', 'and is published after that');

-- A student's report
select pg_temp.reset();
update public.task_templates set content_origin = 'ai_draft', edited_by = null, reviewed_by = null where id = pg_temp.tpl(1);
insert into public.content_reports (id, reporter_id, template_id, message)
  values ('fd200000-0000-0000-0000-000000000001', 'ed000000-0000-0000-0000-000000000007', pg_temp.tpl(1), 'Ответ не сходится');
select pg_temp.as_service();
select is(pg_temp.run('{2}', true, 7) ->> 'tasks', '0', 'the machine does not overrule a report');
select is(pg_temp.status(1), 'in_review', 'the reported task waits');
select pg_temp.as_user('ed000000-0000-0000-0000-000000000006');
select is(public.reject_content_report('fd200000-0000-0000-0000-000000000001'), true, 'a rejected report returns an automatic task');
select is(pg_temp.status(1), 'published', 'it is published again');

-- A task almost nobody solves
select pg_temp.reset();
update public.task_templates set reviewed_by = null, published_at = now() - interval '1 day' where id = pg_temp.tpl(1);
do $$
declare s uuid; att uuid; ins uuid; v integer;
begin
  select version into v from public.task_templates where id = pg_temp.tpl(1);
  for k in 1..10 loop
    s := ('ed100000-0000-0000-0000-0000000000' || lpad(k::text, 2, '0'))::uuid;
    perform pg_temp.new_user(s, 'p' || k || '@example.test', 'student');
    insert into public.attempts (student_id, kind) values (s, 'test') returning id into att;
    insert into public.task_instances (template_id, template_version, student_id, attempt_id, seed, locale, prompt)
      values (pg_temp.tpl(1), v, s, att, k, 'ru', '{}') returning id into ins;
    insert into public.attempt_answers (attempt_id, instance_id, answer, status, score, idempotency_key)
      values (att, ins, '{}', case when k = 1 then 'correct' else 'wrong' end::public.answer_status, 0, gen_random_uuid());
  end loop;
end $$;
select pg_temp.as_service();
select is(public.hold_low_success_templates(11), 0, 'too few students say nothing');
select is(public.hold_low_success_templates(), 1, 'one right answer of ten takes the task off');
select is(pg_temp.status(1), 'draft', 'it is no longer issued');
select is(pg_temp.run('{2}', true, 8) ->> 'tasks', '0', 'and the next run does not return it');

-- Overview
select pg_temp.as_user('ed000000-0000-0000-0000-000000000007');
select is((select count(*)::integer from public.autopublish_overview()), 0, 'students see no overview');
select pg_temp.as_user('ed000000-0000-0000-0000-000000000005');
select is((select tasks || '/' || tasks_published || '/' || tasks_held || '/' || tasks_low_success
             from public.autopublish_overview() where topic_id = pg_temp.topic()), '5/1/1/1', 'staff see what is held and why');

select pg_temp.reset();
select * from finish();
rollback;
