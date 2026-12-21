#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
mode=${1:-}
if [[ "$#" -gt 1 || ( "$#" -eq 1 && "$mode" != "--with-adapter" && "$mode" != "--with-http" && "$mode" != "--benchmark" ) ]]; then
  echo "Usage: bash scripts/test-postgres.sh [--with-adapter | --with-http | --benchmark]" >&2
  exit 2
fi
benchmark_limits=()
if [[ "$mode" == "--benchmark" ]]; then
  benchmark_seconds=${CROSSCLAUSE_BENCHMARK_SECONDS:-900}
  benchmark_warmup=${CROSSCLAUSE_BENCHMARK_WARMUP:-30}
  benchmark_contracts=${CROSSCLAUSE_BENCHMARK_CONTRACTS:-1000}
  benchmark_review=${CROSSCLAUSE_BENCHMARK_REVIEW:-0}
  if [[ "$benchmark_review" != 0 && "$benchmark_review" != 1 ]]; then
    echo "Choose 0 or 1 for the concurrent review benchmark option." >&2
    exit 2
  fi
  if ! [[ "$benchmark_seconds" =~ ^[1-9][0-9]{0,2}$ && "$benchmark_seconds" -le 900 &&
    "$benchmark_warmup" =~ ^[1-9][0-9]?$ && "$benchmark_warmup" -le 60 &&
    "$benchmark_contracts" =~ ^[1-9][0-9]{1,3}$ && "$benchmark_contracts" -le 1000 ]]; then
    echo "Choose 1–900 measurement seconds, 1–60 warm-up seconds and 10–1,000 contracts." >&2
    exit 2
  fi
  benchmark_limits=(--cpuset-cpus 0-3 --memory 7500000000 --memory-swap 7500000000)
fi
migration_versions=()
for migration in "$root"/db/migrations/*.sql; do
  name=${migration##*/}
  if [[ ! -f "$migration" || ! "$name" =~ ^([0-9]{4})_[a-z0-9_]+[.]sql$ ]]; then
    printf 'Expected a numbered PostgreSQL migration file, got %s.\n' "$name" >&2
    exit 1
  fi
  migration_versions+=("$((10#${BASH_REMATCH[1]}))")
done
expected_migrations=$(printf '%s\n' "${migration_versions[@]}" | sort -n)

image=$(bash "$root/scripts/prepare-verification-postgres.sh")
container=$(docker run --detach --rm --network none ${benchmark_limits[@]+"${benchmark_limits[@]}"} \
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
applied_migrations=$(run_sql crossclause_migrator -Atc 'SELECT version FROM crossclause.schema_migration ORDER BY version')
if [[ "$applied_migrations" != "$expected_migrations" ]]; then
  printf 'The PostgreSQL migration ledger differs from the migration files.\n' >&2
  diff -u -L 'Version numbers from migration files' -L 'Applied PostgreSQL version numbers' \
    <(printf '%s\n' "$expected_migrations") <(printf '%s\n' "$applied_migrations") >&2 || true
  exit 1
fi
node_image=docker.io/library/node:26.15.0-trixie-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818
if [[ "$mode" == "--benchmark" ]]; then
  run_sql postgres -v contracts="$benchmark_contracts" -f /crossclause-db/test/benchmark-workspace.sql
  docker run --rm --network "container:$container" --cpuset-cpus 0-3 --memory 500000000 --memory-swap 500000000 \
    --env PGHOST=127.0.0.1 --env PGDATABASE=crossclause --env PGUSER=crossclause_app \
    --env PGPASSWORD=crossclause-adapter-fixture --env CROSSCLAUSE_BENCHMARK_SECONDS="$benchmark_seconds" \
    --env CROSSCLAUSE_BENCHMARK_REVIEW="$benchmark_review" \
    --env CROSSCLAUSE_BENCHMARK_WARMUP="$benchmark_warmup" --env CROSSCLAUSE_BENCHMARK_CONTRACTS="$benchmark_contracts" \
    --mount "type=bind,source=$root/node_modules,target=/workspace/node_modules,readonly" \
    --mount "type=bind,source=$root/package.json,target=/workspace/package.json,readonly" \
    --mount "type=bind,source=$root/src,target=/workspace/src,readonly" \
    --mount "type=bind,source=$root/tests/performance,target=/workspace/tests/performance,readonly" \
    --workdir /workspace "$node_image" node tests/performance/workspace.mjs
  exit
fi
run_sql postgres -f /crossclause-db/test/seed.sql
run_sql crossclause_app -f /crossclause-db/test/access.sql
run_sql postgres -f /crossclause-db/test/integrity-runs.sql
run_sql postgres -f /crossclause-db/test/proposal-batch-origin.sql
if [[ -n "$mode" ]]; then
  run_sql postgres -f /crossclause-db/test/projects.sql
  adapter_args=(--env PGHOST=127.0.0.1 --env PGDATABASE=crossclause --env PGUSER=crossclause_app
    --env PGPASSWORD=crossclause-adapter-fixture)
  if [[ "$mode" == "--with-http" ]]; then
    adapter_args+=(--mount "type=bind,source=$root/.next,target=/workspace/.next,readonly"
      --env CROSSCLAUSE_NEXT_TEST=1 --env NEXT_TELEMETRY_DISABLED=1)
  fi
  docker run --rm --network "container:$container" \
    "${adapter_args[@]}" \
    --mount "type=bind,source=$root/node_modules,target=/workspace/node_modules,readonly" \
    --mount "type=bind,source=$root/package.json,target=/workspace/package.json,readonly" \
    --mount "type=bind,source=$root/src,target=/workspace/src,readonly" \
    --mount "type=bind,source=$root/tests/integration,target=/workspace/tests/integration,readonly" \
    --workdir /workspace "$node_image" node --test tests/integration/*.test.mjs
fi
run_sql postgres -c "UPDATE crossclause.membership SET revoked_at = now() WHERE account_id = '10000000-0000-4000-8000-000000000001'"
run_sql crossclause_app -f /crossclause-db/test/revocation.sql
echo "OPS-001 migration replay and ORG-004 two-company scope and revocation passed."
