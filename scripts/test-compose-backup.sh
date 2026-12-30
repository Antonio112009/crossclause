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
if [[ "$export_count" -eq 3 ]]; then compose+=(--file compose.pdf.yaml); fi
source_web=$("${compose[@]}" ps -q web)
source_worker=$("${compose[@]}" ps -q integrity-worker)
source_database=$("${compose[@]}" ps -q db)
test -n "$source_web" && test -n "$source_worker" && test -n "$source_database" || exit 1
umask 077
work=$(mktemp -d)
fixture_directory=$(dirname -- "$fixture")
certificate="$fixture_directory/proxy.crt"
recovery_volume=
recovery_started=false
proxy_pid=
cleanup() {
  local result=$?
  if [[ -n "$proxy_pid" ]]; then
    kill "$proxy_pid" 2>/dev/null || true
    wait "$proxy_pid" 2>/dev/null || true
  fi
  if [[ "$recovery_started" == true ]]; then
    if [[ "$result" != 0 ]]; then
      "${recovery[@]}" logs --no-color db migrate web >&2 || true
    fi
    "${recovery[@]}" down --volumes --remove-orphans >&2 || result=1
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

fixture_hash=$(node --input-type=module -e 'import { hashPassword } from "better-auth/crypto"; console.log(await hashPassword(process.env.CROSSCLAUSE_FIXTURE_PASSWORD))')
"${compose[@]}" exec -T db psql -X -q -v ON_ERROR_STOP=1 -d crossclause -U postgres \
  -v fixture_password_hash="$fixture_hash" < db/test/compose-recovery-outsider.sql
unset fixture_hash

mkdir -- "$work/running" "$work/pre-upgrade"
running_archive=$(bash scripts/backup-installation.sh "$work/running" --env-file "$fixture" --project-name "$project")
(cd -- "$running_archive" && sha256sum --check SHA256SUMS && sha256sum --check INSTALLATION-SHA256SUMS) || exit 1
binding=$("${compose[@]}" port web 3000)
test -n "$binding" && grep -Fxq -- "CROSSCLAUSE_WEB_PORT=${binding##*:}" "$running_archive/installation.env" || exit 1

"${compose[@]}" stop web integrity-worker || exit 1
for container in "$source_web" "$source_worker"; do
  test "$(docker container inspect --format '{{.State.Running}}' "$container")" = false || exit 1
done
test "$(docker container inspect --format '{{.State.Running}}' "$source_database")" = true || exit 1
archive=$(bash scripts/backup-installation.sh "$work/pre-upgrade" --env-file "$fixture" --project-name "$project")
(cd -- "$archive" && sha256sum --check SHA256SUMS && sha256sum --check INSTALLATION-SHA256SUMS) || exit 1
cmp -- "$running_archive/installation-info.txt" "$archive/installation-info.txt" || exit 1
diff -u <(sed '/^CROSSCLAUSE_WEB_PORT=/d' "$running_archive/installation.env") \
  <(sed '/^CROSSCLAUSE_WEB_PORT=/d' "$archive/installation.env") || exit 1

expect_setting() {
  local name=$1 expected=$2 file=$3
  if grep -Fxq -- "$name=$expected" "$archive/$file"; then return 0; fi
  printf 'The installation backup did not record the expected %s in %s.\n' "$name" "$file" >&2
  return 1
}
for setting in CROSSCLAUSE_IMAGE CROSSCLAUSE_ORIGIN CROSSCLAUSE_WEB_PORT; do
  expected=$(sed -n "s/^${setting}=//p" "$fixture")
  test -n "$expected" && expect_setting "$setting" "$expected" installation.env || exit 1
done
expect_setting CROSSCLAUSE_LOCAL_CHAT "${CROSSCLAUSE_LOCAL_CHAT:-0}" installation.env
expect_setting CROSSCLAUSE_DISPUTE_SIMULATION "${CROSSCLAUSE_DISPUTE_SIMULATION:-0}" installation.env
expect_setting CROSSCLAUSE_EXPERIENCE_GENERATOR "${CROSSCLAUSE_EXPERIENCE_GENERATOR:-0}" installation.env
expect_setting CROSSCLAUSE_SEMANTIC_REVIEW "${CROSSCLAUSE_SEMANTIC_REVIEW:-0}" installation.env
expect_setting CROSSCLAUSE_NEGOTIATION "${CROSSCLAUSE_NEGOTIATION:-0}" installation.env
expect_setting CROSSCLAUSE_DEAL_CONSISTENCY "${CROSSCLAUSE_DEAL_CONSISTENCY:-0}" installation.env
expect_setting CROSSCLAUSE_LEGAL_RESEARCH "${CROSSCLAUSE_LEGAL_RESEARCH:-0}" installation.env
expect_setting CROSSCLAUSE_ONLINE_RESEARCH "${CROSSCLAUSE_ONLINE_RESEARCH:-0}" installation.env
expect_setting compose_project "$project" installation-info.txt
expect_setting companies_house false installation-info.txt
pdf_overlay=$(sed -n 's/^pdf=//p' "$archive/installation-info.txt")
if [[ "$export_count" -eq 3 ]]; then
  test "$pdf_overlay" = true
  grep -Fxq -- "$(grep '^CROSSCLAUSE_PDF_IMAGE=' "$fixture")" "$archive/installation.env"
else
  test "$pdf_overlay" = false
fi
if grep -Eq '^CROSSCLAUSE_.*(PASSWORD|SECRET|API_KEY)=' "$archive/installation.env"; then
  echo "Installation settings unexpectedly contain a secret field." >&2
  exit 1
fi

expect_image() {
  local name=$1 container=$2 image
  test -n "$container" || return 1
  image=$(docker container inspect --format '{{.Image}}' "$container") || return 1
  expect_setting "${name}_image_id" "$image" installation-info.txt
}
expect_image web "$source_web" || exit 1
expect_image database "$source_database" || exit 1
if [[ "$pdf_overlay" == true ]]; then
  expect_image pdf "$("${compose[@]}" ps -q pdf-renderer)" || exit 1
fi
echo 'OPS-004 backed up the paused installation with its configured web binding and source image identifiers.'

restore_started=$SECONDS
for name in CROSSCLAUSE_DB_ADMIN_PASSWORD CROSSCLAUSE_MIGRATOR_PASSWORD CROSSCLAUSE_AUTH_PASSWORD CROSSCLAUSE_APP_PASSWORD; do
  secret=$(openssl rand -hex 32)
  export "$name=$secret"
done
unset secret
recovery_volume=$(bash scripts/restore-database.sh "$archive" --no-deletion-journal)
[[ "$recovery_volume" =~ ^[0-9a-f]{64}$ ]]
database_seconds=$((SECONDS - restore_started))
export CROSSCLAUSE_RECOVERY_VOLUME="$recovery_volume"

node tests/browser/compose-https-proxy.mjs "$work/recovery.upstream" "$fixture_directory/proxy.key" \
  "$certificate" "$work/recovery.port" &
proxy_pid=$!
for ((attempt = 0; attempt < 100; attempt++)); do
  if [[ -s "$work/recovery.port" ]]; then break; fi
  kill -0 "$proxy_pid"
  sleep 0.05
done
origin="https://127.0.0.1:$(cat "$work/recovery.port")"
(
  grep -E '^CROSSCLAUSE_(IMAGE|PDF_IMAGE|LOCAL_CHAT|ONLINE_RESEARCH|LEGAL_RESEARCH|DISPUTE_SIMULATION|EXPERIENCE_GENERATOR|SEMANTIC_REVIEW)=' "$archive/installation.env"
  grep '^CROSSCLAUSE_AUTH_SECRET=' "$fixture"
  printf 'CROSSCLAUSE_ORIGIN=%s\nCROSSCLAUSE_WEB_PORT=0\n' "$origin"
) > "$work/recovery.env"
recovery=(docker compose --env-file "$work/recovery.env" --project-name "$project-recovery" --file compose.yaml)
recovered_pdf=0
if [[ "$pdf_overlay" == true ]]; then
  recovery+=(--file compose.pdf.yaml)
  recovered_pdf=1
fi
recovery+=(--file compose.recovery.yaml)
recovery_started=true
"${recovery[@]}" up -d --wait --wait-timeout 90
"${recovery[@]}" port web 3000 > "$work/recovery.upstream"
test "$(curl --cacert "$certificate" -fsS -o /dev/null -w '%{http_code}:%{size_download}' "$origin/api/ready")" = '204:0'
restored=$("${recovery[@]}" ps -q db)
recovered_web=$("${recovery[@]}" ps -q web)
test "$restored" != "$source_database" && test "$recovered_web" != "$source_web" || exit 1
expect_image web "$recovered_web" || exit 1
expect_image database "$restored" || exit 1
if [[ "$recovered_pdf" -eq 1 ]]; then
  expect_image pdf "$("${recovery[@]}" ps -q pdf-renderer)" || exit 1
fi
echo 'OPS-004 the recovered Compose services matched the recorded source image identifiers.'
test "$(docker container inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Name}}{{end}}{{end}}' "$restored")" = "$recovery_volume"
test -z "$(docker container inspect --format '{{range .HostConfig.PortBindings}}{{println .}}{{end}}' "$restored")"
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
SELECT 'total-exports=' || count(*) FROM crossclause.document_export_event;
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
test "$(printf '%s\n' "$restored_state" | wc -l | tr -d '[:space:]')" = "$((12 + export_count))"
grep -Fxq 'owner-visible=2' <<< "$restored_state"
grep -Fxq 'outsider-visible=0' <<< "$restored_state"
grep -Fxq 'owner-completed-checks=1' <<< "$restored_state"
grep -Fxq 'outsider-visible-checks=0' <<< "$restored_state"
grep -Fxq "total-exports=$export_count" <<< "$restored_state"
grep -Fxq "owner-visible-exports=$export_count" <<< "$restored_state"
grep -Fxq "owner-preview-exports=$((export_count == 3))" <<< "$restored_state"
test "$(printf '%s\n' "$restored_state" | grep -Ec '^owner-export-fingerprint=[0-9a-f]{64}$')" = "$export_count"
grep -Fxq 'outsider-visible-exports=0' <<< "$restored_state"
test "$(printf '%s\n' "$restored_state" | grep -Ec '^owner-logo-fingerprint=[0-9a-f]{64}$')" = 1
grep -Fxq 'outsider-visible-logos=0' <<< "$restored_state"
contract=$(docker exec "$restored" "${inspect[@]}" -c "
  SELECT '/workspace/' || organisation_id || '/projects/' || project_id || '/contracts/' || contract_id
  FROM crossclause.contract WHERE title = 'Restart fixture contract'")
snapshot=$(docker exec "$restored" "${inspect[@]}" -c "
  SELECT snapshot_id FROM crossclause.contract_snapshot WHERE name = 'Queued before restart'")
CROSSCLAUSE_URL="$origin" CROSSCLAUSE_SMOKE_PDF="$recovered_pdf" \
  node tests/browser/compose-recovery.mjs "$contract" "$snapshot" "$fixture_directory/owner-recovery-code"

reopened_state=$(docker exec -i "$restored" "${inspect[@]}" < "$work/inspect.sql")
grep -Fxq "total-exports=$((2 * export_count))" <<< "$reopened_state"
grep -Fxq "owner-visible-exports=$((2 * export_count))" <<< "$reopened_state"
grep -Fxq "owner-preview-exports=$((2 * recovered_pdf))" <<< "$reopened_state"
grep -Fxq 'outsider-visible-exports=0' <<< "$reopened_state"

test "$("${compose[@]}" ps --all -q web)" = "$source_web" || exit 1
test "$(docker container inspect --format '{{.State.Running}}' "$source_web")" = false || exit 1
echo "OPS-004 staging the database took ${database_seconds}s. The recovery workspace reopened the fixed revision and preserved access boundaries in $((SECONDS - restore_started))s."
