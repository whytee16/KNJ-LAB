-- Default privileges of the API roles on objects created by migrations (role postgres, schema public).
--
-- The local Supabase stack (and CI) gives anon, authenticated and service_role full table, sequence and
-- function privileges by default; access is then narrowed explicitly in each migration (revoke/grant)
-- and by RLS. New Supabase Cloud projects ship stricter defaults (no SELECT/INSERT/UPDATE on tables,
-- no EXECUTE on functions), so the same migrations produced a different, broken permission set there
-- (e.g. "permission denied for table legal_documents" for the server's service_role).
-- This migration runs first and makes every environment start from the same defaults; the later
-- migrations' explicit revokes and grants stay authoritative. On the local stack it changes nothing.
alter default privileges for role postgres in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant execute on functions to anon, authenticated, service_role;
