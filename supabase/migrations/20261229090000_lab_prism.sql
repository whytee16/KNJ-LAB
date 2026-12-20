-- «Призма и спектр»: dispersion of white light in a glass prism (model: packages/physics/src/optics/prism.ts).
-- Ray optics like the other optics labs; texts and questions come as AI drafts through
-- `pnpm content:import-drafts` and need review. The grade is a proposal for the methodologist.
insert into public.labs (code, subject_code, kind, grade_from, default_params, is_free_demo, sort)
values ('prism', 'physics', 'physics', 8, '{"glass": 1, "A": 60, "i": 50, "light": 0, "lambda": 590}', false, 140);
