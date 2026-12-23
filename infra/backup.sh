#!/bin/sh
# Dump of the site's data and proof that it restores. Needs DATABASE_URL; writes to /backups
# (or $BACKUP_DIR). Exit code 0 only when the copy restores without errors and is not empty.
set -eu
DIR="${BACKUP_DIR:-/backups}"
KEEP="${BACKUP_KEEP_DAYS:-30}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
FILE="$DIR/knj-$STAMP.dump"
WORK="$(mktemp -d)"
trap 'su postgres -c "pg_ctl -D $WORK/pg -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$WORK" "$FILE.part"' EXIT

umask 077
mkdir -p "$DIR"
pg_dump "$DATABASE_URL" -Fc --no-owner --no-privileges -n public -n private -n auth -f "$FILE.part"

# A throw-away server inside this container: the live one is never touched.
chown postgres "$WORK" && mkdir "$WORK/pg" && chown postgres "$WORK/pg"
su postgres -c "initdb -D $WORK/pg -A trust >/dev/null && pg_ctl -D $WORK/pg -o '-k $WORK -c listen_addresses=' -w start >/dev/null"
Q="psql -h $WORK -U postgres -v ON_ERROR_STOP=1 -qAt"
$Q -c 'create role anon' -c 'create role authenticated' -c 'create role service_role' -c 'create schema extensions' -c 'create extension pg_trgm schema extensions' -c 'drop schema public'
pg_restore --no-owner --no-privileges --exit-on-error -h "$WORK" -U postgres -d postgres "$FILE.part"

COUNT="select (select count(*) from public.profiles)||'/'||(select count(*) from public.attempt_answers)||'/'||(select count(*) from public.orders)||'/'||(select count(*) from auth.users)"
COPY="$($Q -c "$COUNT")"
LIVE="$(psql "$DATABASE_URL" -qAt -c "$COUNT")"
# The live site keeps working during the dump, so the copy may be slightly behind, never empty.
case "$COPY" in 0/*) [ "${LIVE%%/*}" = 0 ] || { echo "restore check failed: $COPY vs $LIVE"; exit 1; } ;; esac
mv "$FILE.part" "$FILE"
find "$DIR" -name 'knj-*.dump' -mtime "+$KEEP" -delete
echo "backup ok: $FILE (profiles/answers/orders/users: copy $COPY, live $LIVE)"
