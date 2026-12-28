-- Signs of copying: who reads them, that no client writes them, what the table accepts, cleanup.
begin;
select plan(12);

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

select pg_temp.new_user('b1000000-0000-0000-0000-000000000001', 'sp1@example.test');
select pg_temp.new_user('b1000000-0000-0000-0000-000000000002', 'ss1@student.invalid');
select public.register_student('b1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'sig.one', 8::smallint, 'Арман', 'dev-0');
select pg_temp.new_user('b1000000-0000-0000-0000-000000000003', 'sp2@example.test');
select pg_temp.new_user('b1000000-0000-0000-0000-000000000004', 'ss2@student.invalid');
select public.register_student('b1000000-0000-0000-0000-000000000004', 'b1000000-0000-0000-0000-000000000003', 'sig.two', 8::smallint, 'Дана', 'dev-0');

insert into public.attempts (id, student_id, kind) values
  ('b2000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', 'test'),
  ('b2000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000002', 'test');
insert into public.answer_signals (student_id, attempt_id, leaves, away_s, created_at) values
  ('b1000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000001', 3, 90, now()),
  ('b1000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000002', 1, 5, now() - interval '91 days');

select throws_ok($$ insert into public.answer_signals (student_id, attempt_id, leaves)
  values ('b1000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000001', 1) $$,
  '23505', null, 'a test has one row for the whole page');
select throws_ok($$ insert into public.answer_signals (student_id, attempt_id, away_s)
  values ('b1000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000001', 5) $$,
  '23514', null, 'a row without a sign is refused');

select pg_temp.as_user('b1000000-0000-0000-0000-000000000001');
select is((select count(*) from public.answer_signals), 2::bigint, 'the parent reads the signs of their child');
select throws_ok($$ delete from public.answer_signals $$, '42501', null, 'the parent cannot delete them');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000002');
select is((select count(*) from public.answer_signals), 2::bigint, 'the student sees what is recorded');
select throws_ok($$ update public.answer_signals set leaves = 1 $$, '42501', null, 'the student cannot change it');
select throws_ok($$ insert into public.answer_signals (student_id, attempt_id, leaves)
  values ('b1000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000001', 1) $$,
  '42501', null, 'the student cannot write rows');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000003');
select is((select count(*) from public.answer_signals), 0::bigint, 'another parent sees nothing');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000004');
select is((select count(*) from public.answer_signals), 0::bigint, 'another student sees nothing');
select throws_ok($$ select public.purge_answer_signals() $$, '42501', null, 'cleanup is for the server only');

select pg_temp.reset();
select is(public.purge_answer_signals(), 1, 'rows older than 90 days are removed');
select is((select count(*) from public.answer_signals), 1::bigint, 'recent rows stay');

select * from finish();
rollback;
