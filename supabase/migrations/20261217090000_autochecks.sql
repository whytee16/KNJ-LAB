-- Automatic checks and one-button topic approval; a student's error report takes a task off
-- the shelf (ADR-0018).
--
-- 1. content_autochecks: the result of the automatic checks of a topic (packages/task-engine,
--    autocheck.ts) for the exact versions of the topic text and of every template it checked.
-- 2. approve_topic_bundle(): the methodist approves the whole topic with one button after the
--    automatic check, reading only the flagged items. Refused if the check found errors or the
--    material changed after it. Records a passing review (method 'bundle') for the topic text and
--    every template; automatic drafts become publishable.
-- 3. A report on a published template returns it to review: it is no longer issued to students.
--    Rejecting the report puts an unchanged template back.

-- ---------------------------------------------------------------------------------------------
-- Automatic check results
-- ---------------------------------------------------------------------------------------------
create table public.content_autochecks (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics (id) on delete cascade,
  locale public.app_locale not null default 'ru',
  -- hash of the topic text that was checked (private.topic_text_hash); null: no text yet
  topic_version text,
  -- {template id: version} of every template of the topic at the time of the check
  template_versions jsonb not null check (jsonb_typeof(template_versions) = 'object'),
  flags jsonb not null check (jsonb_typeof(flags) = 'array' and pg_column_size(flags) <= 262144),
  errors integer not null check (errors >= 0),
  warnings integer not null check (warnings >= 0),
  runs integer not null check (runs between 1 and 10000),
  ran_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index content_autochecks_topic on public.content_autochecks (topic_id, locale, created_at desc);
comment on table public.content_autochecks is
  'Automatic checks of a topic and its templates (ADR-0018). Written only by record_topic_autocheck().';

alter table public.content_autochecks enable row level security;
create policy content_autochecks_staff_read on public.content_autochecks
  for select to authenticated using (private.is_staff());
grant select on public.content_autochecks to authenticated;

-- Security invoker: the studio reads them through RLS (staff see drafts); the definer functions
-- below call them as owner.
/** Current {template id: version} of a topic. */
create function private.topic_template_versions(p_topic uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select coalesce(jsonb_object_agg(t.id::text, t.version), '{}'::jsonb)
    from public.task_templates t where t.topic_id = p_topic
$$;
revoke all on function private.topic_template_versions(uuid) from public;
grant execute on function private.topic_template_versions(uuid) to authenticated;

/** Current hash of a topic text, or null when there is no text in this language. */
create function private.current_topic_hash(p_topic uuid, p_locale public.app_locale)
returns text language sql stable set search_path = ''
as $$
  select private.topic_text_hash(d.title, d.summary, d.objectives, d.theory, d.mistakes)
    from public.topic_drafts d where d.topic_id = p_topic and d.locale = p_locale
$$;
revoke all on function private.current_topic_hash(uuid, public.app_locale) from public;
grant execute on function private.current_topic_hash(uuid, public.app_locale) to authenticated;

/** What the studio checks: the current text hash and template versions (security invoker). */
create function public.topic_autocheck_state(p_topic uuid, p_locale public.app_locale default 'ru')
returns table (topic_version text, template_versions jsonb)
language sql stable set search_path = ''
as $$ select private.current_topic_hash(p_topic, p_locale), private.topic_template_versions(p_topic) $$;
revoke all on function public.topic_autocheck_state(uuid, public.app_locale) from public, anon;
grant execute on function public.topic_autocheck_state(uuid, public.app_locale) to authenticated;

/**
 * Stores the result of the automatic checks the studio ran. Staff with a second factor; the
 * versions must be the current ones, so a result for a text that has since changed is refused.
 */
create function public.record_topic_autocheck(
  p_topic uuid,
  p_locale public.app_locale,
  p_topic_version text,
  p_template_versions jsonb,
  p_flags jsonb,
  p_runs integer
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_errors integer;
  v_warnings integer;
begin
  if not private.staff_aal2() then
    raise exception 'staff with a second factor required' using errcode = 'insufficient_privilege';
  end if;
  if p_topic_version is distinct from private.current_topic_hash(p_topic, p_locale)
     or p_template_versions is distinct from private.topic_template_versions(p_topic) then
    raise exception 'the material changed during the automatic check' using errcode = 'serialization_failure';
  end if;
  if jsonb_typeof(p_flags) <> 'array' then
    raise exception 'flags must be an array' using errcode = 'invalid_parameter_value';
  end if;
  select count(*) filter (where f ->> 'level' = 'error'),
         count(*) filter (where f ->> 'level' is distinct from 'error')
    into v_errors, v_warnings
    from jsonb_array_elements(p_flags) f;

  insert into public.content_autochecks
    (topic_id, locale, topic_version, template_versions, flags, errors, warnings, runs, ran_by)
  values (p_topic, p_locale, p_topic_version, p_template_versions, p_flags, v_errors, v_warnings, p_runs, auth.uid())
  returning id into v_id;

  perform public.write_audit(auth.uid(), 'content.autochecked', 'topic', p_topic::text,
    jsonb_build_object('locale', p_locale, 'errors', v_errors, 'warnings', v_warnings, 'autocheck', v_id));
  return v_id;
end $$;
revoke all on function public.record_topic_autocheck(uuid, public.app_locale, text, jsonb, jsonb, integer) from public, anon;
grant execute on function public.record_topic_autocheck(uuid, public.app_locale, text, jsonb, jsonb, integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Reviews know how they were made
-- ---------------------------------------------------------------------------------------------
alter table public.content_reviews
  add column method text not null default 'manual' check (method in ('manual', 'bundle')),
  add column autocheck_id uuid references public.content_autochecks (id) on delete set null;
comment on column public.content_reviews.method is
  'manual: three criteria by hand (ADR-0016); bundle: whole topic approved after the automatic check (ADR-0018).';

alter table public.topic_contents add column checked_method text check (checked_method in ('manual', 'bundle'));
comment on column public.topic_contents.checked_method is 'How the published text was checked; null when not checked.';

/** Same as in ADR-0016, plus how the text was checked. */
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
  new.checked_at := case when r.passed then r.created_at end;
  new.checked_method := case when r.passed then r.method end;
  new.source := (select d.source from public.topic_drafts d
                  where d.topic_id = new.topic_id and d.locale = new.locale);
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------
-- One-button approval of a topic
-- ---------------------------------------------------------------------------------------------
/**
 * The methodist approves the topic text and all its templates after an automatic check without
 * errors, having read the flagged items. Reviewer + second factor; audited. Returns how many
 * materials were approved.
 */
create function public.approve_topic_bundle(
  p_topic uuid,
  p_locale public.app_locale,
  p_autocheck uuid,
  p_flags_read boolean default false
)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  a public.content_autochecks;
  v_count integer := 0;
  t record;
begin
  if not private.reviewer_aal2() then
    raise exception 'reviewer with a second factor required' using errcode = 'insufficient_privilege';
  end if;
  select * into a from public.content_autochecks
   where id = p_autocheck and topic_id = p_topic and locale = p_locale;
  if a.id is null then
    raise exception 'run the automatic check first' using errcode = 'no_data_found';
  end if;
  if a.errors > 0 then
    raise exception 'the automatic check found errors' using errcode = 'check_violation';
  end if;
  if a.warnings > 0 and not coalesce(p_flags_read, false) then
    raise exception 'the flagged items must be read' using errcode = 'check_violation';
  end if;
  if a.topic_version is distinct from private.current_topic_hash(p_topic, p_locale)
     or a.template_versions is distinct from private.topic_template_versions(p_topic) then
    raise exception 'the material changed after the automatic check' using errcode = 'check_violation';
  end if;
  if a.topic_version is null and a.template_versions = '{}'::jsonb then
    raise exception 'nothing to approve' using errcode = 'no_data_found';
  end if;

  if a.topic_version is not null then
    insert into public.content_reviews
      (kind, target_id, locale, target_version, correctness_ok, difficulty_ok, pedagogy_ok,
       reviewer_id, method, autocheck_id)
    values ('topic', p_topic, p_locale, a.topic_version, true, true, true, auth.uid(), 'bundle', a.id);
    v_count := v_count + 1;
  end if;
  for t in select id, version from public.task_templates where topic_id = p_topic order by created_at, id loop
    insert into public.content_reviews
      (kind, target_id, locale, target_version, correctness_ok, difficulty_ok, pedagogy_ok,
       reviewer_id, method, autocheck_id)
    values ('template', t.id, 'ru', t.version::text, true, true, true, auth.uid(), 'bundle', a.id);
    v_count := v_count + 1;
  end loop;

  perform set_config('knj.mark_reviewed', 'on', true);
  update public.topic_drafts set content_origin = 'ai_reviewed'
   where topic_id = p_topic and locale = p_locale and content_origin = 'ai_draft';
  update public.task_templates set content_origin = 'ai_reviewed'
   where topic_id = p_topic and content_origin = 'ai_draft';
  perform set_config('knj.mark_reviewed', 'off', true);

  perform public.write_audit(auth.uid(), 'content.bundle_approved', 'topic', p_topic::text,
    jsonb_build_object('locale', p_locale, 'autocheck', a.id, 'materials', v_count,
      'warnings', a.warnings));
  return v_count;
end $$;
revoke all on function public.approve_topic_bundle(uuid, public.app_locale, uuid, boolean) from public, anon;
grant execute on function public.approve_topic_bundle(uuid, public.app_locale, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- A student's report takes the task off the shelf
-- ---------------------------------------------------------------------------------------------
alter table public.task_templates
  add column suspended_report_id uuid references public.content_reports (id) on delete set null;
alter table public.content_reports add column suspended_version integer;
comment on column public.task_templates.suspended_report_id is
  'The report that returned this published template to review (ADR-0018). Cleared on publishing.';
comment on column public.content_reports.suspended_version is
  'Template version this report took off the shelf; the template returns only if unchanged.';

create function private.content_report_suspend()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_version integer;
begin
  update public.task_templates
     set status = 'in_review', suspended_report_id = new.id
   where id = new.template_id and status = 'published'
  returning version into v_version;
  if v_version is not null then
    update public.content_reports set suspended_version = v_version where id = new.id;
    perform public.write_audit(new.reporter_id, 'template.suspended', 'task_template', new.template_id::text,
      jsonb_build_object('report', new.id, 'version', v_version));
  end if;
  return null;
end $$;
create trigger content_reports_suspend after insert on public.content_reports
  for each row execute function private.content_report_suspend();

create function private.template_clear_suspension()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.status = 'published' then new.suspended_report_id := null; end if;
  return new;
end $$;
create trigger task_templates_clear_suspension before update on public.task_templates
  for each row execute function private.template_clear_suspension();

/**
 * Rejects a report; a template that this report took off the shelf and that nobody changed
 * since goes back to students. Reviewer + second factor; audited.
 */
create function public.reject_content_report(p_report uuid)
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
    perform public.set_task_template_status(r.template_id, 'published');
    v_restored := true;
  end if;
  perform public.write_audit(auth.uid(), 'report.rejected', 'content_report', p_report::text,
    jsonb_build_object('template', r.template_id, 'restored', v_restored));
  return v_restored;
end $$;
revoke all on function public.reject_content_report(uuid) from public, anon;
grant execute on function public.reject_content_report(uuid) to authenticated;
