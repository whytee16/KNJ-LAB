-- Ф-17 «Математический маятник» (ADR-0017): a kit lab next to the older math-pendulum model.
-- Free demo like the other pilot labs; the methodologist can change the flag.
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('pendulum', 'physics', 'physics', 9, '{}', true, 8);
