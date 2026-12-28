-- The server works as service_role. The local stack gives this role full rights on every new object of
-- the public schema; new Supabase Cloud projects do not, so there a migration without an explicit grant
-- ends in "permission denied" for the server only. This makes both environments the same.
-- The role is never available to browsers; rights of anon and authenticated do not change.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges for role postgres in schema public grant all on tables to service_role;
alter default privileges for role postgres in schema public grant all on sequences to service_role;
alter default privileges for role postgres in schema public grant execute on functions to service_role;
