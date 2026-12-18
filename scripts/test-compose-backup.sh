#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
export_count=${3:-1}
if [[ "$#" -lt 2 || "$#" -gt 3 || ! "$2" =~ ^crossclause-smoke-[0-9]+$ || ! "$export_count" =~ ^[123]$ ]]; then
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

restore_started=$SECONDS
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
SELECT 'owner-visible-exports=' || count(*) FROM crossclause.document_export_event;
SELECT 'owner-preview-exports=' || count(*) FROM crossclause.document_export_event
  WHERE snapshot_id IS NULL AND format = 'pdf' AND revision = 2;
SELECT 'owner-logo-fingerprint=' || logo.sha256
  FROM crossclause.letterhead_logo AS logo
  JOIN crossclause.letterhead_version AS letterhead
    ON (letterhead.organisation_id, letterhead.logo_sha256) = (logo.organisation_id, logo.sha256)
  WHERE letterhead.name = 'Restart fixture letterhead' AND letterhead.version = 1
    AND logo.created_by = :'original_actor'::uuid AND logo.width = 16 AND logo.height = 8
    AND logo.sha256 = encode(sha256(logo.png), 'hex');
SELECT 'owner-export-fingerprint=' || encode(sha256(convert_to(
    jsonb_build_array(actor_id, snapshot_id, revision, request_id, created_at, format)::text, 'UTF8')), 'hex')
  FROM crossclause.document_export_event
  WHERE actor_id = :'original_actor'::uuid AND revision = 2 AND (
    (snapshot_id IS NULL AND format = 'pdf') OR snapshot_id IN (
      SELECT snapshot_id FROM crossclause.contract_snapshot WHERE name = 'Queued before restart'
    )
  ) ORDER BY event_id;
SELECT set_config('crossclause.actor_id', '10000000-0000-4000-8000-000000000099', true) AS actor_context \gset
SELECT 'outsider-visible=' || count(*) FROM crossclause.contract_revision;
SELECT 'outsider-visible-checks=' || count(*) FROM crossclause.integrity_run;
SELECT 'outsider-visible-exports=' || count(*) FROM crossclause.document_export_event;
SELECT 'outsider-visible-logos=' || count(*) FROM crossclause.letterhead_logo;
ROLLBACK;
SQL
inspect=(psql -X -Atq -v ON_ERROR_STOP=1 -d crossclause -U postgres)
source_state=$("${compose[@]}" exec -T db "${inspect[@]}" < "$work/inspect.sql")
restored_state=$(docker exec -i "$restored" "${inspect[@]}" < "$work/inspect.sql")
test "$source_state" = "$restored_state"
test "$(printf '%s\n' "$restored_state" | wc -l | tr -d '[:space:]')" = "$((11 + export_count))"
printf '%s\n' "$restored_state" | grep -Fxq 'owner-visible=2'
printf '%s\n' "$restored_state" | grep -Fxq 'outsider-visible=0'
printf '%s\n' "$restored_state" | grep -Fxq 'owner-completed-checks=1'
printf '%s\n' "$restored_state" | grep -Fxq 'outsider-visible-checks=0'
printf '%s\n' "$restored_state" | grep -Fxq "owner-visible-exports=$export_count"
printf '%s\n' "$restored_state" | grep -Fxq "owner-preview-exports=$((export_count == 3))"
test "$(printf '%s\n' "$restored_state" | grep -Ec '^owner-export-fingerprint=[0-9a-f]{64}$')" = "$export_count"
printf '%s\n' "$restored_state" | grep -Fxq 'outsider-visible-exports=0'
test "$(printf '%s\n' "$restored_state" | grep -Ec '^owner-logo-fingerprint=[0-9a-f]{64}$')" = 1
printf '%s\n' "$restored_state" | grep -Fxq 'outsider-visible-logos=0'
echo "OPS-004 the isolated restore retained revisions, check results, the letterhead logo and export attribution in $((SECONDS - restore_started))s. Access boundaries held."
