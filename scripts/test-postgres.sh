#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
image=docker.io/library/postgres:19.0-trixie@sha256:ffa9a6909478743bc0d0ad74a0540bba05b2986730665aa4ad8b092ec0422553
container=$(docker run --detach --rm --network none \
  --env POSTGRES_DB=crossclause --env POSTGRES_PASSWORD=crossclause-synthetic-tests \
  --mount "type=bind,source=$root/db,target=/crossclause-db,readonly" "$image")
trap 'docker stop --time 5 "$container" >/dev/null' EXIT

ready=false
for ((attempt = 0; attempt < 60; attempt++)); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d crossclause >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  docker logs "$container" >&2
  exit 1
fi

run_sql() {
  local role=$1
  shift
  docker exec "$container" psql -X -v ON_ERROR_STOP=1 -d crossclause -U "$role" "$@"
}

run_sql postgres -f /crossclause-db/test/roles.sql
run_sql crossclause_migrator -f /crossclause-db/migrate.sql &
first_migrator=$!
run_sql crossclause_migrator -f /crossclause-db/migrate.sql &
second_migrator=$!
wait "$first_migrator"
wait "$second_migrator"
run_sql crossclause_migrator -f /crossclause-db/migrate.sql
test "$(run_sql crossclause_migrator -Atc 'SELECT version FROM crossclause.schema_migration')" = "1"
run_sql postgres -f /crossclause-db/test/seed.sql
run_sql crossclause_app -f /crossclause-db/test/access.sql
run_sql postgres -c "UPDATE crossclause.membership SET revoked_at = now() WHERE account_id = '10000000-0000-4000-8000-000000000001'"
run_sql crossclause_app -f /crossclause-db/test/revocation.sql
echo "OPS-001 migration replay and ORG-004 two-company scope and revocation passed."
