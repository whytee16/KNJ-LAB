-- Ф-18 «Пружинный маятник» (ADR-0017): a kit lab next to the older spring-pendulum model, with a
-- vertical spring, dry friction, two springs and accidents. Free demo like the other kit labs;
-- the methodologist can change the flag.
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('spring-oscillator', 'physics', 'physics', 9, '{}', true, 25);
