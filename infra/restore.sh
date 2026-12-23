#!/bin/sh
# Restores a dump made by backup.sh into a NEW Supabase with all migrations already applied.
# Usage: DATABASE_URL=<superuser connection> CONFIRM=erase-target sh restore.sh knj-….dump
# Everything in the target tables is replaced. Needs the supabase_admin user (disables triggers).
set -eu
FILE="$1"
[ "${CONFIRM:-}" = erase-target ] || { echo "Target tables will be erased. Set CONFIRM=erase-target."; exit 1; }
Q="psql $DATABASE_URL -v ON_ERROR_STOP=1 -qAt"
USERS="$($Q -c 'select count(*) from auth.users')"
[ "$USERS" = 0 ] || [ "${ALLOW_NON_EMPTY:-}" = 1 ] || { echo "The target already has $USERS users: this is not a new server."; exit 1; }

LIST="$(mktemp)"; SQL="$(mktemp)"
trap 'rm -f "$LIST" "$SQL"' EXIT
# The version table of the auth service belongs to the target server.
pg_restore -l "$FILE" | grep -v 'auth schema_migrations' > "$LIST"
pg_restore --data-only -L "$LIST" -f "$SQL" "$FILE"
{
  echo 'begin; set local session_replication_role = replica;'
  echo "select format('truncate %s cascade', string_agg(format('%I.%I', schemaname, tablename), ', ')) from pg_tables where schemaname in ('public', 'private', 'auth') and (schemaname, tablename) <> ('auth', 'schema_migrations') \\gexec"
  grep -v '^\\\(un\)\?restrict' "$SQL" | sed 's/^SET transaction_timeout.*//'
  echo 'commit;'
} | $Q >/dev/null
echo "restored: $($Q -c "select (select count(*) from public.profiles)||' profiles, '||(select count(*) from public.attempt_answers)||' answers, '||(select count(*) from public.orders)||' orders, '||(select count(*) from auth.users)||' users'")"
