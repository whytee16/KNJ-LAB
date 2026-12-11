-- Labs of the specification, common base (ADR-0017).
--   * lab_checks — every «Мой ответ» check a student makes in a lab opened from a task: which
--     task, which quantity, the outcome. No answers and no grades are stored; the expected value
--     never leaves the server. Written by the server only (service role) after it has verified
--     the task instance belongs to the student; the lab use guard applies (published lab,
--     student, pass for a non-demo lab).
--   * The reference lab of the kit, Ф-01 «Средняя скорость» (model: packages/physics/src/kit).
--     For kit labs default_params holds the scene state; the server validates it with the
--     model's schema (parseState).

create table public.lab_checks (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  lab_id uuid not null references public.labs (id) on delete restrict,
  instance_id uuid references public.task_instances (id) on delete set null,
  ask text not null check (ask ~ '^[a-zA-Z][a-zA-Z0-9_]{0,23}$'),
  status text not null check (status in ('correct', 'wrong', 'units', 'mistake', 'invalid', 'blocked')),
  mistake text check (mistake is null or mistake ~ '^[a-zA-Z][a-zA-Z0-9]{0,39}$'),
  created_at timestamptz not null default now()
);
create index lab_checks_student on public.lab_checks (student_id, created_at desc);
create index lab_checks_instance on public.lab_checks (instance_id) where instance_id is not null;
comment on table public.lab_checks is
  'Answer checks in labs opened from tasks (ADR-0017). Outcome only: no answers, no expected values, no grades.';

create trigger lab_checks_guard before insert on public.lab_checks
  for each row execute function private.lab_use_guard();

revoke all on public.lab_checks from anon, authenticated;
grant select on public.lab_checks to authenticated;
alter table public.lab_checks enable row level security;
create policy lab_checks_read on public.lab_checks for select to authenticated
  using (student_id = (select auth.uid()) or private.is_parent_of(student_id) or private.is_staff());

-- Ф-01: free demo, as the reference lab of the kit (the methodologist can change the flag).
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('average-speed', 'physics', 'physics', 7, '{}', true, 5);
