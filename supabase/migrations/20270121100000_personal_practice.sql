-- Personal practice: tasks chosen for one student from their own answers. See ADR-0023.
--
-- Rules:
--   * attempt_answers stays the only source of truth (ADR-0020): mistakes and weak topics are
--     computed on read. Only two new facts are stored: why a task was given, and a topic the
--     student has not been taught yet.
--   * The choice of the next task is made by the server (features/personal/plan.ts) from
--     personal_state(). Paid levels are still guarded by the trigger on task_instances.

/** Why the task was given: shown to the student and used to keep the mix of a set. */
alter table public.task_instances
  add column reason text check (reason in ('mistake', 'weak', 'new', 'review'));

/** Two renders of the page at once must not issue two tasks for the same place in the set. */
create unique index task_instances_personal_position on public.task_instances (attempt_id, position)
  where reason is not null;

/** One unfinished set per student. */
create unique index attempts_one_personal on public.attempts (student_id)
  where kind = 'personal' and finished_at is null;

/** "We have not covered this yet": the topic is not offered as new for 30 days. */
create table public.personal_skips (
  student_id uuid not null references public.profiles (id) on delete cascade,
  topic_id uuid not null references public.topics (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (student_id, topic_id)
);

-- ---------------------------------------------------------------------------------------------
-- Reading helpers
-- ---------------------------------------------------------------------------------------------
/**
 * Mistakes of the last 60 days: the latest wrong answer per published template and the correct
 * answers after it. A mistake is fixed by correct answers on two different days, so remembering
 * the number for five minutes does not count. `due` is the first day the task may come back:
 * with other numbers it may return the same day, a task without parameters only the next day.
 */
create function private.student_mistakes(p_student uuid)
returns table (
  template_id uuid, topic_id uuid, difficulty public.difficulty, instance_id uuid,
  wrong_at timestamptz, right_days integer, due date
)
language sql stable security definer set search_path = ''
as $$
  with a as (
    select i.template_id, a.instance_id, a.status = 'correct' as correct, a.created_at as answered_at,
           (a.created_at at time zone 'Asia/Almaty')::date as day
      from public.attempts at
      join public.attempt_answers a on a.attempt_id = at.id
      join public.task_instances i on i.id = a.instance_id
     where at.student_id = p_student and a.created_at > now() - interval '60 days'
       -- Tasks left blank in a test were not solved (same rule as private.student_answers).
       and a.answer not in ('""'::jsonb, '[]'::jsonb, '{}'::jsonb, 'null'::jsonb)
  ), w as (
    select distinct on (template_id) template_id, instance_id, answered_at, day
      from a where not correct order by template_id, answered_at desc, instance_id
  ), f as (
    select w.template_id, count(distinct a.day)::int as right_days, max(a.day) as last_right
      from w left join a on a.template_id = w.template_id and a.correct and a.answered_at > w.answered_at
     group by w.template_id
  )
  select t.id, t.topic_id, t.difficulty, w.instance_id, w.answered_at, f.right_days,
         case when f.right_days > 0 then f.last_right + 1
              when jsonb_array_length(coalesce(t.spec -> 'params', '[]')) > 0 then w.day
              else w.day + 1 end
    from w join f using (template_id) join public.task_templates t on t.id = w.template_id
   where t.status = 'published'
$$;

/** School quarter by the calendar month (Kazakhstan); summer counts as the whole year. */
create function private.school_quarter(p_day date)
returns smallint language sql immutable set search_path = ''
as $$
  select (case when extract(month from p_day) in (9, 10) then 1
               when extract(month from p_day) in (11, 12) then 2
               when extract(month from p_day) in (1, 2, 3) then 3 else 4 end)::smallint
$$;

/**
 * Everything the server needs to choose the next task: topics of the student's grade up to the
 * current quarter plus every topic they have already practised, with the last 10 answers of
 * each, and the open mistakes.
 */
create function public.personal_state(
  p_student uuid, p_today date default (now() at time zone 'Asia/Almaty')::date
)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with a as (select * from private.student_answers(p_student)),
  grade as (
    select ct.topic_id, min(s.quarter * 1000000 + s.sort * 1000 + ct.sort) as ord
      from public.student_profiles sp
      join public.curricula c on c.is_default
      join public.curriculum_sections s on s.curriculum_id = c.id and s.grade = sp.grade
      join public.curriculum_topics ct on ct.section_id = s.id
     where sp.profile_id = p_student and s.quarter <= private.school_quarter(p_today)
     group by ct.topic_id
  ),
  pool as (
    select x.topic_id, min(x.ord) as ord
      from (select topic_id, ord from grade union all select distinct topic_id, 9999999 from a) x
     where exists (select 1 from public.topic_contents tc where tc.topic_id = x.topic_id)
     group by x.topic_id
  ),
  levels as (
    select topic_id, jsonb_object_agg(difficulty, n) as by_level
      from (select t.topic_id, t.difficulty, count(*) as n from public.task_templates t
             where t.status = 'published' and t.topic_id in (select topic_id from pool)
             group by t.topic_id, t.difficulty) q
     group by topic_id
  ),
  recent as (
    select topic_id, max(day) as last_day,
           jsonb_agg(jsonb_build_object('level', difficulty, 'correct', correct) order by answered_at desc)
             filter (where n <= 10) as answers
      from (select a.*, row_number() over (partition by topic_id order by answered_at desc) as n from a) q
     group by topic_id
  ),
  m as (select * from private.student_mistakes(p_student))
  select jsonb_build_object(
    'today', p_today,
    'topics', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.topic_id, 'subject', t.subject_code, 'levels', l.by_level,
               'answers', coalesce(r.answers, '[]'), 'lastDay', r.last_day,
               'skipped', exists (select 1 from public.personal_skips k
                                   where k.student_id = p_student and k.topic_id = p.topic_id
                                     and k.created_at > now() - interval '30 days')
             ) order by p.ord, p.topic_id), '[]')
        from pool p join public.topics t on t.id = p.topic_id
        join levels l on l.topic_id = p.topic_id
        left join recent r on r.topic_id = p.topic_id
    ),
    'mistakes', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'template', template_id, 'topic', topic_id, 'level', difficulty,
               'instance', instance_id, 'rightDays', right_days, 'due', due
             ) order by due, wrong_at, template_id), '[]')
        from m where right_days < 2
    ),
    'fixed', (select count(*) from m where right_days >= 2)
  )
$$;

/**
 * Closes the set when `p_size` tasks are answered (or at once with p_force, when there is nothing
 * left to give). Idempotent. Returns true if the set is finished.
 */
create function public.finish_personal(p_attempt uuid, p_size integer, p_force boolean default false)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_n integer;
  v_score numeric;
begin
  perform 1 from public.attempts where id = p_attempt and kind = 'personal' for update;
  if not found then
    return false;
  end if;
  select count(*), coalesce(sum(score), 0) into v_n, v_score
    from public.attempt_answers where attempt_id = p_attempt;
  if v_n = 0 or (v_n < p_size and not p_force) then
    return false;
  end if;
  update public.attempts set finished_at = now(), score = v_score, max_score = v_n
   where id = p_attempt and finished_at is null;
  return true;
end $$;

revoke all on function private.student_mistakes(uuid) from public;
revoke all on function private.school_quarter(date) from public;
revoke all on function public.personal_state(uuid, date) from public, anon, authenticated;
revoke all on function public.finish_personal(uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.personal_state(uuid, date) to service_role;
grant execute on function public.finish_personal(uuid, integer, boolean) to service_role;

revoke all on public.personal_skips from anon, authenticated;
grant select on public.personal_skips to authenticated;
grant select, insert, update, delete on public.personal_skips to service_role;
alter table public.personal_skips enable row level security;
create policy personal_skips_read on public.personal_skips for select to authenticated
  using (student_id = (select auth.uid()) or private.is_parent_of(student_id));
