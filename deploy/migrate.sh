#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
set -eu

for name in CROSSCLAUSE_DB_ADMIN_PASSWORD CROSSCLAUSE_MIGRATOR_PASSWORD CROSSCLAUSE_AUTH_PASSWORD CROSSCLAUSE_APP_PASSWORD; do
  value=$(cat "/run/secrets/$name")
  case "$value" in
    ''|*[!0-9a-f]*)
      printf 'Expected a hexadecimal secret in %s\n' "$name" >&2
      exit 1 ;;
  esac
  if [ "${#value}" -ne 64 ]; then
    printf 'Expected a 64-character secret in %s\n' "$name" >&2
    exit 1
  fi
  export "$name=$value"
done

PGPASSWORD=$CROSSCLAUSE_DB_ADMIN_PASSWORD psql -X -v ON_ERROR_STOP=1 -h db -d crossclause -U postgres -f /deploy/roles.sql
export PGPASSWORD="$CROSSCLAUSE_MIGRATOR_PASSWORD"
unset CROSSCLAUSE_DB_ADMIN_PASSWORD CROSSCLAUSE_MIGRATOR_PASSWORD CROSSCLAUSE_AUTH_PASSWORD CROSSCLAUSE_APP_PASSWORD
exec psql -X -v ON_ERROR_STOP=1 -h db -d crossclause -U crossclause_migrator -f /crossclause-db/migrate.sql
