-- Topics are checked and published without a person (ADR-0022, replaces the mandatory approval of
-- ADR-0018 for automatic drafts).
--
-- 1. autopublish_queue(): topics that have something to publish or changed since the last run.
-- 2. autopublish_topic(): stores the result of the automatic checks and, in the same transaction,
--    publishes the topic text and every task without flags. A flagged task is held back alone; a
--    flag on the topic text holds back the topic.
-- 3. hold_low_success_templates(): a task almost nobody solves goes off the shelf by itself: the
--    checks cannot see a wrong key, the answers of students can.
--
-- A person's decision always wins: material returned, withdrawn, edited without being submitted, or
-- failed by a teacher is never published here. Automatic drafts keep content_origin = 'ai_draft':
-- no person has read them, and the topic page says so (checked_method = 'auto').

-- ---------------------------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------------------------
alter table public.content_autochecks
  add column auto_run boolean not null default false,
  add column rules integer,
  add column held uuid[] not null default '{}',
  add column text_held boolean not null default false;
comment on column public.content_autochecks.auto_run is 'Recorded by autopublish_topic(), not by a person.';
comment on column public.content_autochecks.rules is 'AUTOCHECK_RULES the check ran with; a newer version is a reason to check again.';
comment on column public.content_autochecks.held is 'Templates with flags: not published by this run.';

alter table public.task_templates
  add column edited_by uuid references public.profiles (id) on delete set null,
  add column held_version integer;
comment on column public.task_templates.edited_by is
  'Who last changed the task in the studio; null while it is exactly as imported. An edited automatic draft is published only after it is submitted.';
comment on column public.task_templates.held_version is
  'Version taken off the shelf because almost no student solved it (ADR-0022). Cleared on publishing.';

alter table public.topic_contents drop constraint topic_contents_checked_method_check;
alter table public.topic_contents add constraint topic_contents_checked_method_check
  check (checked_method in ('manual', 'bundle', 'auto'));

-- ---------------------------------------------------------------------------------------------
-- Guards: an unread automatic draft is published only by the functions below
-- ---------------------------------------------------------------------------------------------
create function private.autopublishing()
returns boolean language sql stable set search_path = ''
as $$ select coalesce(current_setting('knj.autopublish', true), '') = 'on' $$;
revoke all on function private.autopublishing() from public;
grant execute on function private.autopublishing() to authenticated, service_role;

create or replace function private.topic_publish_origin_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not private.autopublishing() and exists (
       select 1 from public.topic_drafts d
        where d.topic_id = new.topic_id and d.locale = new.locale and d.content_origin = 'ai_draft') then
    raise exception 'an automatically prepared draft must be checked before publishing' using errcode = 'check_violation';
  end if;
  return new;
end $$;

/** A published automatic draft that changes is off the shelf until the new version is checked. */
create or replace function private.template_publish_origin_guard()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.status = 'published' and new.content_origin = 'ai_draft' and not private.autopublishing() then
    if tg_op = 'UPDATE' and old.status = 'published' then
      if new.version <> old.version then new.status := 'draft'; end if;
      return new;
    end if;
    raise exception 'an automatically prepared template must be checked before publishing' using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- Fires after task_templates_bump (alphabetical order), so the version is already the new one.
create function private.template_edited()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.version <> old.version and auth.uid() is not null then new.edited_by := auth.uid(); end if;
  if new.status = 'published' then new.held_version := null; end if;
  return new;
end $$;
create trigger task_templates_edited before update on public.task_templates
  for each row execute function private.template_edited();

/** Same as in ADR-0018, plus texts published by the automatic check alone. */
create or replace function private.topic_contents_review()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  r public.content_reviews;
begin
  r := private.latest_review('topic', new.topic_id, new.locale,
         private.topic_text_hash(new.title, new.summary, new.objectives, new.theory, new.mistakes));
  if r.id is not null and not r.passed then
    raise exception 'the teacher review found problems in this text' using errcode = 'check_violation';
  end if;
  new.checked_at := case when r.passed then r.created_at when private.autopublishing() then now() end;
  new.checked_method := case when r.passed then r.method when private.autopublishing() then 'auto' end;
  new.source := (select d.source from public.topic_drafts d
                  where d.topic_id = new.topic_id and d.locale = new.locale);
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------
-- What may be published without a person
-- ---------------------------------------------------------------------------------------------
/** A submitted text, or an automatic draft nobody has touched. Never a machine translation. */
create function private.topic_autopublishable(d public.topic_drafts)
returns boolean language sql stable security definer set search_path = ''
as $$
  select btrim(d.theory) <> '' and not d.is_machine_translation
     and (d.status = 'in_review'
          or (d.status = 'draft' and d.content_origin = 'ai_draft'
              and d.updated_by is null and d.reviewed_by is null))
     and coalesce((private.latest_review('topic', d.topic_id, d.locale,
           private.topic_text_hash(d.title, d.summary, d.objectives, d.theory, d.mistakes))).passed, true)
$$;
revoke all on function private.topic_autopublishable(public.topic_drafts) from public;

create function private.template_autopublishable(t public.task_templates)
returns boolean language sql stable security definer set search_path = ''
as $$
  select t.status <> 'published'
     and t.held_version is distinct from t.version
     and exists (select 1 from public.task_template_texts x where x.template_id = t.id and x.locale = 'ru')
     and case
           -- Off the shelf after a student's report: only a correction from the bank returns it.
           when t.suspended_report_id is not null then
             t.content_origin = 'ai_draft' and t.edited_by is null
             and t.version > coalesce((select r.suspended_version from public.content_reports r
                                        where r.id = t.suspended_report_id), t.version)
           when t.status = 'in_review' then true
           else t.content_origin = 'ai_draft' and t.edited_by is null and t.reviewed_by is null
         end
     and coalesce((private.latest_review('template', t.id, 'ru', t.version::text)).passed, true)
$$;
revoke all on function private.template_autopublishable(public.task_templates) from public;

/** Topics to check now: something waits for publishing or changed, or the rules are newer. */
create function public.autopublish_queue(p_rules integer, p_limit integer default 1000)
returns table (topic_id uuid)
language sql stable security definer set search_path = ''
as $$
  select tp.id
    from public.topics tp
    left join public.topic_drafts d on d.topic_id = tp.id and d.locale = 'ru'
    left join lateral (
      select a.* from public.content_autochecks a
       where a.topic_id = tp.id and a.locale = 'ru' and a.auto_run
       order by a.created_at desc limit 1
    ) last on true
   where (
           -- something to publish…
           private.topic_autopublishable(d)
           or (exists (select 1 from public.topic_contents c where c.topic_id = tp.id and c.locale = 'ru')
               and exists (select 1 from public.task_templates t
                            where t.topic_id = tp.id
                              and (private.template_autopublishable(t)
                                   -- …or something published by the machine to check again
                                   or (t.status = 'published' and t.content_origin = 'ai_draft'))))
         )
     and (
           last.id is null
           or last.rules < p_rules
           or last.topic_version is distinct from private.current_topic_hash(tp.id, 'ru')
           or last.template_versions is distinct from private.topic_template_versions(tp.id)
           -- passed the last check but became publishable only after it (e.g. was submitted)
           or (private.topic_autopublishable(d) and not last.text_held)
           or (exists (select 1 from public.topic_contents c where c.topic_id = tp.id and c.locale = 'ru')
               and exists (select 1 from public.task_templates t
                            where t.topic_id = tp.id and not (t.id = any (last.held))
                              and private.template_autopublishable(t)))
         )
   order by last.created_at nulls first, tp.created_at, tp.id
   limit p_limit
$$;
revoke all on function public.autopublish_queue(integer, integer) from public, anon, authenticated;
grant execute on function public.autopublish_queue(integer, integer) to service_role;

/**
 * Records an automatic check and publishes what it passed. p_held: templates with any flag;
 * p_text_ok: no flags on the topic text. Refused when the material changed during the check.
 */
create function public.autopublish_topic(
  p_topic uuid,
  p_topic_version text,
  p_template_versions jsonb,
  p_flags jsonb,
  p_held uuid[],
  p_text_ok boolean,
  p_runs integer,
  p_rules integer
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  d public.topic_drafts;
  v_check uuid;
  v_version integer;
  v_text boolean := false;
  v_published integer := 0;
  v_pulled integer := 0;
begin
  -- Locks first, so that nothing changes between the comparison and the publishing.
  perform 1 from public.topics where id = p_topic for update;
  if not found then
    raise exception 'topic not found' using errcode = 'no_data_found';
  end if;
  select * into d from public.topic_drafts where topic_id = p_topic and locale = 'ru' for update;
  perform 1 from public.task_templates where topic_id = p_topic order by id for update;
  if p_topic_version is distinct from private.current_topic_hash(p_topic, 'ru')
     or p_template_versions is distinct from private.topic_template_versions(p_topic) then
    raise exception 'the material changed during the automatic check' using errcode = 'serialization_failure';
  end if;

  perform set_config('knj.autopublish', 'on', true);

  if p_text_ok and private.topic_autopublishable(d) then
    insert into public.topic_contents as c
      (topic_id, locale, title, summary, objectives, theory, mistakes, version, published_at, published_by)
    values (p_topic, 'ru', d.title, d.summary, d.objectives, d.theory, d.mistakes, 1, now(), null)
    on conflict (topic_id, locale) do update
      set title = excluded.title, summary = excluded.summary, objectives = excluded.objectives,
          theory = excluded.theory, mistakes = excluded.mistakes, version = c.version + 1,
          published_at = now(), published_by = null
    returning version into v_version;
    update public.topic_drafts set status = 'approved', review_note = null
     where topic_id = p_topic and locale = 'ru';
    v_text := true;
  end if;

  if exists (select 1 from public.topic_contents where topic_id = p_topic and locale = 'ru') then
    update public.task_templates t set status = 'published', published_at = now()
     where t.topic_id = p_topic and not (t.id = any (p_held)) and private.template_autopublishable(t);
    get diagnostics v_published = row_count;
  end if;
  -- Newer rules can find a defect in a task the machine published earlier. A task a person has
  -- answered for is only flagged.
  update public.task_templates t set status = 'draft'
   where t.topic_id = p_topic and t.id = any (p_held) and t.status = 'published'
     and t.content_origin = 'ai_draft' and t.reviewed_by is null;
  get diagnostics v_pulled = row_count;

  perform set_config('knj.autopublish', 'off', true);

  insert into public.content_autochecks
    (topic_id, locale, topic_version, template_versions, flags, errors, warnings, runs,
     auto_run, rules, held, text_held)
  select p_topic, 'ru', p_topic_version, p_template_versions, p_flags,
         count(*) filter (where f ->> 'level' = 'error'),
         count(*) filter (where f ->> 'level' is distinct from 'error'),
         p_runs, true, p_rules, p_held, not p_text_ok
    from jsonb_array_elements(p_flags) f
  returning id into v_check;

  if v_text or v_published > 0 or v_pulled > 0 then
    perform public.write_audit(null, 'topic.autopublished', 'topic', p_topic::text,
      jsonb_build_object('autocheck', v_check, 'text_version', v_version, 'tasks', v_published,
        'held', cardinality(p_held), 'withdrawn', v_pulled));
  end if;
  return jsonb_build_object('text', v_text, 'tasks', v_published,
    'held', cardinality(p_held), 'withdrawn', v_pulled);
end $$;
revoke all on function public.autopublish_topic(uuid, text, jsonb, jsonb, uuid[], boolean, integer, integer) from public, anon, authenticated;
grant execute on function public.autopublish_topic(uuid, text, jsonb, jsonb, uuid[], boolean, integer, integer) to service_role;
grant execute on function public.topic_autocheck_state(uuid, public.app_locale) to service_role;
grant execute on function private.topic_template_versions(uuid) to service_role;
grant execute on function private.current_topic_hash(uuid, public.app_locale) to service_role;

-- ---------------------------------------------------------------------------------------------
-- A task almost nobody solves
-- ---------------------------------------------------------------------------------------------
/**
 * Takes off the shelf automatic drafts whose current version at least p_students students have
 * answered since publishing, with at most p_share of them right the first time. Waits for a
 * person or for a correction from the bank.
 */
create function public.hold_low_success_templates(p_students integer default 10, p_share numeric default 0.1)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    with firsts as (
      select distinct on (i.template_id, i.student_id) i.template_id, a.status
        from public.task_instances i
        join public.attempt_answers a on a.instance_id = i.id
        join public.task_templates t on t.id = i.template_id
       where t.status = 'published' and t.content_origin = 'ai_draft' and t.reviewed_by is null
         and i.template_version = t.version and i.created_at >= t.published_at
       order by i.template_id, i.student_id, a.created_at
    )
    select template_id, count(*) as students, count(*) filter (where status = 'correct') as solved
      from firsts group by template_id
    having count(*) >= p_students and count(*) filter (where status = 'correct') <= p_share * count(*)
  loop
    update public.task_templates set status = 'draft', held_version = version where id = r.template_id;
    perform public.write_audit(null, 'template.held_low_success', 'task_template', r.template_id::text,
      jsonb_build_object('students', r.students, 'solved', r.solved));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.hold_low_success_templates(integer, numeric) from public, anon, authenticated;
grant execute on function public.hold_low_success_templates(integer, numeric) to service_role;

-- ---------------------------------------------------------------------------------------------
-- Rejecting a report: the reviewer vouches for the task, so an automatic draft may return
-- ---------------------------------------------------------------------------------------------
create or replace function public.reject_content_report(p_report uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  r public.content_reports;
  v_restored boolean := false;
begin
  if not private.reviewer_aal2() then
    raise exception 'reviewer with a second factor required' using errcode = 'insufficient_privilege';
  end if;
  update public.content_reports
     set status = 'rejected', resolved_by = auth.uid(), resolved_at = now()
   where id = p_report and status = 'open'
  returning * into r;
  if r.id is null then
    raise exception 'report is not open' using errcode = 'no_data_found';
  end if;
  if exists (select 1 from public.task_templates t
              where t.id = r.template_id and t.suspended_report_id = r.id
                and t.status = 'in_review' and t.version = r.suspended_version) then
    perform set_config('knj.autopublish', 'on', true);
    perform public.set_task_template_status(r.template_id, 'published');
    perform set_config('knj.autopublish', 'off', true);
    v_restored := true;
  end if;
  perform public.write_audit(auth.uid(), 'report.rejected', 'content_report', p_report::text,
    jsonb_build_object('template', r.template_id, 'restored', v_restored));
  return v_restored;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Studio: what the machine published and what it held back
-- ---------------------------------------------------------------------------------------------
/** One row per topic; staff only (others get no rows). */
create function public.autopublish_overview()
returns table (
  topic_id uuid, checked_at timestamptz, text_held boolean, tasks integer, tasks_published integer,
  tasks_held integer, tasks_reported integer, tasks_low_success integer
)
language sql stable security definer set search_path = ''
as $$
  select tp.id, last.created_at, coalesce(last.text_held, false),
         count(t.id)::integer,
         count(t.id) filter (where t.status = 'published')::integer,
         count(t.id) filter (where t.status <> 'published' and t.id = any (last.held))::integer,
         count(t.id) filter (where t.status <> 'published' and t.suspended_report_id is not null)::integer,
         count(t.id) filter (where t.status <> 'published' and t.held_version = t.version)::integer
    from public.topics tp
    left join public.task_templates t on t.topic_id = tp.id
    left join lateral (
      select a.created_at, a.text_held, a.held from public.content_autochecks a
       where a.topic_id = tp.id and a.locale = 'ru' and a.auto_run
       order by a.created_at desc limit 1
    ) last on true
   where private.is_staff()
   group by tp.id, last.created_at, last.text_held
$$;
revoke all on function public.autopublish_overview() from public, anon;
grant execute on function public.autopublish_overview() to authenticated;
