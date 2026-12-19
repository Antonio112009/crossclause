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
recovery_volume=
cleanup() {
  local result=$?
  if [[ -n "$restored" ]]; then
    docker stop --time 2 "$restored" >/dev/null 2>&1 || result=1
    docker rm --force "$restored" >/dev/null || result=1
  fi
  if [[ "$recovery_volume" =~ ^[0-9a-f]{64}$ ]]; then
    docker volume rm "$recovery_volume" >/dev/null || result=1
  fi
  rm -r -- "$work" || result=1
  exit "$result"
}
trap cleanup EXIT

mkdir -- "$work/failed"
if bash scripts/backup-database.sh "$work/failed" --env-file "$fixture" \
    --project-name "$project-unavailable" >"$work/unexpected.log" 2>&1; then
  echo "Backup unexpectedly succeeded without a running database." >&2
  exit 1
fi
test -z "$(find "$work/failed" -mindepth 1 -print -quit)"

archive=$(bash scripts/backup-installation.sh "$work" --env-file "$fixture" --project-name "$project")
(cd -- "$archive" && sha256sum --check SHA256SUMS && sha256sum --check INSTALLATION-SHA256SUMS)
expect_setting() {
  local name=$1 expected=$2 file=$3
  if grep -Fxq -- "$name=$expected" "$archive/$file"; then return 0; fi
  printf 'The installation backup did not record the expected %s in %s.\n' "$name" "$file" >&2
  return 1
}
for setting in CROSSCLAUSE_IMAGE CROSSCLAUSE_ORIGIN; do
  expected=$(sed -n "s/^${setting}=//p" "$fixture")
  expect_setting "$setting" "$expected" installation.env
done
binding=$("${compose[@]}" port web 3000)
expect_setting CROSSCLAUSE_WEB_PORT "${binding##*:}" installation.env
expect_setting CROSSCLAUSE_LOCAL_CHAT "${CROSSCLAUSE_LOCAL_CHAT:-0}" installation.env
expect_setting compose_project "$project" installation-info.txt
expect_setting companies_house false installation-info.txt
if [[ "$export_count" -eq 3 ]]; then
  grep -Fxq 'pdf=true' "$archive/installation-info.txt"
  grep -Fxq -- "$(grep '^CROSSCLAUSE_PDF_IMAGE=' "$fixture")" "$archive/installation.env"
else
  grep -Fxq 'pdf=false' "$archive/installation-info.txt"
fi
if grep -Eq '^CROSSCLAUSE_.*(PASSWORD|SECRET|API_KEY)=' "$archive/installation.env"; then
  echo "Installation settings unexpectedly contain a secret field." >&2
  exit 1
fi

restore_started=$SECONDS
for name in CROSSCLAUSE_DB_ADMIN_PASSWORD CROSSCLAUSE_MIGRATOR_PASSWORD CROSSCLAUSE_AUTH_PASSWORD CROSSCLAUSE_APP_PASSWORD; do
  secret=$(openssl rand -hex 32)
  export "$name=$secret"
done
unset secret
recovery_volume=$(bash scripts/restore-database.sh "$archive")
[[ "$recovery_volume" =~ ^[0-9a-f]{64}$ ]]
database_image=$(docker inspect --format '{{.Config.Image}}' "$("${compose[@]}" ps -q db)")
restored=$(docker run --detach --network none \
  --mount "type=volume,source=$recovery_volume,target=/var/lib/postgresql" "$database_image")
for ((attempt = 0; attempt < 40; attempt++)); do
  if docker exec "$restored" pg_isready -h 127.0.0.1 -U postgres -d crossclause >/dev/null 2>&1; then break; fi
  sleep 0.25
done
docker exec "$restored" pg_isready -h 127.0.0.1 -U postgres -d crossclause
unscoped=$(PGPASSWORD=$CROSSCLAUSE_APP_PASSWORD docker exec --env PGPASSWORD "$restored" \
  psql -X -Atq --no-password -v ON_ERROR_STOP=1 -h 127.0.0.1 -d crossclause -U crossclause_app \
  -c 'SELECT count(*) FROM crossclause.contract_revision')
test "$unscoped" = 0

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
grep -Fxq 'owner-visible=2' <<< "$restored_state"
grep -Fxq 'outsider-visible=0' <<< "$restored_state"
grep -Fxq 'owner-completed-checks=1' <<< "$restored_state"
grep -Fxq 'outsider-visible-checks=0' <<< "$restored_state"
grep -Fxq "owner-visible-exports=$export_count" <<< "$restored_state"
grep -Fxq "owner-preview-exports=$((export_count == 3))" <<< "$restored_state"
test "$(printf '%s\n' "$restored_state" | grep -Ec '^owner-export-fingerprint=[0-9a-f]{64}$')" = "$export_count"
grep -Fxq 'outsider-visible-exports=0' <<< "$restored_state"
test "$(printf '%s\n' "$restored_state" | grep -Ec '^owner-logo-fingerprint=[0-9a-f]{64}$')" = 1
grep -Fxq 'outsider-visible-logos=0' <<< "$restored_state"
echo "OPS-004 the isolated restore retained revisions, check results, the letterhead logo and export attribution in $((SECONDS - restore_started))s. Access boundaries held."
