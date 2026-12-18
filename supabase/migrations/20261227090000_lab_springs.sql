-- Ф-09 «Пружины и закон Гука» (ADR-0017): a kit lab with its own model (elasticity is not in the
-- mechanics solvers). Free demo like the other kit labs; the methodologist can change the flag.
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('springs', 'physics', 'physics', 7, '{}', true, 20);
