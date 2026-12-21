-- Ф-36 «Линзы и оптические приборы» (ADR-0017): an optical bench with up to three thin lenses, a
-- screen and the three characteristic rays, next to the older thin-lens model. Free demo like the
-- other kit labs; the methodologist can change the flag.
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('lenses', 'physics', 'physics', 8, '{}', true, 27);
