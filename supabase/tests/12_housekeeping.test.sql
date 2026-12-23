begin;
select plan(3);
insert into private.rate_limits (key, window_start, hits)
  values ('t:old', now() - interval '3 days', 1), ('t:new', now(), 1);
select public.purge_rate_limits();
select is((select count(*)::int from private.rate_limits where key = 't:old'), 0, 'old window removed');
select is((select count(*)::int from private.rate_limits where key = 't:new'), 1, 'current window kept');
select ok(not has_function_privilege('authenticated', 'public.purge_rate_limits()', 'execute'), 'users cannot call it');
select * from finish();
rollback;
