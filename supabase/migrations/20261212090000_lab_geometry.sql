-- М-16 «Геометрический конструктор» (ADR-0017): plane and space geometry in one lab.
-- Free demo like the reference lab Ф-01; the methodologist can change the flag.
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('geometry', 'geometry', 'geometry2d', 7, '{}', true, 6);
