-- М-01 «Графики функций и преобразования» (ADR-0017, ADR-0019): up to five curves from a library
-- or the student's own formula, shifts, stretches, reflections, |f(x)| and f(|x|), the inverse
-- function; zeros, vertices, domain, intersections. Algebra lab with a 2D plane. Free demo.
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('graphs', 'algebra', 'geometry2d', 7, '{}', true, 17);
