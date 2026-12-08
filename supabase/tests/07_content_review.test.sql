-- Expert review (ADR-0016): three criteria per exact version, source and check date on publish.
begin;
select plan(28);

create function pg_temp.new_user(p_id uuid, p_email text, p_role public.app_role) returns void
language plpgsql as $$
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '',
          '{"provider":"email"}', '{}', now(), now());
  if p_role <> 'parent' then update public.profiles set role = p_role where id = p_id; end if;
end $$;
create function pg_temp.as_user(p_id uuid, p_aal text default 'aal2') returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated', 'aal', p_aal)::text, true)
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('role', 'anon', true), set_config('request.jwt.claims', '{"role":"anon"}', true)
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true)
$$;

select pg_temp.new_user('e7000000-0000-0000-0000-000000000005', 'm7@example.test', 'content_manager');
select pg_temp.new_user('e7000000-0000-0000-0000-000000000006', 'r7@example.test', 'reviewer');

insert into public.topics (id, slug, subject_code) values ('f7000000-0000-0000-0000-000000000001', 'review-topic', 'physics');
insert into public.topic_drafts (topic_id, locale, title, theory, source, status, submitted_at)
  values ('f7000000-0000-0000-0000-000000000001', 'ru', 'Давление', 'Теория', null, 'in_review', now());
insert into public.task_templates (id, topic_id, type, difficulty, spec, status)
  values ('f7100000-0000-0000-0000-000000000001', 'f7000000-0000-0000-0000-000000000001', 'number', 'easy',
          '{"type":"number","answer":"1"}', 'in_review');
insert into public.task_template_texts (template_id, locale, texts) values ('f7100000-0000-0000-0000-000000000001', 'ru', '{"statement":"?"}');

-- Authors state the source in the studio
select pg_temp.as_user('e7000000-0000-0000-0000-000000000005');
select lives_ok($$ update public.topic_drafts set source = 'Автор: методист KNJ LAB' where topic_id = 'f7000000-0000-0000-0000-000000000001' $$,
  'a content manager sets the source of a topic draft');
select lives_ok($$ update public.task_templates set source = 'Собственный материал KNJ LAB' where id = 'f7100000-0000-0000-0000-000000000001' $$,
  'a content manager sets the source of a template');

-- Who may review
select throws_ok($$ select public.review_content('topic', 'f7000000-0000-0000-0000-000000000001', 'ru', true, true, true) $$,
  '42501', null, 'a content manager cannot record a review');
select throws_ok($$ insert into public.content_reviews (kind, target_id, target_version, correctness_ok, difficulty_ok, pedagogy_ok)
                    values ('topic', 'f7000000-0000-0000-0000-000000000001', 'x', true, true, true) $$,
  '42501', null, 'reviews cannot be written directly');
select pg_temp.as_user('e7000000-0000-0000-0000-000000000006', 'aal1');
select throws_ok($$ select public.review_content('topic', 'f7000000-0000-0000-0000-000000000001', 'ru', true, true, true) $$,
  '42501', null, 'reviewing needs a second factor');

-- A failed criterion needs a note and sends the material back
select pg_temp.as_user('e7000000-0000-0000-0000-000000000006');
select throws_ok($$ select public.review_content('topic', 'f7000000-0000-0000-0000-000000000001', 'ru', true, false, true) $$,
  '23514', 'a note is required when a criterion is not met', 'an unmet criterion needs a note');
select throws_ok($$ select public.review_content('topic', 'f7000000-0000-0000-0000-000000000001', 'ru', true, null, true) $$,
  '22023', null, 'every criterion must be answered');
select lives_ok($$ select public.review_content('topic', 'f7000000-0000-0000-0000-000000000001', 'ru', true, false, true, 'Слишком сложно для 7 класса') $$,
  'teacher records problems with a note');
select is((select status::text from public.topic_drafts where topic_id = 'f7000000-0000-0000-0000-000000000001'), 'draft',
  'the topic goes back to the author');
select is((select review_note from public.topic_drafts where topic_id = 'f7000000-0000-0000-0000-000000000001'), 'Слишком сложно для 7 класса',
  'the author sees the note');
select lives_ok($$ select public.review_content('template', 'f7100000-0000-0000-0000-000000000001', 'ru', false, true, true, 'Неверный ответ') $$,
  'teacher records problems in a template');
select is((select status::text from public.task_templates where id = 'f7100000-0000-0000-0000-000000000001'), 'draft',
  'the template goes back to draft');
select throws_ok($$ select public.set_task_template_status('f7100000-0000-0000-0000-000000000001', 'published') $$,
  '23514', 'the teacher review found problems in this template', 'a failed template version cannot be published');

-- Fixing the material makes a new version; the old failed review no longer applies
select pg_temp.as_user('e7000000-0000-0000-0000-000000000005');
update public.task_template_texts set texts = '{"statement":"Исправлено"}' where template_id = 'f7100000-0000-0000-0000-000000000001';
update public.topic_drafts set theory = 'Теория, упрощённая' where topic_id = 'f7000000-0000-0000-0000-000000000001';
select public.submit_topic_draft('f7000000-0000-0000-0000-000000000001', 'ru');
select pg_temp.as_user('e7000000-0000-0000-0000-000000000006');
select lives_ok($$ select public.set_task_template_status('f7100000-0000-0000-0000-000000000001', 'published') $$,
  'a changed template is no longer blocked by the old review');

-- Publishing an unchecked text: allowed, but not marked as checked
select lives_ok($$ select public.publish_topic('f7000000-0000-0000-0000-000000000001', 'ru') $$, 'an unchecked text can be published');
select is((select checked_at from public.topic_contents where topic_id = 'f7000000-0000-0000-0000-000000000001'), null,
  'an unchecked text has no check date');
select is((select source from public.topic_contents where topic_id = 'f7000000-0000-0000-0000-000000000001'), 'Автор: методист KNJ LAB',
  'the source is copied on publish');

-- A passing review of the exact text: the published version carries the check date
select pg_temp.as_user('e7000000-0000-0000-0000-000000000005');
update public.topic_drafts set theory = 'Теория, финальная' where topic_id = 'f7000000-0000-0000-0000-000000000001';
select public.submit_topic_draft('f7000000-0000-0000-0000-000000000001', 'ru');
select pg_temp.as_user('e7000000-0000-0000-0000-000000000006');
select lives_ok($$ select public.review_content('topic', 'f7000000-0000-0000-0000-000000000001', 'ru', true, true, true) $$,
  'teacher passes the topic');
select lives_ok($$ select public.publish_topic('f7000000-0000-0000-0000-000000000001', 'ru') $$, 'the checked text is published');
select isnt((select checked_at from public.topic_contents where topic_id = 'f7000000-0000-0000-0000-000000000001'), null,
  'the published text carries the check date');

-- A later failed review of the same text blocks publishing it again
select pg_temp.as_user('e7000000-0000-0000-0000-000000000005');
update public.topic_drafts set theory = 'Временно' where topic_id = 'f7000000-0000-0000-0000-000000000001';
update public.topic_drafts set theory = 'Теория, финальная' where topic_id = 'f7000000-0000-0000-0000-000000000001';
select public.submit_topic_draft('f7000000-0000-0000-0000-000000000001', 'ru');
select pg_temp.as_user('e7000000-0000-0000-0000-000000000006');
select public.review_content('topic', 'f7000000-0000-0000-0000-000000000001', 'ru', false, true, true, 'Ошибка в формуле');
select pg_temp.as_user('e7000000-0000-0000-0000-000000000005');
select public.submit_topic_draft('f7000000-0000-0000-0000-000000000001', 'ru');
select pg_temp.as_user('e7000000-0000-0000-0000-000000000006');
select throws_ok($$ select public.publish_topic('f7000000-0000-0000-0000-000000000001', 'ru') $$,
  '23514', 'the teacher review found problems in this text', 'a text whose latest review failed cannot be published');

-- Studio status: the latest review, and whether it applies to the current text
select is((select passed from public.content_review_status('topic', 'f7000000-0000-0000-0000-000000000001', 'ru')), false,
  'the studio sees the latest (failed) review');
select is((select is_current from public.content_review_status('topic', 'f7000000-0000-0000-0000-000000000001', 'ru')), true,
  'it applies to the current text');
select pg_temp.as_user('e7000000-0000-0000-0000-000000000005');
update public.topic_drafts set theory = 'Исправленная теория' where topic_id = 'f7000000-0000-0000-0000-000000000001';
select is((select is_current from public.content_review_status('topic', 'f7000000-0000-0000-0000-000000000001', 'ru')), false,
  'after an edit the old review no longer applies');

-- Visibility: staff read reviews; others do not
select is((select count(*)::int from public.content_reviews where target_id = 'f7000000-0000-0000-0000-000000000001'), 3,
  'staff see the review history');
select pg_temp.as_anon();
select is((select count(*)::int from public.content_reviews), 0, 'visitors do not see reviews');
select is((select source from public.topic_contents where topic_id = 'f7000000-0000-0000-0000-000000000001'), 'Автор: методист KNJ LAB',
  'visitors see the source of a published topic');

select pg_temp.reset();
select is((select count(*)::int from public.audit_logs where action = 'content.reviewed'
            and entity_id in ('f7000000-0000-0000-0000-000000000001', 'f7100000-0000-0000-0000-000000000001')), 4,
  'each review is audited');

select * from finish();
rollback;
