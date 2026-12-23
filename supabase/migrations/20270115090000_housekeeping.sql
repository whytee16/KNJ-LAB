-- Old rate-limit windows are removed by the daily job (ADR-0005). The longest window is one day.
create function public.purge_rate_limits()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from private.rate_limits where window_start < now() - interval '2 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.purge_rate_limits() from public, anon, authenticated;
grant execute on function public.purge_rate_limits() to service_role;
