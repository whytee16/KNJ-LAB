-- Personal practice (ADR-0023): a new kind of attempt.
-- Alone in its file: a new enum value can be used only after the migration that adds it commits.
alter type public.attempt_kind add value if not exists 'personal';
