-- Ф-21 «Газовые законы: поршень и изопроцессы» (ADR-0017): a cylinder with a piston, iso-processes,
-- the combined law, a valve, a gas mixture, the stop and the burst. Free demo like the other kit
-- labs; the methodologist can change the flag. Free mode starts with heating at constant pressure.
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('gas-laws', 'physics', 'physics', 10, '{"T2": 450}', true, 26);
