-- Ф-15 «Закон Архимеда и плавание тел» (ADR-0017): a kit lab with its own model (hydrostatics is
-- not in the mechanics solvers). Free demo like the other kit labs; the methodologist can change
-- the flag.
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('archimedes', 'physics', 'physics', 7, '{}', true, 24);
