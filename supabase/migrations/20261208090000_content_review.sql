-- Content pipeline «Программа → Материал → Проверка → Публикация» (ADR-0016).
--
-- 1. Source: every topic text and task template can name where the material comes from
--    (author, textbook, own material). Shown to students next to the published topic.
-- 2. Expert review: a teacher (role reviewer) checks a material against three criteria:
--    correctness, difficulty, pedagogical value. Each review is stored in content_reviews for
--    the exact version of the text that was checked. A review with an unmet criterion needs a note,
--    sends a topic in review back to the author and blocks publishing that version.
-- 3. Published topic texts carry the source and the date of the passing review of that very text.
--
-- review_content() replaces mark_content_reviewed(): confirming an automatic draft now means
-- recording the three criteria, not a single button.

-- ---------------------------------------------------------------------------------------------
-- Source
-- ---------------------------------------------------------------------------------------------
alter table public.topic_drafts add column source text check (char_length(source) <= 300);
alter table public.topic_contents add column source text check (char_length(source) <= 300);
alter table public.task_templates add column source text check (char_length(source) <= 300);
alter table public.topic_contents add column checked_at timestamptz;
-- Authors edit the source in the studio (the other columns keep their column-level grants).
grant update (source) on public.topic_drafts to authenticated;
grant update (source) on public.task_templates to authenticated;
comment on column public.topic_contents.checked_at is
  'When a teacher passed this exact text (content_reviews). Null: not checked. Set on publish.';

-- ---------------------------------------------------------------------------------------------
-- Versions a review applies to
-- ---------------------------------------------------------------------------------------------
create function private.topic_text_hash(
  p_title text, p_summary text, p_objectives text[], p_theory text, p_mistakes text[]
)
returns text language sql immutable set search_path = ''
as $$ select md5(jsonb_build_array(p_title, p_summary, p_objectives, p_theory, p_mistakes)::text) $$;

create function private.lab_text_hash(t public.lab_translations)
returns text language sql immutable set search_path = ''
as $$ select md5((to_jsonb(t) - array['content_origin', 'translation_status'])::text) $$;

-- ---------------------------------------------------------------------------------------------
-- Reviews
-- ---------------------------------------------------------------------------------------------
create table public.content_reviews (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('topic', 'template', 'lab')),
  target_id uuid not null,
  locale public.app_locale not null default 'ru',
  -- topic and lab: hash of the checked text; template: its version number
  target_version text not null,
  correctness_ok boolean not null,
  difficulty_ok boolean not null,
  pedagogy_ok boolean not null,
  passed boolean generated always as (correctness_ok and difficulty_ok and pedagogy_ok) stored,
  note text check (char_length(note) <= 2000),
  reviewer_id uuid references public.profiles (id) on delete set null,
  -- clock time, not transaction time: several reviews in one transaction keep their order
  created_at timestamptz not null default clock_timestamp(),
  check ((correctness_ok and difficulty_ok and pedagogy_ok) or char_length(btrim(coalesce(note, ''))) > 0)
);
create index content_reviews_target on public.content_reviews (kind, target_id, locale, created_at desc);
comment on table public.content_reviews is 'Teacher reviews (3 criteria). Written only by review_content().';

alter table public.content_reviews enable row level security;
create policy content_reviews_staff_read on public.content_reviews
  for select to authenticated using (private.is_staff());
grant select on public.content_reviews to authenticated;

/** The latest review of this exact version, if any. */
create function private.latest_review(p_kind text, p_id uuid, p_locale public.app_locale, p_version text)
returns public.content_reviews language sql stable security definer set search_path = ''
as $$
  select * from public.content_reviews
   where kind = p_kind and target_id = p_id and locale = p_locale and target_version = p_version
   order by created_at desc, id desc
   limit 1
$$;
revoke all on function private.latest_review(text, uuid, public.app_locale, text) from public;

/** Teacher records the check of one material. Reviewer + second factor; audited. */
create function public.review_content(
  p_kind text,
  p_id uuid,
  p_locale public.app_locale,
  p_correct boolean,
  p_difficulty boolean,
  p_pedagogy boolean,
  p_note text default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 2000), '');
  v_passed boolean := coalesce(p_correct and p_difficulty and p_pedagogy, false);
  v_version text;
  v_id uuid;
begin
  if not private.reviewer_aal2() then
    raise exception 'reviewer with a second factor required' using errcode = 'insufficient_privilege';
  end if;
  if p_correct is null or p_difficulty is null or p_pedagogy is null then
    raise exception 'every criterion must be answered' using errcode = 'invalid_parameter_value';
  end if;
  if not v_passed and v_note is null then
    raise exception 'a note is required when a criterion is not met' using errcode = 'check_violation';
  end if;

  case p_kind
    when 'topic' then
      select private.topic_text_hash(d.title, d.summary, d.objectives, d.theory, d.mistakes) into v_version
        from public.topic_drafts d where d.topic_id = p_id and d.locale = p_locale;
    when 'template' then
      select t.version::text into v_version from public.task_templates t where t.id = p_id;
    when 'lab' then
      select private.lab_text_hash(t) into v_version
        from public.lab_translations t where t.lab_id = p_id and t.locale = p_locale;
    else
      raise exception 'unknown content kind' using errcode = 'invalid_parameter_value';
  end case;
  if v_version is null then
    raise exception 'nothing to review' using errcode = 'no_data_found';
  end if;

  insert into public.content_reviews
    (kind, target_id, locale, target_version, correctness_ok, difficulty_ok, pedagogy_ok, note, reviewer_id)
  values (p_kind, p_id, p_locale, v_version, p_correct, p_difficulty, p_pedagogy, v_note, auth.uid())
  returning id into v_id;

  if v_passed then
    -- An automatically prepared text becomes publishable once a teacher has passed it.
    perform set_config('knj.mark_reviewed', 'on', true);
    case p_kind
      when 'topic' then
        update public.topic_drafts set content_origin = 'ai_reviewed'
         where topic_id = p_id and locale = p_locale and content_origin = 'ai_draft';
      when 'lab' then
        update public.lab_translations set content_origin = 'ai_reviewed'
         where lab_id = p_id and locale = p_locale and content_origin = 'ai_draft';
      else
        update public.task_templates set content_origin = 'ai_reviewed'
         where id = p_id and content_origin = 'ai_draft';
    end case;
    perform set_config('knj.mark_reviewed', 'off', true);
  elsif p_kind = 'topic' then
    -- Problems found: a topic in review goes back to the author with the note.
    update public.topic_drafts
       set status = 'draft', review_note = v_note, submitted_at = null,
           reviewed_by = auth.uid(), reviewed_at = now()
     where topic_id = p_id and locale = p_locale and status = 'in_review';
  elsif p_kind = 'template' then
    update public.task_templates set status = 'draft', reviewed_by = auth.uid()
     where id = p_id and status = 'in_review';
  end if;

  perform public.write_audit(auth.uid(), 'content.reviewed', p_kind, p_id::text,
    jsonb_build_object('locale', p_locale, 'version', v_version, 'passed', v_passed,
      'correctness', p_correct, 'difficulty', p_difficulty, 'pedagogy', p_pedagogy));
  return v_id;
end $$;
revoke all on function public.review_content(text, uuid, public.app_locale, boolean, boolean, boolean, text) from public, anon;
grant execute on function public.review_content(text, uuid, public.app_locale, boolean, boolean, boolean, text) to authenticated;

drop function public.mark_content_reviewed(text, uuid, public.app_locale);

-- ---------------------------------------------------------------------------------------------
-- Publishing: a version whose latest review found problems is refused
-- ---------------------------------------------------------------------------------------------
/** Topic texts are copied by publish_topic(): refuse a failed text, carry the source and check date. */
create function private.topic_contents_review()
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
  new.source := (select d.source from public.topic_drafts d
                  where d.topic_id = new.topic_id and d.locale = new.locale);
  return new;
end $$;
create trigger topic_contents_review before insert or update on public.topic_contents
  for each row execute function private.topic_contents_review();

create function private.template_publish_review_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  r public.content_reviews;
begin
  if new.status = 'published' and old.status is distinct from 'published' then
    r := private.latest_review('template', new.id, 'ru', new.version::text);
    if r.id is not null and not r.passed then
      raise exception 'the teacher review found problems in this template' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger task_templates_publish_review before update on public.task_templates
  for each row execute function private.template_publish_review_guard();

-- ---------------------------------------------------------------------------------------------
-- Studio: the latest review of a material and whether it applies to the current text
-- ---------------------------------------------------------------------------------------------
grant execute on function private.topic_text_hash(text, text, text[], text, text[]) to authenticated;
grant execute on function private.lab_text_hash(public.lab_translations) to authenticated;

/** Security invoker: content_reviews RLS keeps it to staff; others get no row. */
create function public.content_review_status(p_kind text, p_id uuid, p_locale public.app_locale default 'ru')
returns table (
  passed boolean, correctness_ok boolean, difficulty_ok boolean, pedagogy_ok boolean,
  note text, created_at timestamptz, is_current boolean
)
language sql stable set search_path = ''
as $$
  select r.passed, r.correctness_ok, r.difficulty_ok, r.pedagogy_ok, r.note, r.created_at,
         r.target_version is not distinct from case p_kind
           when 'topic' then (select private.topic_text_hash(d.title, d.summary, d.objectives, d.theory, d.mistakes)
                                from public.topic_drafts d where d.topic_id = p_id and d.locale = p_locale)
           when 'template' then (select t.version::text from public.task_templates t where t.id = p_id)
           when 'lab' then (select private.lab_text_hash(t) from public.lab_translations t
                             where t.lab_id = p_id and t.locale = p_locale)
         end
    from public.content_reviews r
   where r.kind = p_kind and r.target_id = p_id and r.locale = p_locale
   order by r.created_at desc, r.id desc
   limit 1
$$;
revoke all on function public.content_review_status(text, uuid, public.app_locale) from public, anon;
grant execute on function public.content_review_status(text, uuid, public.app_locale) to authenticated;
