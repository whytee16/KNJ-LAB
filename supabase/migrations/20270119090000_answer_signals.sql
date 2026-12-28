-- Signs that an answer may not be the student's own work: leaving the page, pasting an answer,
-- copying the statement. See DATABASE.md §5 and ADR-0024.
--
-- Rules:
--   * Counts only: never the pasted or copied text, never which site or app was opened.
--   * A row exists only when there is something to show.
--   * The numbers come from the student's browser: they are a reason to talk, not a proof, and
--     nothing (score, mastery, XP) depends on them.
--   * Written by the server; read by the student and their parent.
create table public.answer_signals (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  -- null: the whole test (its tasks share one page, so leaving belongs to the attempt)
  instance_id uuid references public.task_instances (id) on delete cascade,
  leaves smallint not null default 0 check (leaves between 0 and 999),
  away_s integer not null default 0 check (away_s between 0 and 86400),
  pastes smallint not null default 0 check (pastes between 0 and 999),
  -- of the pastes, those made within a minute after coming back to the page
  return_pastes smallint not null default 0 check (return_pastes between 0 and pastes),
  copies smallint not null default 0 check (copies between 0 and 999),
  created_at timestamptz not null default now(),
  unique nulls not distinct (attempt_id, instance_id),
  check (leaves + pastes + copies > 0)
);
create index answer_signals_student on public.answer_signals (student_id, created_at desc);
create index answer_signals_instance on public.answer_signals (instance_id);

revoke all on public.answer_signals from anon, authenticated;
grant select on public.answer_signals to authenticated;
alter table public.answer_signals enable row level security;
create policy answer_signals_read on public.answer_signals for select to authenticated
  using (student_id = (select auth.uid()) or private.is_parent_of(student_id));

/** Behaviour data of minors is not kept longer than it is useful: 90 days. */
create function public.purge_answer_signals()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.answer_signals where created_at < now() - interval '90 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.purge_answer_signals() from public, anon, authenticated;
grant execute on function public.purge_answer_signals() to service_role;
