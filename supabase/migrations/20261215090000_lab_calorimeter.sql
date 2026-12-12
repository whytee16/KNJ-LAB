-- Ф-23 «Калориметр» (ADR-0017): heat balance with melting, freezing and condensation.
-- Free demo like the other pilot labs; the methodologist can change the flag.
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('calorimeter', 'physics', 'physics', 8, '{}', true, 9);
