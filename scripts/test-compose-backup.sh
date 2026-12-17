#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
if [[ "$#" -ne 2 || ! "$2" =~ ^crossclause-smoke-[0-9]+$ ]]; then
  echo "This check requires the disposable Compose test project." >&2
  exit 2
fi

fixture=$1
project=$2
compose=(docker compose --env-file "$fixture" --project-name "$project" --file compose.yaml)
work=$(mktemp -d)
restored=
cleanup() {
  if [[ -n "$restored" ]]; then
    docker stop --time 2 "$restored" >/dev/null 2>&1 || true
  fi
  rm -r -- "$work"
}
trap cleanup EXIT

mkdir -- "$work/failed"
if bash scripts/backup-database.sh "$work/failed" --env-file "$fixture" \
    --project-name "$project-unavailable" >"$work/unexpected.log" 2>&1; then
  echo "Backup unexpectedly succeeded without a running database." >&2
  exit 1
fi
test -z "$(find "$work/failed" -mindepth 1 -print -quit)"

archive=$(bash scripts/backup-database.sh "$work" --env-file "$fixture" --project-name "$project")
(cd -- "$archive" && sha256sum --check SHA256SUMS)

database_image=$(docker inspect --format '{{.Config.Image}}' "$("${compose[@]}" ps -q db)")
restored=$(docker run --rm --detach --network none \
  --env POSTGRES_DB=crossclause --env POSTGRES_PASSWORD=crossclause-restore-fixture \
  --mount "type=bind,source=$root/db/test/roles.sql,target=/restore-roles.sql,readonly" "$database_image")
for ((attempt = 0; attempt < 40; attempt++)); do
  if docker exec "$restored" pg_isready -h 127.0.0.1 -U postgres -d crossclause >/dev/null 2>&1; then break; fi
  sleep 0.25
done
docker exec "$restored" pg_isready -h 127.0.0.1 -U postgres -d crossclause
docker exec "$restored" psql -X -v ON_ERROR_STOP=1 -d crossclause -U postgres -f /restore-roles.sql >/dev/null
docker exec -i "$restored" pg_restore --single-transaction --exit-on-error --dbname=crossclause --username=postgres \
  < "$archive/database.dump"

cat > "$work/inspect.sql" <<'SQL'
SELECT account_id AS original_actor FROM crossclause.account WHERE display_name = 'Synthetic Owner' \gset
SELECT organisation_id AS original_organisation FROM crossclause.contract WHERE title = 'Restart fixture contract' \gset
SELECT revision, encode(sha256(convert_to(draft::text, 'UTF8')), 'hex')
  FROM crossclause.contract_revision
  WHERE organisation_id = :'original_organisation'
  ORDER BY revision;
BEGIN;
SET LOCAL ROLE crossclause_app;
SELECT set_config('crossclause.actor_id', :'original_actor', true) AS actor_context,
  set_config('crossclause.organisation_id', :'original_organisation', true) AS organisation_context \gset
SELECT 'owner-visible=' || count(*) FROM crossclause.contract_revision;
SELECT 'owner-completed-checks=' || count(*) FROM crossclause.integrity_run
  WHERE status = 'completed' AND revision = 2 AND result->>'checkedClauses' = '1';
SELECT set_config('crossclause.actor_id', '10000000-0000-4000-8000-000000000099', true) AS actor_context \gset
SELECT 'outsider-visible=' || count(*) FROM crossclause.contract_revision;
SELECT 'outsider-visible-checks=' || count(*) FROM crossclause.integrity_run;
ROLLBACK;
SQL
inspect=(psql -X -Atq -v ON_ERROR_STOP=1 -d crossclause -U postgres)
source_state=$("${compose[@]}" exec -T db "${inspect[@]}" < "$work/inspect.sql")
restored_state=$(docker exec -i "$restored" "${inspect[@]}" < "$work/inspect.sql")
test "$source_state" = "$restored_state"
test "$(printf '%s\n' "$restored_state" | wc -l | tr -d '[:space:]')" = 6
printf '%s\n' "$restored_state" | grep -Fxq 'owner-visible=2'
printf '%s\n' "$restored_state" | grep -Fxq 'outsider-visible=0'
printf '%s\n' "$restored_state" | grep -Fxq 'owner-completed-checks=1'
printf '%s\n' "$restored_state" | grep -Fxq 'outsider-visible-checks=0'
echo "OPS-004 the isolated restore retained draft revisions, check results, ownership and access boundaries."
