-- Lab kit (ADR-0017): answer checks in labs are written by the server only, read by the student,
-- their parent and staff; the lab use guard applies.
begin;
select plan(9);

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
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true)
$$;

select pg_temp.new_user('e8000000-0000-0000-0000-000000000001', 'p1@example.test', 'parent');
select pg_temp.new_user('e8000000-0000-0000-0000-000000000002', 's1@student.invalid', 'parent');
select public.register_student('e8000000-0000-0000-0000-000000000002', 'e8000000-0000-0000-0000-000000000001', 'kit.one', 7::smallint, 'Арман', 'dev-0');
select pg_temp.new_user('e8000000-0000-0000-0000-000000000003', 'p2@example.test', 'parent');
select pg_temp.new_user('e8000000-0000-0000-0000-000000000004', 's2@student.invalid', 'parent');
select public.register_student('e8000000-0000-0000-0000-000000000004', 'e8000000-0000-0000-0000-000000000003', 'kit.two', 7::smallint, 'Дана', 'dev-0');

select is((select count(*)::int from public.labs where code = 'average-speed' and status = 'draft' and is_free_demo), 1,
  'Ф-01 is registered as a free-demo draft');

-- The guard: a draft lab takes no checks, even from the server.
select throws_ok($$ insert into public.lab_checks (student_id, lab_id, ask, status)
  select 'e8000000-0000-0000-0000-000000000002', id, 'vAvg', 'wrong' from public.labs where code = 'average-speed' $$,
  '23514', null, 'checks need a published lab');
update public.labs set status = 'published', published_at = now() where code = 'average-speed';
select throws_ok($$ insert into public.lab_checks (student_id, lab_id, ask, status)
  select 'e8000000-0000-0000-0000-000000000001', id, 'vAvg', 'wrong' from public.labs where code = 'average-speed' $$,
  '23514', null, 'checks are for students only');
select lives_ok($$ insert into public.lab_checks (student_id, lab_id, ask, status, mistake)
  select 'e8000000-0000-0000-0000-000000000002', id, 'vAvg', 'mistake', 'arithmeticMean' from public.labs where code = 'average-speed' $$,
  'the server records a student check');
select throws_ok($$ insert into public.lab_checks (student_id, lab_id, ask, status)
  select 'e8000000-0000-0000-0000-000000000002', id, 'vAvg', '40 km/h' from public.labs where code = 'average-speed' $$,
  '23514', null, 'only an outcome is stored, never an answer');

-- Clients cannot write; reading is limited to the student, their parent and staff.
select pg_temp.as_user('e8000000-0000-0000-0000-000000000002');
select throws_ok($$ insert into public.lab_checks (student_id, lab_id, ask, status)
  select 'e8000000-0000-0000-0000-000000000002', id, 'vAvg', 'correct' from public.labs where code = 'average-speed' $$,
  '42501', null, 'a student cannot write checks (only the server does)');
select is((select count(*)::int from public.lab_checks), 1, 'the student sees their checks');
select pg_temp.as_user('e8000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.lab_checks), 1, 'their parent sees them');
select pg_temp.as_user('e8000000-0000-0000-0000-000000000004');
select is((select count(*)::int from public.lab_checks), 0, 'another student does not');
select pg_temp.reset();

select * from finish();
rollback;
