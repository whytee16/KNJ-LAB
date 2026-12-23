-- Progress: mastery rule, streaks, achievements, period totals, 14-day reports, access.
begin;
select plan(33);

create function pg_temp.new_user(p_id uuid, p_email text) returns void language sql as $$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '',
          '{"provider":"email"}', '{}', now(), now())
$$;
create function pg_temp.as_user(p_id uuid, p_aal text default 'aal1') returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated', 'aal', p_aal)::text, true)
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true)
$$;
/** n answers of a level, the first `ok` correct, `ago` days ago, 60 s each. */
create function pg_temp.solve(p_student uuid, p_template uuid, n int, ok int, ago int default 0) returns void
language plpgsql as $$
declare v_run uuid; v_attempt uuid; v_inst uuid; t public.task_templates;
begin
  select * into t from public.task_templates where id = p_template;
  insert into public.trainer_runs (student_id, topic_id, difficulty, status) values (p_student, t.topic_id, t.difficulty, 'finished') returning id into v_run;
  insert into public.attempts (student_id, kind, trainer_run_id) values (p_student, 'trainer', v_run) returning id into v_attempt;
  for i in 1..n loop
    insert into public.task_instances (template_id, template_version, student_id, attempt_id, seed, locale, prompt)
    values (p_template, 1, p_student, v_attempt, i, 'ru', '{}') returning id into v_inst;
    insert into public.attempt_answers (attempt_id, instance_id, answer, status, score, time_ms, idempotency_key, created_at)
    values (v_attempt, v_inst, '"1"', case when i <= ok then 'correct' else 'wrong' end::public.answer_status,
            case when i <= ok then 1 else 0 end, 60000, gen_random_uuid(), now() - make_interval(days => ago) + make_interval(secs => i * 0.001));
  end loop;
end $$;

select pg_temp.new_user('a1000000-0000-0000-0000-000000000001', 'pp1@example.test');
select pg_temp.new_user('a1000000-0000-0000-0000-000000000002', 'ps1@student.invalid');
select public.register_student('a1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'prog.one', 11::smallint, 'Арман', 'dev-0');
select pg_temp.new_user('a1000000-0000-0000-0000-000000000003', 'pp2@example.test');
select pg_temp.new_user('a1000000-0000-0000-0000-000000000004', 'pa@example.test');
update public.profiles set role = 'admin' where id = 'a1000000-0000-0000-0000-000000000004';
insert into public.entitlements (student_id, ends_at) values ('a1000000-0000-0000-0000-000000000002', now() + interval '30 days');

insert into public.topics (id, slug, subject_code) values
  ('a2000000-0000-0000-0000-000000000001', 'progress-one', 'geometry'),
  ('a2000000-0000-0000-0000-000000000002', 'progress-two', 'geometry');
insert into public.topic_contents (topic_id, locale, title, theory) values
  ('a2000000-0000-0000-0000-000000000001', 'ru', 'Один', 'т'), ('a2000000-0000-0000-0000-000000000002', 'ru', 'Два', 'т');
insert into public.curriculum_sections (id, curriculum_id, subject_code, grade, quarter)
  select 'a3000000-0000-0000-0000-000000000001', id, 'geometry', 11, 4 from public.curricula where is_default;
insert into public.curriculum_topics (section_id, topic_id) values
  ('a3000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001');
insert into public.task_templates (id, topic_id, type, difficulty, spec, status) values
  ('a4000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 'number', 'easy', '{"type":"number"}', 'published'),
  ('a4000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000001', 'number', 'medium', '{"type":"number"}', 'published'),
  ('a4000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000002', 'number', 'easy', '{"type":"number"}', 'published');
insert into public.tests (id, scope, topic_id, status) values
  ('a5000000-0000-0000-0000-000000000001', 'topic', 'a2000000-0000-0000-0000-000000000001', 'published');

-- Mastery ------------------------------------------------------------------------------------------
select pg_temp.solve('a1000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000001', 10, 9);
select is(public.refresh_progress('a1000000-0000-0000-0000-000000000002', array['a2000000-0000-0000-0000-000000000001']::uuid[]),
  array['tasks_10'], '10 tasks earn the first achievement');
select is(public.refresh_progress('a1000000-0000-0000-0000-000000000002', '{}'), '{}'::text[], 'an achievement is earned once');
select is((select count(*) from public.topic_mastery), 0::bigint, 'one level is not mastery');
select pg_temp.solve('a1000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000002', 9, 9);
insert into public.attempts (student_id, kind, test_id, finished_at, score, max_score) values
  ('a1000000-0000-0000-0000-000000000002', 'test', 'a5000000-0000-0000-0000-000000000001', now(), 6, 10);
select public.refresh_progress('a1000000-0000-0000-0000-000000000002', array['a2000000-0000-0000-0000-000000000001']::uuid[]);
select is((select count(*) from public.topic_mastery), 0::bigint, '60% in the test and 9 answers are not enough');
insert into public.attempts (student_id, kind, test_id, finished_at, score, max_score) values
  ('a1000000-0000-0000-0000-000000000002', 'test', 'a5000000-0000-0000-0000-000000000001', now(), 7, 10);
select public.refresh_progress('a1000000-0000-0000-0000-000000000002', array['a2000000-0000-0000-0000-000000000001']::uuid[]);
select is((select count(*) from public.topic_mastery), 0::bigint, 'the level needs 10 answers');
select pg_temp.solve('a1000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000002', 1, 0);
select is(public.refresh_progress('a1000000-0000-0000-0000-000000000002', array['a2000000-0000-0000-0000-000000000001']::uuid[]),
  array['first_mastery', 'master_geometry'], 'two levels at 90% and a 70% test confirm mastery (the only topic of the grade)');
select is((select test_best from public.topic_mastery), 0.7, 'the best test result is stored');
select is((select accuracy_by_level from public.topic_mastery), '{"easy": 0.9, "medium": 0.9}'::jsonb, 'accuracy per level is stored');

-- Only the last 30 answers of a level count.
select pg_temp.solve('a1000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000003', 40, 0, 1);
select pg_temp.solve('a1000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000003', 30, 30);
select is((select accuracy from private.topic_accuracy('a1000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000002')), 1.000,
  'old mistakes leave the window');
select is(private.topic_test_best('a1000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000002'), null, 'no topic test yet');

-- Perfect test ----------------------------------------------------------------------------------------
insert into public.attempts (student_id, kind, test_id, finished_at, score, max_score) values
  ('a1000000-0000-0000-0000-000000000002', 'test', 'a5000000-0000-0000-0000-000000000001', now(), 1, 1);
select is(public.refresh_progress('a1000000-0000-0000-0000-000000000002', '{}'), '{}'::text[], 'a one-question test is not a perfect test');
insert into public.attempts (student_id, kind, test_id, finished_at, score, max_score) values
  ('a1000000-0000-0000-0000-000000000002', 'test', 'a5000000-0000-0000-0000-000000000001', now(), 5, 5);
select is(public.refresh_progress('a1000000-0000-0000-0000-000000000002', '{}'), array['perfect_test'], 'perfect test');

-- Streak: today and yesterday are there; add a separate run of 7 days earlier.
select is((select current from private.student_streak('a1000000-0000-0000-0000-000000000002', (now() at time zone 'Asia/Almaty')::date)), 2, 'two days in a row');
select is((select current from private.student_streak('a1000000-0000-0000-0000-000000000002', (now() at time zone 'Asia/Almaty')::date + 1)), 2, 'the streak lives until the end of the next day');
select is((select current from private.student_streak('a1000000-0000-0000-0000-000000000002', (now() at time zone 'Asia/Almaty')::date + 2)), 0, 'then it breaks');
select pg_temp.solve('a1000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000003', 1, 1, g) from generate_series(5, 11) g;
select is((select best from private.student_streak('a1000000-0000-0000-0000-000000000002', (now() at time zone 'Asia/Almaty')::date)), 7, 'best streak');
select is(public.refresh_progress('a1000000-0000-0000-0000-000000000002', '{}'), array['streak_7'], 'a week in a row');

-- Reading ---------------------------------------------------------------------------------------------
select pg_temp.as_user('a1000000-0000-0000-0000-000000000002');
select is((public.student_progress('a1000000-0000-0000-0000-000000000002') ->> 'solved')::int, 97, 'the student sees totals');
-- 9 easy + 9 medium + 30 easy + 7 easy = 46*5 + 9*10 = 320; mastery 200; 20+150+1000+100+100 = 1370
select is((public.student_progress('a1000000-0000-0000-0000-000000000002') ->> 'xp')::int, 1890, 'XP: answers, mastery, achievements');
select is(jsonb_array_length(public.student_progress('a1000000-0000-0000-0000-000000000002') -> 'days'), 30, '30 days of activity');
select is(public.student_progress('a1000000-0000-0000-0000-000000000002') -> 'subjects', '[{"subject": "geometry", "topics": 1, "mastered": 1}]'::jsonb, 'mastered topics of the grade');
select is(public.topic_progress('a2000000-0000-0000-0000-000000000001') #>> '{need,levels}', '2', 'what the topic needs');
select is((select count(*) from public.parent_reports), 0::bigint, 'no reports for the student');
select throws_ok($$ select public.refresh_progress('a1000000-0000-0000-0000-000000000002', '{}') $$, '42501', null, 'progress is written by the server only');
select throws_ok($$ insert into public.user_achievements (student_id, code) values ('a1000000-0000-0000-0000-000000000002', 'tasks_500') $$, '42501', null, 'achievements cannot be forged');
select pg_temp.as_user('a1000000-0000-0000-0000-000000000003');
select throws_ok($$ select public.student_progress('a1000000-0000-0000-0000-000000000002') $$, '42501', null, 'another family sees nothing');
select is((select count(*) from public.topic_mastery) + (select count(*) from public.user_achievements), 0::bigint, 'nor through the tables');
select pg_temp.as_user('a1000000-0000-0000-0000-000000000004');
update public.progress_settings set mastery_test = 0.6;
select pg_temp.reset();
select is((select mastery_test from public.progress_settings), 0.7, 'thresholds need a second factor');

-- Reports ---------------------------------------------------------------------------------------------
delete from public.parent_reports;
select is((select count(*) from public.parent_reports where student_id = 'a1000000-0000-0000-0000-000000000002'), 0::bigint, 'a new account has no report');
update public.parent_student_links set created_at = now() - interval '30 days' where student_id = 'a1000000-0000-0000-0000-000000000002';
select public.generate_parent_reports();
select public.generate_parent_reports();
select is((select array_agg((now() at time zone 'Asia/Almaty')::date - period_end) from public.parent_reports where student_id = 'a1000000-0000-0000-0000-000000000002'),
  array[2], 'one report for the last complete 14 days, no duplicates');
select is((select (data ->> 'solved')::int from public.parent_reports where student_id = 'a1000000-0000-0000-0000-000000000002'), 7, 'only the answers of the period');
select pg_temp.as_user('a1000000-0000-0000-0000-000000000001');
select is((select count(*) from public.parent_reports), 1::bigint, 'the parent reads the report');
select pg_temp.as_user('a1000000-0000-0000-0000-000000000003');
select is((select count(*) from public.parent_reports), 0::bigint, 'another parent does not');

select * from finish();
rollback;
