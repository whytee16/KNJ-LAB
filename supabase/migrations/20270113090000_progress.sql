-- Stage 6: confirmed mastery of topics, activity, XP, streaks, achievements, 14-day parent reports.
-- See DATABASE.md §6, §9 and ADR-0020.
--
-- Rules:
--   * attempt_answers is the only source of truth. Totals, XP, streaks and study time are computed
--     from it on read, so there are no counters that can drift.
--   * Only facts that must survive later activity are stored: a mastered topic, an earned
--     achievement, a report that was already shown to the parent.
--   * All writes are service-only functions; students and parents read.

-- ---------------------------------------------------------------------------------------------
-- Thresholds (one row, editable by an admin)
-- ---------------------------------------------------------------------------------------------
create table public.progress_settings (
  id boolean primary key default true check (id),
  mastery_accuracy numeric(4, 3) not null default 0.8 check (mastery_accuracy between 0.5 and 1),
  mastery_window smallint not null default 30 check (mastery_window between 5 and 100),
  mastery_min_answers smallint not null default 10 check (mastery_min_answers between 1 and 100),
  mastery_test numeric(4, 3) not null default 0.7 check (mastery_test between 0.5 and 1),
  updated_at timestamptz not null default now()
);
insert into public.progress_settings default values;
create trigger progress_settings_touch before update on public.progress_settings
  for each row execute function private.touch_updated_at();

create table public.topic_mastery (
  student_id uuid not null references public.profiles (id) on delete cascade,
  topic_id uuid not null references public.topics (id) on delete cascade,
  -- {"easy": 0.9, "medium": 0.83}: accuracy per level at the moment of confirmation
  accuracy_by_level jsonb not null check (jsonb_typeof(accuracy_by_level) = 'object'),
  test_best numeric(4, 3) not null check (test_best between 0 and 1),
  mastered_at timestamptz not null default now(),
  primary key (student_id, topic_id)
);

create table public.achievements (
  code text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  kind text not null check (kind in ('tasks', 'streak', 'mastered', 'perfect_test', 'subject')),
  threshold integer not null check (threshold > 0),
  subject_code text references public.subjects (code),
  xp integer not null check (xp >= 0),
  sort smallint not null,
  check ((kind = 'subject') = (subject_code is not null))
);
insert into public.achievements (code, kind, threshold, subject_code, xp, sort) values
  ('tasks_10', 'tasks', 10, null, 20, 1),
  ('tasks_100', 'tasks', 100, null, 100, 2),
  ('tasks_500', 'tasks', 500, null, 300, 3),
  ('streak_7', 'streak', 7, null, 100, 4),
  ('streak_30', 'streak', 30, null, 400, 5),
  ('perfect_test', 'perfect_test', 1, null, 100, 6),
  ('first_mastery', 'mastered', 1, null, 150, 7),
  -- threshold = percent of the subject's topics in the student's grade
  ('master_algebra', 'subject', 80, 'algebra', 1000, 8),
  ('master_geometry', 'subject', 80, 'geometry', 1000, 9),
  ('master_physics', 'subject', 80, 'physics', 1000, 10);

create table public.user_achievements (
  student_id uuid not null references public.profiles (id) on delete cascade,
  code text not null references public.achievements (code) on delete cascade,
  earned_at timestamptz not null default now(),
  primary key (student_id, code)
);

create table public.parent_reports (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  period_start date not null,
  period_end date not null,
  -- Numbers and topic ids only; the page renders them in the parent's language.
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  unique (student_id, period_start),
  check (period_end > period_start)
);
create index parent_reports_student on public.parent_reports (student_id, period_start desc);
create index parent_reports_to_notify on public.parent_reports (created_at) where notified_at is null;

-- ---------------------------------------------------------------------------------------------
-- Reading helpers. `day` is the calendar day in Almaty: that is what "a day in a row" means.
-- ---------------------------------------------------------------------------------------------
create function private.student_answers(p_student uuid)
returns table (
  topic_id uuid, difficulty public.difficulty, correct boolean, kind public.attempt_kind,
  seconds numeric, answered_at timestamptz, day date
)
language sql stable security definer set search_path = ''
as $$
  select t.topic_id, t.difficulty, a.status = 'correct', at.kind,
         -- A tab left open is not study time: at most 10 minutes per task.
         least(coalesce(a.time_ms, 0), 600000) / 1000.0,
         a.created_at, (a.created_at at time zone 'Asia/Almaty')::date
    from public.attempts at
    join public.attempt_answers a on a.attempt_id = at.id
    join public.task_instances i on i.id = a.instance_id
    join public.task_templates t on t.id = i.template_id
   where at.student_id = p_student
     -- Tasks left blank in a test were not solved.
     and a.answer not in ('""'::jsonb, '[]'::jsonb, '{}'::jsonb, 'null'::jsonb)
$$;

create function private.topic_accuracy(p_student uuid, p_topic uuid)
returns table (difficulty public.difficulty, answers bigint, accuracy numeric)
language sql stable security definer set search_path = ''
as $$
  select r.difficulty, count(*), round(avg(r.correct::int), 3)
    from (
      select a.difficulty, a.correct,
             row_number() over (partition by a.difficulty order by a.answered_at desc) as n
        from private.student_answers(p_student) a
       where a.topic_id = p_topic
    ) r, public.progress_settings s
   where r.n <= s.mastery_window
   group by r.difficulty
$$;

create function private.topic_test_best(p_student uuid, p_topic uuid)
returns numeric
language sql stable security definer set search_path = ''
as $$
  select round(max(at.score / at.max_score), 3)
    from public.attempts at join public.tests t on t.id = at.test_id
   where at.student_id = p_student and at.finished_at is not null and at.max_score > 0
     and t.scope = 'topic' and t.topic_id = p_topic
$$;

/** Published topics of the default curriculum for a grade, one row per topic. */
create function private.grade_topics(p_grade smallint)
returns table (topic_id uuid, subject_code text)
language sql stable security definer set search_path = ''
as $$
  select distinct ct.topic_id, s.subject_code
    from public.curricula c
    join public.curriculum_sections s on s.curriculum_id = c.id
    join public.curriculum_topics ct on ct.section_id = s.id
   where c.is_default and s.grade = p_grade
     and exists (select 1 from public.topic_contents tc where tc.topic_id = ct.topic_id)
$$;

/** Current run of consecutive days (still alive if the last day is yesterday) and the best one. */
create function private.student_streak(p_student uuid, p_today date)
returns table (current integer, best integer)
language sql stable security definer set search_path = ''
as $$
  with days as (select distinct day from private.student_answers(p_student) where day <= p_today),
  runs as (
    select max(day) as last_day, count(*)::int as len
      from (select day, day - (row_number() over (order by day))::int as grp from days) g
     group by grp
  )
  select coalesce(max(len) filter (where last_day >= p_today - 1), 0), coalesce(max(len), 0) from runs
$$;

/** Totals for calendar days [p_from, p_to). Used by the cabinet, the parent page and reports. */
create function private.student_period(p_student uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with a as (select * from private.student_answers(p_student) where day >= p_from and day < p_to),
  labs as (
    select count(*) as sessions, coalesce(sum(duration_s), 0) as seconds
      from public.lab_sessions
     where student_id = p_student
       and (updated_at at time zone 'Asia/Almaty')::date >= p_from
       and (updated_at at time zone 'Asia/Almaty')::date < p_to
  ),
  tests as (
    select count(*) as n, round(100 * avg(score / max_score)) as percent
      from public.attempts
     where student_id = p_student and kind = 'test' and max_score > 0
       and (finished_at at time zone 'Asia/Almaty')::date >= p_from
       and (finished_at at time zone 'Asia/Almaty')::date < p_to
  ),
  per_topic as (
    select topic_id, count(*) as solved, count(*) filter (where correct) as correct from a group by topic_id
  )
  select jsonb_build_object(
    'solved', (select count(*) from a),
    'correct', (select count(*) from a where correct),
    'activeDays', (select count(distinct day) from a),
    'minutes', round(((select coalesce(sum(seconds), 0) from a) + labs.seconds) / 60.0),
    'labSessions', labs.sessions,
    'tests', tests.n,
    'testPercent', tests.percent,
    'subjects', (
      select coalesce(jsonb_agg(jsonb_build_object('subject', x.subject_code, 'solved', x.solved, 'correct', x.correct) order by x.subject_code), '[]')
        from (select t.subject_code, sum(p.solved)::int as solved, sum(p.correct)::int as correct
                from per_topic p join public.topics t on t.id = p.topic_id group by t.subject_code) x
    ),
    'studied', (select coalesce(jsonb_agg(topic_id order by solved desc, topic_id), '[]') from per_topic),
    'mastered', (
      select coalesce(jsonb_agg(m.topic_id order by m.mastered_at), '[]') from public.topic_mastery m
       where m.student_id = p_student
         and (m.mastered_at at time zone 'Asia/Almaty')::date >= p_from
         and (m.mastered_at at time zone 'Asia/Almaty')::date < p_to
    ),
    -- Topics that need attention: enough answers to judge, and most errors first.
    'weak', (
      select coalesce(jsonb_agg(jsonb_build_object('topic', w.topic_id, 'solved', w.solved, 'correct', w.correct) order by w.correct::numeric / w.solved, w.solved desc), '[]')
        from (select * from per_topic where solved >= 5 and correct < 0.7 * solved
               order by correct::numeric / solved, solved desc limit 5) w
    )
  )
  from labs, tests
$$;

revoke all on function private.student_answers(uuid) from public;
revoke all on function private.topic_accuracy(uuid, uuid) from public;
revoke all on function private.topic_test_best(uuid, uuid) from public;
revoke all on function private.grade_topics(smallint) from public;
revoke all on function private.student_streak(uuid, date) from public;
revoke all on function private.student_period(uuid, date, date) from public;

-- ---------------------------------------------------------------------------------------------
-- Writing: called by the server after a recorded answer or a finished test
-- ---------------------------------------------------------------------------------------------
/**
 * Confirms mastery of the topic and awards achievements. Idempotent.
 * Mastery: accuracy over the last answers on at least two levels (or on all levels the topic has,
 * if fewer) plus a passed topic test. Easy is the only free level, so two levels always include
 * a paid one. Returns the codes earned by this call.
 */
create function public.refresh_progress(p_student uuid, p_topics uuid[])
returns text[] language plpgsql security definer set search_path = ''
as $$
declare
  s public.progress_settings;
  v_topic uuid;
  v_levels integer;
  v_need integer;
  v_acc jsonb;
  v_test numeric;
  v_solved bigint;
  v_streak integer;
  v_grade smallint;
  v_new text[];
begin
  select * into s from public.progress_settings;
  foreach v_topic in array coalesce(p_topics, '{}') loop
    continue when exists (select 1 from public.topic_mastery where student_id = p_student and topic_id = v_topic);
    v_test := private.topic_test_best(p_student, v_topic);
    continue when v_test is null or v_test < s.mastery_test;
    select count(*), jsonb_object_agg(difficulty, accuracy) into v_levels, v_acc
      from private.topic_accuracy(p_student, v_topic)
     where answers >= s.mastery_min_answers and accuracy >= s.mastery_accuracy;
    select least(2, count(distinct difficulty)) into v_need
      from public.task_templates where topic_id = v_topic and status = 'published';
    if v_need > 0 and v_levels >= v_need then
      insert into public.topic_mastery (student_id, topic_id, accuracy_by_level, test_best)
      values (p_student, v_topic, v_acc, v_test) on conflict do nothing;
    end if;
  end loop;

  select count(*) into v_solved from private.student_answers(p_student);
  select best into v_streak from private.student_streak(p_student, (now() at time zone 'Asia/Almaty')::date);
  select grade into v_grade from public.student_profiles where profile_id = p_student;
  with earned as (
    select a.code from public.achievements a
     where case a.kind
       when 'tasks' then v_solved >= a.threshold
       when 'streak' then v_streak >= a.threshold
       when 'mastered' then (select count(*) from public.topic_mastery m where m.student_id = p_student) >= a.threshold
       -- A one-question test is not an achievement.
       when 'perfect_test' then exists (
         select 1 from public.attempts t where t.student_id = p_student and t.kind = 'test'
            and t.finished_at is not null and t.max_score >= 5 and t.score = t.max_score)
       when 'subject' then coalesce((
         select 100 * count(m.topic_id) >= a.threshold * count(*)
           from private.grade_topics(v_grade) g
           left join public.topic_mastery m on m.topic_id = g.topic_id and m.student_id = p_student
          where g.subject_code = a.subject_code having count(*) > 0), false)
     end
  ), ins as (
    insert into public.user_achievements (student_id, code) select p_student, code from earned
    on conflict do nothing returning code
  )
  select coalesce(array_agg(code), '{}') into v_new from ins;
  return v_new;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Reading: one document for the student's cabinet and the parent page
-- ---------------------------------------------------------------------------------------------
create function public.student_progress(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  v_grade smallint;
begin
  if auth.uid() is null or not (auth.uid() = p_student or private.is_parent_of(p_student) or private.is_admin()) then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  select grade into v_grade from public.student_profiles where profile_id = p_student;
  return (
    select jsonb_build_object(
      'solved', count(*),
      'correct', count(*) filter (where correct),
      'xp', coalesce(sum(case when correct then case difficulty
              when 'easy' then 5 when 'medium' then 10 when 'sufficient' then 15 else 20 end end), 0)
            + 200 * (select count(*) from public.topic_mastery where student_id = p_student)
            + (select coalesce(sum(a.xp), 0) from public.user_achievements u
                 join public.achievements a on a.code = u.code where u.student_id = p_student)
    ) from private.student_answers(p_student)
  ) || jsonb_build_object(
    'streak', (select jsonb_build_object('current', current, 'best', best) from private.student_streak(p_student, v_today)),
    'week', private.student_period(p_student, v_today - 6, v_today + 1),
    'month', private.student_period(p_student, v_today - 29, v_today + 1),
    'days', (
      select jsonb_agg(jsonb_build_object('day', d.day, 'solved', coalesce(x.n, 0)) order by d.day)
        from (select (v_today - g)::date as day from generate_series(0, 29) g) d
        left join (select day, count(*) as n from private.student_answers(p_student) group by day) x on x.day = d.day
    ),
    'subjects', (
      select coalesce(jsonb_agg(jsonb_build_object('subject', q.subject_code, 'topics', q.topics, 'mastered', q.mastered) order by q.subject_code), '[]')
        from (select g.subject_code, count(*) as topics, count(m.topic_id) as mastered
                from private.grade_topics(v_grade) g
                left join public.topic_mastery m on m.topic_id = g.topic_id and m.student_id = p_student
               group by g.subject_code) q
    ),
    'achievements', (
      select jsonb_agg(jsonb_build_object('code', a.code, 'earnedAt', u.earned_at) order by a.sort)
        from public.achievements a
        left join public.user_achievements u on u.code = a.code and u.student_id = p_student
    )
  );
end $$;

/** What is still missing for mastery of one topic (shown on the topic page). */
create function public.topic_progress(p_topic uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'masteredAt', (select mastered_at from public.topic_mastery where student_id = auth.uid() and topic_id = p_topic),
    'levels', (select coalesce(jsonb_object_agg(difficulty, jsonb_build_object('answers', answers, 'accuracy', accuracy)), '{}')
                 from private.topic_accuracy(auth.uid(), p_topic)),
    'testBest', private.topic_test_best(auth.uid(), p_topic),
    'need', jsonb_build_object(
      'levels', (select least(2, count(distinct difficulty)) from public.task_templates where topic_id = p_topic and status = 'published'),
      'answers', s.mastery_min_answers, 'accuracy', s.mastery_accuracy, 'test', s.mastery_test)
  ) from public.progress_settings s
$$;

-- ---------------------------------------------------------------------------------------------
-- 14-day reports
-- ---------------------------------------------------------------------------------------------
/**
 * Creates the report for the last complete 14-day period of every student, counted from the day
 * the account was linked to the parent. Safe to run any number of times a day; a missed run is
 * caught up by the next one (only the latest period, not the whole history).
 */
create function public.generate_parent_reports(p_today date default (now() at time zone 'Asia/Almaty')::date)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  with starts as (
    select student_id, min((created_at at time zone 'Asia/Almaty')::date) as first_day
      from public.parent_student_links where status = 'active' group by student_id
  ), periods as (
    select student_id, first_day + 14 * ((p_today - first_day) / 14 - 1) as p_start
      from starts where p_today - first_day >= 14
  )
  insert into public.parent_reports (student_id, period_start, period_end, data)
  select student_id, p_start, p_start + 14,
         private.student_period(student_id, p_start, p_start + 14)
           || jsonb_build_object('previousSolved', (private.student_period(student_id, p_start - 14, p_start) ->> 'solved')::int)
    from periods p
   where not exists (select 1 from public.parent_reports r where r.student_id = p.student_id and r.period_start = p.p_start)
  on conflict (student_id, period_start) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.refresh_progress(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.generate_parent_reports(date) from public, anon, authenticated;
revoke all on function public.student_progress(uuid) from public, anon;
revoke all on function public.topic_progress(uuid) from public, anon;
grant execute on function public.refresh_progress(uuid, uuid[]) to service_role;
grant execute on function public.generate_parent_reports(date) to service_role;
grant execute on function public.student_progress(uuid) to authenticated;
grant execute on function public.topic_progress(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Grants and row level security
-- ---------------------------------------------------------------------------------------------
revoke all on public.progress_settings, public.topic_mastery, public.achievements,
  public.user_achievements, public.parent_reports from anon, authenticated;
grant select on public.progress_settings, public.achievements to authenticated;
grant update (mastery_accuracy, mastery_window, mastery_min_answers, mastery_test) on public.progress_settings to authenticated;
grant select on public.topic_mastery, public.user_achievements, public.parent_reports to authenticated;

alter table public.progress_settings enable row level security;
alter table public.topic_mastery enable row level security;
alter table public.achievements enable row level security;
alter table public.user_achievements enable row level security;
alter table public.parent_reports enable row level security;

create policy progress_settings_read on public.progress_settings for select to authenticated using (true);
create policy progress_settings_write on public.progress_settings for update to authenticated
  using (private.is_admin() and private.has_aal2()) with check (private.is_admin() and private.has_aal2());
create policy achievements_read on public.achievements for select to authenticated using (true);
create policy topic_mastery_read on public.topic_mastery for select to authenticated
  using (student_id = (select auth.uid()) or private.is_parent_of(student_id) or private.is_admin());
create policy user_achievements_read on public.user_achievements for select to authenticated
  using (student_id = (select auth.uid()) or private.is_parent_of(student_id) or private.is_admin());
-- Reports are for the parent; the student sees the same numbers in the cabinet.
create policy parent_reports_read on public.parent_reports for select to authenticated
  using (private.is_parent_of(student_id) or private.is_admin());
