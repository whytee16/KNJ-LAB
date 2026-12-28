-- Personal practice (ADR-0023): mistakes, state for choosing tasks, closing a set, access.
begin;
select plan(29);

create function pg_temp.new_user(p_id uuid, p_email text) returns void language sql as $$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '',
          '{"provider":"email"}', '{}', now(), now())
$$;
create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated', 'aal', 'aal1')::text, true)
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true)
$$;
/** One answer in the student's open personal set, `ago` days ago. */
create function pg_temp.answer(p_template uuid, p_status text, ago int, p_answer jsonb default '"1"') returns void
language plpgsql as $$
declare v_attempt uuid; v_inst uuid; v_student uuid := 'b1000000-0000-0000-0000-000000000002';
begin
  select id into v_attempt from public.attempts where student_id = v_student and kind = 'personal' and finished_at is null;
  if v_attempt is null then
    insert into public.attempts (student_id, kind) values (v_student, 'personal') returning id into v_attempt;
  end if;
  insert into public.task_instances (template_id, template_version, student_id, attempt_id, position, seed, locale, prompt, reason)
  select p_template, 1, v_student, v_attempt, count(*) + 1, 1, 'ru', '{}', 'new' from public.task_instances where attempt_id = v_attempt
  returning id into v_inst;
  insert into public.attempt_answers (attempt_id, instance_id, answer, status, score, idempotency_key, created_at)
  values (v_attempt, v_inst, p_answer, p_status::public.answer_status, (p_status = 'correct')::int, gen_random_uuid(),
          -- clock_timestamp(): answers of one day keep their order inside the transaction
          clock_timestamp() - make_interval(days => ago));
end $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Almaty')::date $$;
create function pg_temp.mistake(p_template uuid) returns text language sql as $$
  select right_days || ' ' || (due - pg_temp.today())
    from private.student_mistakes('b1000000-0000-0000-0000-000000000002') where template_id = p_template
$$;
create function pg_temp.state(p_today date default '2027-01-20') returns jsonb language sql as $$
  select public.personal_state('b1000000-0000-0000-0000-000000000002', p_today)
$$;

select pg_temp.new_user('b1000000-0000-0000-0000-000000000001', 'bp1@example.test');
select pg_temp.new_user('b1000000-0000-0000-0000-000000000002', 'bs1@student.invalid');
select public.register_student('b1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'pers.one', 11::smallint, 'Дана', 'dev-0');
select pg_temp.new_user('b1000000-0000-0000-0000-000000000003', 'bp2@example.test');

insert into public.topics (id, slug, subject_code) values
  ('b2000000-0000-0000-0000-000000000001', 'personal-one', 'geometry'),
  ('b2000000-0000-0000-0000-000000000002', 'personal-two', 'geometry'),
  ('b2000000-0000-0000-0000-000000000003', 'personal-later', 'geometry'),
  ('b2000000-0000-0000-0000-000000000004', 'personal-empty', 'geometry'),
  ('b2000000-0000-0000-0000-000000000005', 'personal-other-grade', 'geometry');
insert into public.topic_contents (topic_id, locale, title, theory)
  select id, 'ru', slug, 'т' from public.topics where id::text like 'b2000000-%';
insert into public.curriculum_sections (id, curriculum_id, subject_code, grade, quarter)
  select v.id::uuid, c.id, 'geometry', v.grade, v.quarter from public.curricula c,
    (values ('b3000000-0000-0000-0000-000000000001', 11, 3), ('b3000000-0000-0000-0000-000000000002', 11, 4),
            ('b3000000-0000-0000-0000-000000000003', 10, 1)) v(id, grade, quarter) where c.is_default;
insert into public.curriculum_topics (section_id, topic_id, sort) values
  ('b3000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000002', 1),
  ('b3000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 2),
  ('b3000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000004', 3),
  ('b3000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000003', 1),
  ('b3000000-0000-0000-0000-000000000003', 'b2000000-0000-0000-0000-000000000005', 1);
-- 1: with parameters, 2: without; 3-5: tasks of the other topics
insert into public.task_templates (id, topic_id, type, difficulty, spec, status) values
  ('b4000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'number', 'easy', '{"type":"number","params":[{"name":"a"}]}', 'published'),
  ('b4000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000001', 'number', 'easy', '{"type":"number"}', 'published'),
  ('b4000000-0000-0000-0000-000000000003', 'b2000000-0000-0000-0000-000000000002', 'number', 'easy', '{"type":"number"}', 'published'),
  ('b4000000-0000-0000-0000-000000000004', 'b2000000-0000-0000-0000-000000000003', 'number', 'easy', '{"type":"number"}', 'published'),
  ('b4000000-0000-0000-0000-000000000005', 'b2000000-0000-0000-0000-000000000005', 'number', 'easy', '{"type":"number"}', 'published');

-- Topics ---------------------------------------------------------------------------------------------
select is((select array_agg(x ->> 'id') from jsonb_array_elements(pg_temp.state() -> 'topics') x),
  array['b2000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000001'],
  'topics of the grade up to the current quarter, in curriculum order, only with tasks');
select is(jsonb_array_length(pg_temp.state('2027-04-10') -> 'topics'), 3, 'the 4th quarter opens its topics');
select is(jsonb_array_length(pg_temp.state('2026-12-28') -> 'topics'), 0, 'topics of a later quarter are not offered');
select is(pg_temp.state() #> '{topics,1,levels}', '{"easy": 2}'::jsonb, 'published tasks per level');
select is(pg_temp.state() #> '{topics,1,answers}', '[]'::jsonb, 'no answers yet');

-- Mistakes -------------------------------------------------------------------------------------------
select pg_temp.answer('b4000000-0000-0000-0000-000000000005', 'correct', 0);
select is(jsonb_array_length(pg_temp.state() -> 'topics'), 3, 'a topic the student practises is included from any grade');
select is(pg_temp.mistake('b4000000-0000-0000-0000-000000000005'), null, 'a correct answer is not a mistake');
select pg_temp.answer('b4000000-0000-0000-0000-000000000001', 'wrong', 5);
select pg_temp.answer('b4000000-0000-0000-0000-000000000002', 'wrong', 5);
select is(pg_temp.mistake('b4000000-0000-0000-0000-000000000001'), '0 -5', 'with other numbers it may return the same day');
select is(pg_temp.mistake('b4000000-0000-0000-0000-000000000002'), '0 -4', 'the same text returns only the next day');
select pg_temp.answer('b4000000-0000-0000-0000-000000000001', 'correct', 3);
select pg_temp.answer('b4000000-0000-0000-0000-000000000001', 'correct', 3);
select is(pg_temp.mistake('b4000000-0000-0000-0000-000000000001'), '1 -2', 'two correct answers on one day count once');
select pg_temp.answer('b4000000-0000-0000-0000-000000000001', 'correct', 1);
select is(pg_temp.mistake('b4000000-0000-0000-0000-000000000001'), '2 0', 'the second day fixes it');
select is((pg_temp.state() ->> 'fixed')::int, 1, 'fixed mistakes are counted');
select is((select array_agg(x ->> 'template') from jsonb_array_elements(pg_temp.state() -> 'mistakes') x),
  array['b4000000-0000-0000-0000-000000000002'], 'only open mistakes are listed');
select pg_temp.answer('b4000000-0000-0000-0000-000000000001', 'wrong', 0);
select is(pg_temp.mistake('b4000000-0000-0000-0000-000000000001'), '0 0', 'a new mistake starts over');
select pg_temp.answer('b4000000-0000-0000-0000-000000000003', 'wrong', 0, '""');
select is(pg_temp.mistake('b4000000-0000-0000-0000-000000000003'), null, 'a blank answer is not a mistake');
select is(pg_temp.state() #>> '{topics,1,answers,0,correct}', 'false', 'the newest answer comes first');
update public.task_templates set status = 'in_review' where id = 'b4000000-0000-0000-0000-000000000002';
select is(pg_temp.mistake('b4000000-0000-0000-0000-000000000002'), null, 'an unpublished task does not come back');

-- Closing a set --------------------------------------------------------------------------------------
create temp table s as select id from public.attempts where kind = 'personal' and student_id = 'b1000000-0000-0000-0000-000000000002';
select is(public.finish_personal((select id from s), 10), false, 'the set goes on until its size');
select throws_ok($$ insert into public.attempts (student_id, kind) values ('b1000000-0000-0000-0000-000000000002', 'personal') $$,
  '23505', null, 'one unfinished set per student');
select throws_ok($$ insert into public.task_instances (template_id, template_version, student_id, attempt_id, position, seed, locale, prompt, reason)
  select template_id, 1, student_id, attempt_id, 1, 1, 'ru', '{}', 'new' from public.task_instances where attempt_id = (select id from s) limit 1 $$,
  '23505', null, 'one task per place in the set');
select is(public.finish_personal((select id from s), 8), true, 'the set is finished');
select is((select max_score || ' ' || score from public.attempts where id = (select id from s)), '8.00 4.00', 'the score is stored');
insert into public.attempts (student_id, kind) values ('b1000000-0000-0000-0000-000000000002', 'personal');
select is(public.finish_personal((select id from public.attempts where kind = 'personal' and finished_at is null and student_id = 'b1000000-0000-0000-0000-000000000002'), 10, true),
  false, 'an empty set is not a result');

-- Access ---------------------------------------------------------------------------------------------
insert into public.personal_skips (student_id, topic_id) values ('b1000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000002');
select is(pg_temp.state() #>> '{topics,0,skipped}', 'true', 'a topic not taught yet is marked');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000002');
select throws_ok($$ select public.personal_state('b1000000-0000-0000-0000-000000000002') $$, '42501', null, 'the state is for the server only');
select throws_ok($$ select public.finish_personal(gen_random_uuid(), 0, true) $$, '42501', null, 'so is closing a set');
select throws_ok($$ insert into public.personal_skips (student_id, topic_id) values ('b1000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'skips are written by the server');
select is((select count(*) from public.personal_skips), 1::bigint, 'the student sees their own');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000003');
select is((select count(*) from public.personal_skips), 0::bigint, 'another family does not');
select pg_temp.reset();

select * from finish();
rollback;
