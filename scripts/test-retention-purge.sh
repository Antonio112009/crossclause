#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
work=$(mktemp -d)
project_name="crossclause-purge-fixture-$(openssl rand -hex 8)"
options=(--env-file /dev/null --project-name "$project_name")
compose=(docker compose --file compose.yaml "${options[@]}")
recovered_volume=
recovered_db=
cleanup() {
  local status=$?
  if [[ -n "$recovered_db" ]]; then docker rm -f "$recovered_db" >/dev/null || status=1; fi
  if [[ -n "$recovered_volume" ]]; then docker volume rm "$recovered_volume" >/dev/null || status=1; fi
  "${compose[@]}" down --volumes >/dev/null 2>&1 || status=1
  rm -r -- "$work" || status=1
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

export CROSSCLAUSE_IMAGE=crossclause:local CROSSCLAUSE_ORIGIN=https://localhost
for setting in CROSSCLAUSE_DB_ADMIN_PASSWORD CROSSCLAUSE_MIGRATOR_PASSWORD CROSSCLAUSE_AUTH_PASSWORD CROSSCLAUSE_APP_PASSWORD CROSSCLAUSE_AUTH_SECRET; do
  export "$setting=$(openssl rand -hex 32)"
done
"${compose[@]}" up -d --wait db >/dev/null
source_db=$("${compose[@]}" ps -q db)
psql=(psql -X --no-password -v ON_ERROR_STOP=1 -d crossclause -U postgres)
run_sql() { docker exec "$source_db" "${psql[@]}" -qAt -c "$1"; }
docker exec -i "$source_db" "${psql[@]}" < db/test/roles.sql >/dev/null
docker cp db "$source_db:/crossclause-db"
docker exec "$source_db" psql -X -v ON_ERROR_STOP=1 -d crossclause -U crossclause_migrator \
  -f /crossclause-db/migrate.sql >/dev/null
cat db/test/seed.sql db/test/retention-integrity-replay.sql | docker exec -i "$source_db" "${psql[@]}" >/dev/null

organisation=20000000-0000-4000-8000-000000000001
other_organisation=20000000-0000-4000-8000-000000000002
project=30000000-0000-4000-8000-000000000033
run=60000000-0000-4000-8000-00000000006a
retry=60000000-0000-4000-8000-000000000062
request=80000000-0000-4000-8000-000000000001
held_request=80000000-0000-4000-8000-000000000002
run_sql "
  UPDATE crossclause.integrity_run SET updated_at = clock_timestamp() - interval '72 hours' WHERE status = 'completed';
  INSERT INTO crossclause.project_retention_event (organisation_id, project_id, version, request_id, check_days, recorded_by, author_name)
  SELECT organisation_id, '$project', 1, gen_random_uuid(), 1, account_id, 'Fixture owner' FROM crossclause.membership;
  INSERT INTO crossclause.integrity_deletion_request
    (organisation_id, project_id, contract_id, run_id, snapshot_id, revision, completed_at,
     policy_version, hold_version, request_id, recorded_by, author_name)
  SELECT organisation_id, project_id, contract_id, run_id, snapshot_id, revision, updated_at, 1, 0,
    CASE WHEN run_id = '$run' THEN '$request'::uuid ELSE '$held_request'::uuid END, requester_id, 'Fixture owner'
  FROM crossclause.integrity_run WHERE status = 'completed';" >/dev/null

mkdir "$work/archives" "$work/legacy" "$work/after" "$work/overdue" "$work/corrupt" "$work/journal" "$work/shims"
if CROSSCLAUSE_BACKUP_RETENTION_DAYS=0 bash scripts/backup-database.sh "$work/archives" "${options[@]}" \
  > "$work/output" 2> "$work/error"; then
  echo "Expected an invalid archive retention period to fail." >&2
  exit 1
fi
test ! -s "$work/output"
grep -Fq 'Set CROSSCLAUSE_BACKUP_RETENTION_DAYS to a whole number' "$work/error"
archive=$(CROSSCLAUSE_BACKUP_RETENTION_DAYS=5 bash scripts/backup-database.sh "$work/archives" "${options[@]}")
before=$(date -u +%s)
last_archive=$(CROSSCLAUSE_BACKUP_RETENTION_DAYS=9 bash scripts/backup-database.sh "$work/archives" "${options[@]}")
after=$(date -u +%s)
last_expiry=$(sed -n 's/^expires_unix=//p' "$last_archive/retention-info.txt")
(( last_expiry >= before + 9 * 86400 && last_expiry <= after + 9 * 86400 ))
last_expiry_utc=$(node -e 'console.log(new Date(Number(process.argv[1]) * 1000).toISOString().replace(".000Z", "Z"))' "$last_expiry")
legacy=$(CROSSCLAUSE_BACKUP_RETENTION_DAYS= bash scripts/backup-database.sh "$work/legacy" "${options[@]}")
export CROSSCLAUSE_FIXTURE_DOCKER=$(command -v docker)
export CROSSCLAUSE_FIXTURE_SYNC=
if sync --version 2>/dev/null | grep -q '^sync (GNU coreutils) '; then
  CROSSCLAUSE_FIXTURE_SYNC=$(command -v sync)
fi
cat > "$work/shims/sync" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" == --version ]]; then printf '%s\n' 'sync (GNU coreutils) fixture'; exit 0; fi
if [[ ${CROSSCLAUSE_FIXTURE_SYNC_FAIL:-0} == 1 ]]; then exit 1; fi
if [[ -n "$CROSSCLAUSE_FIXTURE_SYNC" ]]; then exec "$CROSSCLAUSE_FIXTURE_SYNC" "$@"; fi
shift
node --input-type=module - "$@" <<'JS'
import { open } from 'node:fs/promises'
for (const name of process.argv.slice(2)) {
  const file = await open(name, 'r')
  try { await file.sync() } finally { await file.close() }
}
JS
STUB
cat > "$work/shims/docker" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
if [[ -n "${CROSSCLAUSE_FIXTURE_RESTORE_TRACE:-}" ]]; then printf '%s\n' "$*" >> "$CROSSCLAUSE_FIXTURE_RESTORE_TRACE"; fi
if [[ -n "${CROSSCLAUSE_FIXTURE_CHANGE_ARCHIVE:-}" && " $* " == *' --table=clause_note '* ]]; then
  "$CROSSCLAUSE_FIXTURE_DOCKER" "$@"
  for file in database.dump backup-info.txt SHA256SUMS retention-info.txt RETENTION-SHA256SUMS; do
    cp -- "$CROSSCLAUSE_FIXTURE_REPLACEMENT_ARCHIVE/$file" "$CROSSCLAUSE_FIXTURE_CHANGE_ARCHIVE/$file"
  done
  exit 0
fi
if [[ ${CROSSCLAUSE_FIXTURE_LOSE_RESULT:-0} != 1 || " $* " != *' --file=- '* ]]; then
  exec "$CROSSCLAUSE_FIXTURE_DOCKER" "$@"
fi
query=$(cat)
printf '%s\n' "$query" | "$CROSSCLAUSE_FIXTURE_DOCKER" "$@"
if [[ "$query" == *'SELECT crossclause.:"completion_function"('* ]]; then exit 75; fi
STUB
chmod 700 "$work/shims/sync" "$work/shims/docker"

purge() {
  PATH="$work/shims:$PATH" bash scripts/purge-integrity-run.sh "$work/journal" "$1" "$project" "$2" "${options[@]}"
}
expect_purge_failure() {
  if purge "$1" "$2" > "$work/output" 2> "$work/error"; then
    echo "Expected the operator command to stop." >&2
    return 1
  fi
  test ! -s "$work/output"
  grep -Fxq "$3" "$work/error" || { cat "$work/error" >&2; return 1; }
  test ! -e "$work/journal/.lock"
}
record_path() {
  local id
  id=$(run_sql "SELECT operation_id FROM crossclause.integrity_deletion_request
    WHERE organisation_id = '$1' AND project_id = '$project' AND request_id = '$2'")
  [[ "$id" =~ ^[0-9a-f-]{36}$ ]]
  printf '%s/%s.tsv\n' "$work/journal" "$id"
}
record_state() { cut -f1 "$1"; }

expect_purge_failure "$organisation" '80000000-0000-4000-8000-000000000099' \
  'No confirmed deletion request matches the supplied identifiers.'
target_record=$(record_path "$organisation" "$request")
held_record=$(record_path "$organisation" "$held_request")
CROSSCLAUSE_FIXTURE_SYNC_FAIL=1 expect_purge_failure "$organisation" "$request" \
  'Could not write the pending deletion record durably.'
test ! -e "$target_record"
test "$(run_sql 'SELECT count(*) FROM crossclause.integrity_run')" = 6

if docker exec "$source_db" psql -X -qAt -v ON_ERROR_STOP=1 -d crossclause -U crossclause_app \
  -c "SELECT crossclause.complete_integrity_deletion('$organisation', '$project', '$request')" > "$work/refused" 2>&1; then
  echo "The application role could invoke the operator command." >&2
  exit 1
fi
grep -Fq 'permission denied for function complete_integrity_deletion' "$work/refused"

run_sql "CREATE TABLE public.purge_fixture_dependency (
  organisation_id uuid, project_id uuid, contract_id uuid, run_id uuid,
  FOREIGN KEY (organisation_id, project_id, contract_id, run_id) REFERENCES crossclause.integrity_run);
  INSERT INTO public.purge_fixture_dependency
  SELECT organisation_id, project_id, contract_id, run_id FROM crossclause.integrity_run WHERE organisation_id = '$organisation' AND run_id = '$run';" >/dev/null
expect_purge_failure "$organisation" "$request" 'The deletion outcome is uncertain. Retry this request against the source database.'
test "$(record_state "$target_record")" = pending
test "$(run_sql 'SELECT count(*) FROM crossclause.integrity_deletion_outcome')" = 0
test "$(run_sql "SELECT count(*) FROM crossclause.integrity_run_receipt WHERE organisation_id = '$organisation'")" = 2
test "$(run_sql "SELECT retry_of FROM crossclause.integrity_run WHERE organisation_id = '$organisation' AND run_id = '$retry'")" = "$run"
run_sql 'DROP TABLE public.purge_fixture_dependency' >/dev/null

CROSSCLAUSE_FIXTURE_LOSE_RESULT=1 expect_purge_failure "$organisation" "$request" \
  'The deletion outcome is uncertain. Retry this request against the source database.'
test "$(record_state "$target_record")" = pending
test "$(run_sql 'SELECT decision FROM crossclause.integrity_deletion_outcome')" = completed
if bash scripts/restore-database.sh "$archive" --replay-deletions "$work/journal" > "$work/output" 2> "$work/error"; then
  echo 'Recovery accepted an unreconciled operation.' >&2
  exit 1
fi
test ! -s "$work/output"
grep -Fq 'The deletion journal contains a pending operation.' "$work/error"
test "$(purge "$organisation" "$request")" = completed
test "$(purge "$organisation" "$request")" = completed
test "$(record_state "$target_record")" = completed

run_sql "BEGIN;
  INSERT INTO crossclause.project_preservation_hold_event
    (organisation_id, project_id, recorded_by, version, request_id, active, reason, author_name)
  SELECT organisation_id, '$project', account_id, 1, gen_random_uuid(), true, 'Synthetic preservation hold', 'Fixture owner'
  FROM crossclause.membership WHERE organisation_id = '$organisation';
  SELECT pg_sleep(1);
  COMMIT;" > "$work/hold.log" &
holding=$!
hold_lock_query="SELECT count(*) FROM pg_locks WHERE relation = 'crossclause.project_preservation_hold_event'::regclass
  AND mode = 'RowExclusiveLock' AND granted"
for ((attempt = 0; attempt < 30; attempt++)); do
  if [[ $(run_sql "$hold_lock_query") == 1 ]]; then break; fi
  sleep 0.05
done
[[ $attempt -lt 30 ]]
test "$(purge "$organisation" "$held_request")" = cancelled
wait "$holding"
run_sql "INSERT INTO crossclause.project_retention_event (organisation_id, project_id, version, request_id, check_days, recorded_by, author_name)
  SELECT organisation_id, '$project', 2, gen_random_uuid(), 2, account_id, 'Fixture owner'
  FROM crossclause.membership WHERE organisation_id = '$other_organisation';" >/dev/null
test "$(purge "$other_organisation" "$request")" = cancelled
retired_owner_request=80000000-0000-4000-8000-000000000003
run_sql "INSERT INTO crossclause.integrity_deletion_request
  (organisation_id, project_id, contract_id, run_id, snapshot_id, revision, completed_at,
   policy_version, hold_version, request_id, recorded_by, author_name)
  SELECT organisation_id, project_id, contract_id, run_id, snapshot_id, revision, updated_at, 2, 0,
    '$retired_owner_request', requester_id, 'Fixture owner'
  FROM crossclause.integrity_run WHERE organisation_id = '$other_organisation' AND run_id = '$retry';
  UPDATE crossclause.membership SET permission_role = 'reader' WHERE organisation_id = '$other_organisation';" >/dev/null
test "$(purge "$other_organisation" "$retired_owner_request")" = cancelled
test "$(record_state "$held_record")" = cancelled
test "$(record_state "$(record_path "$other_organisation" "$request")")" = cancelled
test "$(run_sql 'SELECT count(*) FROM crossclause.integrity_run')" = 5
test "$(run_sql "SELECT count(*) FROM crossclause.integrity_run_receipt WHERE organisation_id = '$other_organisation'")" = 2
test "$(run_sql "SELECT count(*) FROM crossclause.integrity_run WHERE organisation_id = '$organisation' AND run_id = '$retry' AND retry_of IS NULL")" = 1
test "$(run_sql 'SELECT count(*) FROM crossclause.integrity_deletion_request')" = 5

report() {
  bash scripts/report-integrity-backup-expiry.sh "$1" "$organisation" "$project" "${2:-$request}" "${@:3}" "${options[@]}"
}
archived_after_purge=$(CROSSCLAUSE_BACKUP_RETENTION_DAYS=30 bash scripts/backup-database.sh "$work/after" "${options[@]}")
test "$(report "$work/after")" = $'status=none\naffected_archives=0\nunknown_archives=0\ninventory_changed=false\nlast_expiry_utc=none'
cp -R -- "$archived_after_purge" "$work/archives/"
expected=$'status=scheduled\naffected_archives=2\nunknown_archives=0\ninventory_changed=false\nlast_expiry_utc='"$last_expiry_utc"
test "$(report "$work/archives")" = "$expected"
test "$(run_sql 'SELECT count(*) FROM crossclause.integrity_backup_expiry_report')" = 0
test "$(report "$work/archives" "$request" --publish)" = "$expected"$'\npublication=published'
report_value="SELECT state || ':' || affected_archives || ':' || extract(epoch FROM last_expiry_at)::bigint
  FROM crossclause.integrity_backup_expiry_report WHERE organisation_id = '$organisation' AND request_id = '$request'"
test "$(run_sql "$report_value")" = "dated:2:$last_expiry"
run_sql "UPDATE crossclause.integrity_backup_expiry_report SET inspected_at = clock_timestamp() + interval '1 minute'
  WHERE organisation_id = '$organisation' AND request_id = '$request'" >/dev/null
none=$'status=none\naffected_archives=0\nunknown_archives=0\ninventory_changed=false\nlast_expiry_utc=none'
test "$(report "$work/after" "$request" --publish)" = "$none"$'\npublication=superseded'
test "$(run_sql "$report_value")" = "dated:2:$last_expiry"
run_sql "UPDATE crossclause.integrity_backup_expiry_report SET inspected_at = '2000-01-01Z'
  WHERE organisation_id = '$organisation' AND request_id = '$request'" >/dev/null
test "$(report "$work/after" "$request" --publish)" = "$none"$'\npublication=published'
test "$(run_sql "SELECT state FROM crossclause.integrity_backup_expiry_report WHERE request_id = '$request'")" = none

mv -- "$legacy" "$work/archives/renamed-undated-archive"
test "$(report "$work/archives")" = $'status=unknown\naffected_archives=3\nunknown_archives=1\ninventory_changed=false\nlast_expiry_utc=unknown'
mv -- "$work/archives/renamed-undated-archive" "$work/legacy/"

mkdir "$work/archives/.crossclause-installation.incomplete"
test "$(report "$work/archives")" = $'status=unknown\naffected_archives=2\nunknown_archives=1\ninventory_changed=false\nlast_expiry_utc=unknown'
rmdir "$work/archives/.crossclause-installation.incomplete"

cp -R -- "$archive" "$work/overdue/"
overwritten="$work/overdue/${archive##*/}"
printf '%s\n' 'format=crossclause-backup-retention-1' 'expires_unix=86400' > "$overwritten/retention-info.txt"
test "$(report "$work/overdue")" = $'status=unknown\naffected_archives=1\nunknown_archives=1\ninventory_changed=false\nlast_expiry_utc=unknown'
(cd "$overwritten" && sha256sum SHA256SUMS retention-info.txt > RETENTION-SHA256SUMS)
test "$(report "$work/overdue")" = $'status=overdue\naffected_archives=1\nunknown_archives=0\ninventory_changed=false\nlast_expiry_utc=1970-01-02T00:00:00Z'
test -f "$overwritten/database.dump"

cp -R -- "$archive" "$work/corrupt/"
printf '%s\n' 'Synthetic checksum mismatch' >> "$work/corrupt/${archive##*/}/database.dump"
test "$(report "$work/corrupt")" = $'status=unknown\naffected_archives=0\nunknown_archives=1\ninventory_changed=false\nlast_expiry_utc=unknown'

if report "$work/archives" "$held_request" > "$work/output" 2> "$work/error"; then
  echo 'Reported archive expiry for a cancelled deletion.' >&2
  exit 1
fi
test ! -s "$work/output"
grep -Fq 'No completed deletion matches the supplied identifiers.' "$work/error"

expect_recovery_failure() {
  local message=$1
  shift
  : > "$work/recovery-docker.log"
  if PATH="$work/shims:$PATH" CROSSCLAUSE_FIXTURE_RESTORE_TRACE="$work/recovery-docker.log" \
    bash scripts/restore-database.sh "$archived_after_purge" "$@" > "$work/output" 2> "$work/error"; then
    echo 'Recovery accepted a missing deletion from an archive containing completed outcomes.' >&2
    return 1
  fi
  test ! -s "$work/output"
  grep -Fxq "$message" "$work/error" || { cat "$work/error" >&2; return 1; }
  grep -Eq '^volume rm [0-9a-f]{64}$' "$work/recovery-docker.log"
}

expect_recovery_failure 'The archive records completed deletions. Supply the independent deletion journal.' --no-deletion-journal
printf 'crossclause-retention-deletions-1\n' > "$work/empty.tsv"
expect_recovery_failure 'The deletion journal omits a completed deletion recorded in the archive.' --replay-deletions "$work/empty.tsv"
contract=$(run_sql "SELECT contract_id FROM crossclause.integrity_deletion_request
  WHERE organisation_id = '$organisation' AND request_id = '$request'")
printf 'crossclause-retention-deletions-1\nintegrity-run\t%s\t%s\t%s\t%s\n' \
  "$other_organisation" "$project" "$contract" "$run" > "$work/other-organisation.tsv"
expect_recovery_failure 'The deletion journal omits a completed deletion recorded in the archive.' \
  --replay-deletions "$work/other-organisation.tsv"

discussion_owner=$(run_sql "SELECT created_by FROM crossclause.contract
  WHERE (organisation_id, project_id, contract_id) = ('$organisation', '$project', '$contract')")
run_sql "
  INSERT INTO crossclause.project_retention_event (organisation_id, project_id, version, request_id,
    discussion_days, check_days, recorded_by, author_name)
  VALUES ('$organisation', '$project', 2, gen_random_uuid(), 1, 2, '$discussion_owner', 'Fixture owner');
  INSERT INTO crossclause.project_preservation_hold_event (organisation_id, project_id, version, request_id,
    active, reason, recorded_by, author_name)
  VALUES ('$organisation', '$project', 2, gen_random_uuid(), false, 'Fixture release', '$discussion_owner', 'Fixture owner');
  UPDATE crossclause.clause_note SET created_at = clock_timestamp() - interval '100 hours' WHERE organisation_id = '$organisation';
  UPDATE crossclause.clause_note_activity SET created_at = clock_timestamp() - interval '100 hours'
    WHERE organisation_id = '$organisation';" >/dev/null

request_discussion() {
  run_sql "SET crossclause.organisation_id = '$organisation'; SET crossclause.actor_id = '$discussion_owner';
    SET ROLE crossclause_app;
    INSERT INTO crossclause.discussion_deletion_request
      (organisation_id, project_id, contract_id, note_id, anchor_revision, policy_version, hold_version,
       activity_position, reaction_count, request_id, recorded_by, author_name)
    SELECT candidate.organisation_id, candidate.project_id, candidate.contract_id, candidate.note_id,
      candidate.anchor_revision, candidate.policy_version, candidate.hold_version, candidate.activity_position,
      candidate.reaction_count, gen_random_uuid(), actor.account_id, actor.display_name
    FROM crossclause.discussion_deletion_candidate AS candidate
    JOIN crossclause.account AS actor ON actor.account_id = '$discussion_owner'
    WHERE (candidate.project_id, candidate.contract_id, candidate.note_id) = ('$project', '$contract', '$1')
      AND candidate.review_at <= statement_timestamp()
    RETURNING request_id;"
}
purge_discussion() {
  PATH="$work/shims:$PATH" bash scripts/purge-discussion.sh "$work/journal" "$1" "$project" "$2" "${options[@]}"
}
expect_discussion_failure() {
  if purge_discussion "$1" "$2" > "$work/output" 2> "$work/error"; then
    echo 'Expected the discussion operator command to stop.' >&2
    return 1
  fi
  test ! -s "$work/output"
  grep -Fxq "$3" "$work/error" || { cat "$work/error" >&2; return 1; }
  test ! -e "$work/journal/.lock"
}
discussion_request=$(request_discussion "$run")
[[ "$discussion_request" =~ ^[a-f0-9-]{36}$ ]]
expect_discussion_failure "$other_organisation" "$discussion_request" 'No confirmed deletion request matches the supplied identifiers.'
discussion_operation=$(run_sql "SELECT operation_id FROM crossclause.discussion_deletion_request WHERE request_id = '$discussion_request'")
discussion_record="$work/journal/$discussion_operation.tsv"
CROSSCLAUSE_FIXTURE_SYNC_FAIL=1 expect_discussion_failure "$organisation" "$discussion_request" 'Could not upgrade the deletion journal durably.'
test "$(cat "$work/journal/.format")" = crossclause-retention-directory-1
test ! -e "$discussion_record"

test "$(run_sql "BEGIN;
  SET LOCAL crossclause.organisation_id = '$other_organisation';
  SET LOCAL crossclause.actor_id = '$discussion_owner';
  SELECT crossclause.complete_discussion_deletion('$organisation', '$project', '$discussion_request');
  SELECT current_setting('crossclause.organisation_id') = '$other_organisation'
    AND current_setting('crossclause.actor_id') = '$discussion_owner';
  ROLLBACK;")" = $'completed\nt'
test "$(run_sql 'SELECT count(*) FROM crossclause.discussion_deletion_outcome')" = 0

if docker exec "$source_db" psql -X -qAt -v ON_ERROR_STOP=1 -d crossclause -U crossclause_app \
  -c "SELECT crossclause.complete_discussion_deletion('$organisation', '$project', '$discussion_request')" > "$work/refused" 2>&1; then
  echo 'The application role could invoke the discussion operator command.' >&2
  exit 1
fi
grep -Fq 'permission denied for function complete_discussion_deletion' "$work/refused"
run_sql "CREATE TABLE public.purge_fixture_discussion_dependency (
  organisation_id uuid, project_id uuid, contract_id uuid, note_id uuid,
  FOREIGN KEY (organisation_id, project_id, contract_id, note_id) REFERENCES crossclause.clause_note);
  INSERT INTO public.purge_fixture_discussion_dependency VALUES ('$organisation', '$project', '$contract', '$run');" >/dev/null
expect_discussion_failure "$organisation" "$discussion_request" 'The deletion outcome is uncertain. Retry this request against the source database.'
test "$(cat "$work/journal/.format")" = crossclause-retention-directory-2
test "$(record_state "$discussion_record")" = pending
test "$(run_sql 'SELECT count(*) FROM crossclause.discussion_deletion_outcome')" = 0
test "$(run_sql "SELECT count(*) FROM crossclause.clause_reply_receipt WHERE organisation_id = '$organisation' AND note_id = '$run'")" = 1
run_sql 'DROP TABLE public.purge_fixture_discussion_dependency' >/dev/null

CROSSCLAUSE_FIXTURE_LOSE_RESULT=1 expect_discussion_failure "$organisation" "$discussion_request" \
  'The deletion outcome is uncertain. Retry this request against the source database.'
test "$(record_state "$discussion_record")" = pending
test "$(run_sql "SELECT decision FROM crossclause.discussion_deletion_outcome WHERE request_id = '$discussion_request'")" = completed
test "$(purge_discussion "$organisation" "$discussion_request")" = completed
test "$(purge_discussion "$organisation" "$discussion_request")" = completed
printf 'completed\tclause-discussion\t%s\t%s\t%s\t%s\n' "$organisation" "$project" "$contract" "$run" |
  cmp -s -- "$discussion_record" -
for table in clause_note clause_note_activity clause_note_reaction clause_reply_receipt; do
  test "$(run_sql "SELECT count(*) FROM crossclause.$table WHERE organisation_id = '$organisation' AND note_id = '$run'")" = 0
  test "$(run_sql "SELECT count(*) FROM crossclause.$table WHERE organisation_id = '$other_organisation' AND note_id = '$run'")" = 1
done
test "$(run_sql "SELECT count(*) FROM crossclause.discussion_deletion_request WHERE request_id = '$discussion_request'")" = 1
test "$(run_sql "SELECT count(*) FROM crossclause.contract_revision WHERE organisation_id = '$organisation' AND contract_id = '$contract'")" = 1
test "$(purge "$organisation" "$request")" = completed

wait_for_discussion_change() {
  local attempt
  for ((attempt = 0; attempt < 40; attempt++)); do
    if [[ $(run_sql "SELECT count(*) FROM pg_stat_activity
      WHERE application_name = 'crossclause-fixture-discussion-change' AND wait_event = 'PgSleep'") == 1 ]]; then return 0; fi
    sleep 0.05
  done
  return 1
}

reaction_request=$(request_discussion "$retry")
[[ "$reaction_request" =~ ^[a-f0-9-]{36}$ ]]
run_sql "BEGIN; SET LOCAL application_name = 'crossclause-fixture-discussion-change';
  DELETE FROM crossclause.clause_note_reaction
  WHERE (organisation_id, project_id, contract_id, note_id) = ('$organisation', '$project', '$contract', '$retry');
  SELECT pg_sleep(2); COMMIT;" > "$work/reaction.log" &
changing_discussion=$!
wait_for_discussion_change
test "$(purge_discussion "$organisation" "$reaction_request")" = cancelled
wait "$changing_discussion"

activity_request=$(request_discussion "$retry")
[[ "$activity_request" =~ ^[a-f0-9-]{36}$ ]]
run_sql "BEGIN; SET LOCAL application_name = 'crossclause-fixture-discussion-change';
  INSERT INTO crossclause.clause_note_activity (organisation_id, project_id, contract_id, note_id, activity_id,
    position, kind, body, applied, author_id, author_name)
  VALUES ('$organisation', '$project', '$contract', '$retry', gen_random_uuid(), 2, 'reply',
    'Concurrent fictional reply', true, '$discussion_owner', 'Fixture owner');
  SELECT pg_sleep(2); COMMIT;" > "$work/activity.log" &
changing_discussion=$!
wait_for_discussion_change
test "$(purge_discussion "$organisation" "$activity_request")" = cancelled
wait "$changing_discussion"
test "$(run_sql "SELECT count(*) FROM crossclause.clause_note_activity
  WHERE organisation_id = '$organisation' AND note_id = '$retry'")" = 2

run_sql "UPDATE crossclause.clause_note_activity SET created_at = clock_timestamp() - interval '100 hours'
  WHERE organisation_id = '$organisation' AND note_id = '$retry';" >/dev/null
discussion_hold_request=$(request_discussion "$retry")
[[ "$discussion_hold_request" =~ ^[a-f0-9-]{36}$ ]]
run_sql "INSERT INTO crossclause.project_preservation_hold_event (organisation_id, project_id, version, request_id,
  active, reason, recorded_by, author_name)
  VALUES ('$organisation', '$project', 3, gen_random_uuid(), true, 'Fixture hold', '$discussion_owner', 'Fixture owner');" >/dev/null
test "$(purge_discussion "$organisation" "$discussion_hold_request")" = cancelled
test "$(run_sql "SELECT count(*) FROM crossclause.clause_note WHERE organisation_id = '$organisation' AND note_id = '$retry'")" = 1

report_discussion() {
  PATH="$work/shims:$PATH" bash scripts/report-discussion-backup-expiry.sh "$1" "$organisation" "$project" \
    "${2:-$discussion_request}" "${@:3}" "${options[@]}"
}
discussion_expiry=$(sed -n 's/^expires_unix=//p' "$archived_after_purge/retention-info.txt")
discussion_expiry_utc=$(node -e 'console.log(new Date(Number(process.argv[1]) * 1000).toISOString().replace(".000Z", "Z"))' "$discussion_expiry")
expected_discussion=$'status=scheduled\naffected_archives=3\nunknown_archives=0\ninventory_changed=false\nlast_expiry_utc='"$discussion_expiry_utc"
test "$(report_discussion "$work/archives")" = "$expected_discussion"
test "$(report_discussion "$work/legacy")" = $'status=unknown\naffected_archives=1\nunknown_archives=1\ninventory_changed=false\nlast_expiry_utc=unknown'
test "$(report_discussion "$work/overdue")" = $'status=overdue\naffected_archives=1\nunknown_archives=0\ninventory_changed=false\nlast_expiry_utc=1970-01-02T00:00:00Z'

mkdir "$work/after-discussion" "$work/replaced"
replacement=$(CROSSCLAUSE_BACKUP_RETENTION_DAYS=90 bash scripts/backup-database.sh "$work/after-discussion" "${options[@]}")
# The after-deletion archive still contains the other organisation's discussion with the same identifiers.
test "$(report_discussion "$work/after-discussion")" = "$none"
cp -R -- "$archive" "$work/replaced/"
changed_archive="$work/replaced/$(basename -- "$archive")"
test "$(CROSSCLAUSE_FIXTURE_CHANGE_ARCHIVE="$changed_archive" CROSSCLAUSE_FIXTURE_REPLACEMENT_ARCHIVE="$replacement" \
  report_discussion "$work/replaced")" = $'status=unknown\naffected_archives=0\nunknown_archives=1\ninventory_changed=false\nlast_expiry_utc=unknown'

test "$(run_sql 'SELECT count(*) FROM crossclause.discussion_backup_expiry_report')" = 0
test "$(report_discussion "$work/archives" "$discussion_request" --publish)" = "$expected_discussion"$'\npublication=published'
discussion_report="SELECT state || ':' || affected_archives || ':' || extract(epoch FROM last_expiry_at)::bigint
  FROM crossclause.discussion_backup_expiry_report WHERE organisation_id = '$organisation' AND request_id = '$discussion_request'"
test "$(run_sql "$discussion_report")" = "dated:3:$discussion_expiry"
run_sql "UPDATE crossclause.discussion_backup_expiry_report SET inspected_at = clock_timestamp() + interval '1 minute'
  WHERE organisation_id = '$organisation' AND request_id = '$discussion_request'" >/dev/null
test "$(report_discussion "$work/after-discussion" "$discussion_request" --publish)" = "$none"$'\npublication=superseded'
test "$(run_sql "$discussion_report")" = "dated:3:$discussion_expiry"

report_as_owner="SET crossclause.organisation_id = '$organisation'; SET crossclause.actor_id = '$discussion_owner'; SET ROLE crossclause_app;"
test "$(run_sql "$report_as_owner $discussion_report")" = "dated:3:$discussion_expiry"
other_account=$(run_sql "SELECT account_id FROM crossclause.membership WHERE organisation_id = '$other_organisation'")
test -z "$(run_sql "SET crossclause.organisation_id = '$organisation'; SET crossclause.actor_id = '$other_account';
  SET ROLE crossclause_app; $discussion_report")"
if run_sql "$report_as_owner UPDATE crossclause.discussion_backup_expiry_report SET inspected_at = now()
  WHERE request_id = '$discussion_request'" > "$work/output" 2> "$work/error"; then
  echo 'The application role rewrote a discussion expiry report.' >&2
  exit 1
fi
grep -Fq 'permission denied' "$work/error"

if report_discussion "$work/archives" "$discussion_hold_request" --publish > "$work/output" 2> "$work/error"; then
  echo 'Reported archive expiry for a cancelled discussion deletion.' >&2
  exit 1
fi
test ! -s "$work/output"
grep -Fxq 'No completed deletion matches the supplied identifiers.' "$work/error"

recovered_volume=$(bash scripts/restore-database.sh "$archived_after_purge" --replay-deletions "$work/journal" 2> "$work/restored")
[[ "$recovered_volume" =~ ^[0-9a-f]{64}$ ]]
grep -Fxq 'Removed 0 integrity runs while replaying confirmed deletions.' "$work/restored"
docker volume rm "$recovered_volume" >/dev/null
recovered_volume=

recovered_volume=$(bash scripts/restore-database.sh "$archive" --replay-deletions "$work/journal" 2> "$work/restored")
grep -Fxq 'Removed 1 integrity runs while replaying confirmed deletions.' "$work/restored"
grep -Fxq 'Discussion removals during replay totalled 1.' "$work/restored"
test ! -e "$work/journal/.lock"
image=$("${compose[@]}" config --images db)
recovered_db=$(docker create --network none \
  --mount "type=volume,source=$recovered_volume,target=/var/lib/postgresql" "$image")
docker start "$recovered_db" >/dev/null
for ((attempt = 0; attempt < 50; attempt++)); do
  if docker exec "$recovered_db" pg_isready -h 127.0.0.1 -U postgres -d crossclause >/dev/null 2>&1; then break; fi
  sleep 0.25
done
[[ $attempt -lt 50 ]]
test "$(docker exec "$recovered_db" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.integrity_run
  WHERE organisation_id = '$organisation' AND run_id = '$run'")" = 0
test "$(docker exec "$recovered_db" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.integrity_run
  WHERE (organisation_id = '$organisation' AND run_id = '$retry' AND retry_of IS NULL)
    OR (organisation_id = '$other_organisation' AND run_id = '$run')")" = 2

test "$(docker exec "$recovered_db" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.clause_note
  WHERE organisation_id = '$organisation' AND note_id = '$run'")" = 0
test "$(docker exec "$recovered_db" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.clause_note
  WHERE (organisation_id = '$organisation' AND note_id = '$retry')
    OR (organisation_id = '$other_organisation' AND note_id = '$run')")" = 2

docker rm --force "$recovered_db" >/dev/null
recovered_db=
docker volume rm "$recovered_volume" >/dev/null
recovered_volume=

project_sibling=30000000-0000-4000-8000-000000000034
shared_client=50000000-0000-4000-8000-000000000077
private_conversation=50000000-0000-4000-8000-000000000078
run_sql "INSERT INTO crossclause.project (organisation_id, project_id, name, created_by)
  VALUES ('$organisation', '$project_sibling', 'Sibling fixture project', '$discussion_owner');
  INSERT INTO crossclause.organisation_client (organisation_id, client_id, name, created_by)
  VALUES ('$organisation', '$shared_client', 'Shared fixture client', '$discussion_owner');
  INSERT INTO crossclause.project_client (organisation_id, project_id, client_id, linked_by)
  VALUES ('$organisation', '$project', '$shared_client', '$discussion_owner'),
    ('$organisation', '$project_sibling', '$shared_client', '$discussion_owner');
  INSERT INTO crossclause.document_conversation (organisation_id, project_id, contract_id, actor_id, conversation_id, name)
  VALUES ('$organisation', '$project', '$contract', '$discussion_owner', '$private_conversation', 'Private fixture');
  INSERT INTO crossclause.document_conversation_turn (organisation_id, project_id, contract_id, actor_id,
    conversation_id, request_id, revision, question, answer, passages)
  VALUES ('$organisation', '$project', '$contract', '$discussion_owner', '$private_conversation', gen_random_uuid(),
    1, 'Fictional private question', 'Fictional private answer', '[]');" >/dev/null
run_sql "WITH assignments AS (
  INSERT INTO crossclause.integrity_finding_assignment
    (organisation_id, project_id, contract_id, revision, rules_version, finding, assignment_id,
      assignee_id, assignee_name, recorded_by, author_name)
  VALUES ('$organisation', '$project', '$contract', 1, 2, 'fictional-finding', gen_random_uuid(),
      '$discussion_owner', 'Fixture owner', '$discussion_owner', 'Fixture owner'),
    ('$other_organisation', '$project', '$contract', 1, 2, 'fictional-finding', gen_random_uuid(),
      '$other_account', 'Other fixture owner', '$other_account', 'Other fixture owner')
  RETURNING organisation_id, project_id, contract_id, notification_id, assignee_id
)
INSERT INTO crossclause.integrity_assignment_receipt (organisation_id, project_id, contract_id, notification_id, recipient_id)
SELECT organisation_id, project_id, contract_id, notification_id, assignee_id FROM assignments;" >/dev/null
run_sql "INSERT INTO crossclause.clause_rationale
  (organisation_id, project_id, contract_id, clause_id, revision, entry_id, outcome, reason, sources, author_id, author_name)
SELECT organisation_id, project_id, contract_id, 'fixture', revision, gen_random_uuid(), 'keep',
  'Fictional contract rationale', '[]', created_by, 'Fixture author'
FROM crossclause.contract_revision
WHERE organisation_id IN ('$organisation', '$other_organisation')
  AND (project_id, contract_id, revision) = ('$project', '$contract', 1);" >/dev/null
test "$(run_sql "SELECT count(*) FROM crossclause.clause_rationale
  WHERE organisation_id IN ('$organisation', '$other_organisation') AND (project_id, contract_id) = ('$project', '$contract')")" = 2
run_sql "INSERT INTO crossclause.clause_change_proposal
  (organisation_id, project_id, contract_id, proposal_id, proposal_number, clause_id, base_revision,
    range_start, range_end, original_text, replacement_text, reason, expected_effect, sources, author_id, author_name)
SELECT organisation_id, project_id, contract_id, gen_random_uuid(), number, 'fixture', revision,
  1, 7, 'Agreed', 'Updated', 'Fictional proposal reason', 'Fictional expected effect', '[]', created_by, 'Fixture author'
FROM crossclause.contract_revision CROSS JOIN generate_series(1, 2) AS sequence(number)
WHERE organisation_id IN ('$organisation', '$other_organisation')
  AND (project_id, contract_id, revision) = ('$project', '$contract', 1);" >/dev/null
test "$(run_sql "SELECT count(*) FROM crossclause.clause_change_proposal
  WHERE organisation_id IN ('$organisation', '$other_organisation') AND (project_id, contract_id) = ('$project', '$contract')")" = 4
run_sql "INSERT INTO crossclause.clause_proposal_decision
  (organisation_id, project_id, contract_id, batch_id, proposal_id, reviewed_revision, status, reason, successor_id, author_id, author_name)
SELECT original.organisation_id, original.project_id, original.contract_id, gen_random_uuid(), original.proposal_id,
  original.base_revision, 'superseded', 'Fictional replacement', successor.proposal_id, original.author_id, original.author_name
FROM crossclause.clause_change_proposal AS original
JOIN crossclause.clause_change_proposal AS successor USING (organisation_id, project_id, contract_id)
WHERE original.organisation_id IN ('$organisation', '$other_organisation')
  AND (original.project_id, original.contract_id, original.proposal_number, successor.proposal_number) = ('$project', '$contract', 1, 2);" >/dev/null
test "$(run_sql "SELECT count(*) FROM crossclause.clause_proposal_decision
  WHERE organisation_id IN ('$organisation', '$other_organisation') AND (project_id, contract_id) = ('$project', '$contract')")" = 2

node_image=$(sed -n 's/^FROM \([^ ]*\) AS tools$/\1/p' Dockerfile)
test -n "$node_image"
check_project_search() {
  local database=$1 phase=$2
  PGPASSWORD=$3 docker run --rm --network "container:$database" \
    --env PGHOST=127.0.0.1 --env PGDATABASE=crossclause --env PGUSER=crossclause_app --env PGPASSWORD \
    --mount "type=bind,source=$root/node_modules,target=/workspace/node_modules,readonly" \
    --mount "type=bind,source=$root/package.json,target=/workspace/package.json,readonly" \
    --mount "type=bind,source=$root/src,target=/workspace/src,readonly" \
    --mount "type=bind,source=$root/tests/requirements/OPS-005,target=/workspace/tests/requirements/OPS-005,readonly" \
    --workdir /workspace "$node_image" node tests/requirements/OPS-005/project-deletion-search.mjs \
    "$phase" "$project" "$contract" "$organisation" "$discussion_owner" "$other_organisation" "$other_account"
}
# Restore the other fixture's owner role after the earlier owner-revocation scenario.
run_sql "UPDATE crossclause.membership SET permission_role = 'owner'
  WHERE organisation_id = '$other_organisation' AND account_id = '$other_account';" >/dev/null
check_project_search "$source_db" seed crossclause-adapter-fixture

mkdir "$work/project-before" "$work/project-after" "$work/incomplete-project-journal"
run_sql "ALTER ROLE postgres IN DATABASE crossclause SET TimeZone TO 'Asia/Kolkata';" >/dev/null
active_archive=$(CROSSCLAUSE_BACKUP_RETENTION_DAYS=7 bash scripts/backup-database.sh "$work/project-before" "${options[@]}")
run_sql "ALTER ROLE postgres IN DATABASE crossclause RESET TimeZone;" >/dev/null
project_created=$(run_sql "SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')
  FROM crossclause.project WHERE (organisation_id, project_id) = ('$organisation', '$project')")

run_sql "UPDATE crossclause.project SET archived_at = now() - interval '100 hours', settings_version = settings_version + 1
  WHERE (organisation_id, project_id) = ('$organisation', '$project');
  INSERT INTO crossclause.project_retention_event (organisation_id, project_id, version, request_id, archive_days, check_days,
    recorded_by, author_name)
  VALUES ('$organisation', '$project', 3, gen_random_uuid(), 1, 2, '$discussion_owner', 'Account A');
  INSERT INTO crossclause.project_preservation_hold_event (organisation_id, project_id, version, request_id,
    active, reason, recorded_by, author_name)
  VALUES ('$organisation', '$project', 4, gen_random_uuid(), false, 'Fixture hold released', '$discussion_owner', 'Account A');" >/dev/null
check_project_search "$source_db" archived crossclause-adapter-fixture

request_project() {
  run_sql "$report_as_owner INSERT INTO crossclause.project_deletion_request
    (organisation_id, project_id, settings_version, archived_at, policy_version, hold_version,
     inventory, request_id, recorded_by, author_name)
  SELECT organisation_id, project_id, settings_version, archived_at, policy_version, hold_version,
         inventory, gen_random_uuid(), '$discussion_owner', 'Account A'
  FROM crossclause.project_deletion_review WHERE (organisation_id, project_id) = ('$organisation', '$project')
  RETURNING request_id;"
}
purge_project() {
  PATH="$work/shims:$PATH" bash scripts/purge-project.sh "$work/journal" "$1" "$project" "$2" "${options[@]}"
}

stale_project_request=$(request_project)
[[ "$stale_project_request" =~ ^[0-9a-f-]{36}$ ]]
run_sql "INSERT INTO crossclause.document_export_event
  (organisation_id, project_id, contract_id, snapshot_id, revision, actor_id, request_id)
  SELECT organisation_id, project_id, contract_id, snapshot_id, revision, '$discussion_owner', gen_random_uuid()
  FROM crossclause.contract_snapshot WHERE (organisation_id, project_id) = ('$organisation', '$project');" >/dev/null
test "$(purge_project "$organisation" "$stale_project_request")" = cancelled
test "$(run_sql "SELECT count(*) FROM crossclause.project WHERE organisation_id = '$organisation' AND project_id = '$project'")" = 1
project_request=$(request_project)
[[ "$project_request" =~ ^[0-9a-f-]{36}$ ]]
test "$(run_sql "SELECT bool_or(has_function_privilege('crossclause_app', function, 'EXECUTE')) FROM
  unnest(ARRAY['crossclause.register_project_deletion(uuid,uuid,uuid)',
    'crossclause.complete_project_deletion(uuid,uuid,uuid)', 'crossclause.purge_project_data(uuid,uuid,timestamptz)']) AS function")" = f
test "$(cat "$work/journal/.format")" = crossclause-retention-directory-3

expect_project_failure() {
  if purge_project "$1" "$project_request" > "$work/output" 2> "$work/error"; then
    echo "Expected the project deletion command to stop." >&2
    return 1
  fi
  test ! -s "$work/output"
  grep -Fxq "$2" "$work/error" || { cat "$work/error" >&2; return 1; }
  test ! -e "$work/journal/.lock"
}
expect_project_failure "$other_organisation" 'No confirmed deletion request matches the supplied identifiers.'
run_sql "CREATE TABLE crossclause.fixture_unclassified_project_data (organisation_id uuid, project_id uuid);
  INSERT INTO crossclause.fixture_unclassified_project_data VALUES ('$organisation', '$project');" >/dev/null
expect_project_failure "$organisation" 'The deletion outcome is uncertain. Retry this request against the source database.'
project_operation=$(run_sql "SELECT operation_id FROM crossclause.project_deletion_operation WHERE request_id = '$project_request'")
[[ "$project_operation" =~ ^[0-9a-f-]{36}$ ]]
project_record="$work/journal/$project_operation.tsv"
test "$(record_state "$project_record")" = pending
test "$(run_sql "SELECT count(*) FROM crossclause.document_conversation_turn WHERE organisation_id = '$organisation'")" = 1
test -z "$(run_sql "SELECT decision FROM crossclause.project_deletion_operation WHERE request_id = '$project_request'")"
run_sql 'DROP TABLE crossclause.fixture_unclassified_project_data' >/dev/null

CROSSCLAUSE_FIXTURE_LOSE_RESULT=1 expect_project_failure "$organisation" \
  'The deletion outcome is uncertain. Retry this request against the source database.'
test "$(record_state "$project_record")" = pending
test "$(run_sql "SELECT decision FROM crossclause.project_deletion_operation WHERE request_id = '$project_request'")" = completed
if bash scripts/restore-database.sh "$active_archive" --replay-deletions "$work/journal" > "$work/output" 2> "$work/error"; then
  echo 'Recovery accepted a pending project deletion.' >&2
  exit 1
fi
grep -Fq 'The deletion journal contains a pending operation.' "$work/error"
test "$(purge_project "$organisation" "$project_request")" = completed
test "$(purge_project "$organisation" "$project_request")" = completed
printf 'completed\tarchived-project\t%s\t%s\t%s\n' "$organisation" "$project" "$project_created" | cmp -s -- "$project_record" -
test "$(run_sql "SELECT count(*) FROM crossclause.project_deletion_request WHERE request_id = '$project_request'")" = 1
test "$(purge "$organisation" "$request")" = completed
test "$(purge_discussion "$organisation" "$discussion_request")" = completed

check_removed_project() {
  local database=$1 table
  for table in project contract contract_revision contract_snapshot clause_change_proposal clause_proposal_decision clause_note \
      clause_note_activity clause_note_reaction clause_rationale \
      document_conversation document_conversation_turn document_export_event integrity_run integrity_assignment_receipt \
      integrity_finding_assignment contract_clause_search project_client; do
    test "$(docker exec "$database" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.$table
      WHERE organisation_id = '$organisation' AND project_id = '$project'")" = 0
  done
  test "$(docker exec "$database" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.project
    WHERE (organisation_id, project_id) IN (('$other_organisation', '$project'), ('$organisation', '$project_sibling'))")" = 2
  test "$(docker exec "$database" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.clause_change_proposal
    WHERE (organisation_id, project_id) = ('$other_organisation', '$project')")" = 2
  test "$(docker exec "$database" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.clause_proposal_decision
    WHERE (organisation_id, project_id) = ('$other_organisation', '$project')")" = 1
  test "$(docker exec "$database" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.clause_rationale
    WHERE (organisation_id, project_id) = ('$other_organisation', '$project')")" = 1
  test "$(docker exec "$database" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.integrity_assignment_receipt
    WHERE (organisation_id, project_id) = ('$other_organisation', '$project')")" = 1
  test "$(docker exec "$database" "${psql[@]}" -qAt -c "SELECT count(*) FROM crossclause.organisation_client AS client
    JOIN crossclause.project_client AS link USING (organisation_id, client_id)
    WHERE (organisation_id, project_id, client_id) = ('$organisation', '$project_sibling', '$shared_client')")" = 1
}
check_removed_project "$source_db"
check_project_search "$source_db" purged crossclause-adapter-fixture

after_project=$(bash scripts/backup-database.sh "$work/project-after" "${options[@]}")
cp -- "$work/journal/.format" "$work/journal/"*.tsv "$work/incomplete-project-journal/"
rm -- "$work/incomplete-project-journal/${project_record##*/}"
if bash scripts/restore-database.sh "$after_project" --replay-deletions "$work/incomplete-project-journal" \
   > "$work/output" 2> "$work/error"; then
  echo 'Recovery accepted a journal missing its completed project deletion.' >&2
  exit 1
fi
test ! -s "$work/output"
grep -Fxq 'The deletion journal omits a completed deletion recorded in the archive.' "$work/error"

cp -- "$project_record" "$work/journal/80000000-0000-4000-8000-000000000097.tsv"
printf 'completed\tarchived-project\t%s\t%s\t2000-02-31T12:00:00.123456Z\n' "$other_organisation" "$project" \
  > "$work/journal/80000000-0000-4000-8000-000000000098.tsv"
if PATH="$work/shims:$PATH" CROSSCLAUSE_FIXTURE_RESTORE_TRACE="$work/project-restore-docker.log" \
  bash scripts/restore-database.sh "$active_archive" --replay-deletions "$work/journal" > "$work/output" 2> "$work/error"; then
  echo 'Recovery accepted an invalid project creation time.' >&2
  exit 1
fi
test ! -e "$work/project-restore-docker.log"
grep -Fxq 'The deletion journal directory format or records are invalid.' "$work/error"
printf 'completed\tarchived-project\t%s\t%s\t2000-02-29T12:00:00.123456Z\n' "$other_organisation" "$project" \
  > "$work/journal/80000000-0000-4000-8000-000000000098.tsv"
recovered_volume=$(bash scripts/restore-database.sh "$active_archive" --replay-deletions "$work/journal" 2> "$work/restored")
grep -Fxq 'Project removals during replay totalled 1.' "$work/restored"
recovered_db=$(docker create --network none \
  --mount "type=volume,source=$recovered_volume,target=/var/lib/postgresql" "$image")
docker start "$recovered_db" >/dev/null
for ((attempt = 0; attempt < 50; attempt++)); do
  if docker exec "$recovered_db" pg_isready -h 127.0.0.1 -U postgres -d crossclause >/dev/null 2>&1; then break; fi
  sleep 0.25
done
[[ $attempt -lt 50 ]]
check_removed_project "$recovered_db"
check_project_search "$recovered_db" restored "$CROSSCLAUSE_APP_PASSWORD"

report_project() {
  bash scripts/report-project-backup-expiry.sh "$1" "$organisation" "$project" "${2:-$project_request}" "${@:3}" "${options[@]}"
}
if report_project "$work/project-before" "$stale_project_request" > "$work/output" 2> "$work/error"; then
  echo 'Reported archive expiry for a cancelled project deletion.' >&2
  exit 1
fi
test ! -s "$work/output"
grep -Fxq 'No completed deletion matches the supplied identifiers.' "$work/error"
test "$(report_project "$work/project-after")" = "$none"

mkdir "$work/project-combined" "$work/project-uncertain" "$work/project-replacement"
run_sql "INSERT INTO crossclause.project (organisation_id, project_id, name, created_by, created_at)
  SELECT organisation_id, project_id, 'Replacement project fixture', '$discussion_owner',
    source_created_at + interval '1 microsecond'
  FROM crossclause.project_deletion_operation WHERE request_id = '$project_request';" >/dev/null
replacement_project=$(CROSSCLAUSE_BACKUP_RETENTION_DAYS=45 bash scripts/backup-database.sh "$work/project-replacement" "${options[@]}")
test "$(report_project "$work/project-replacement")" = "$none"
cp -R -- "$active_archive" "$work/project-combined/original"
cp -R -- "$replacement_project" "$work/project-combined/replacement"
cp -R -- "$active_archive" "$work/project-uncertain/original"
rm -- "$work/project-uncertain/original/retention-info.txt" "$work/project-uncertain/original/RETENTION-SHA256SUMS"
test "$(report_project "$work/project-uncertain")" = $'status=unknown\naffected_archives=1\nunknown_archives=1\ninventory_changed=false\nlast_expiry_utc=unknown'

project_expiry=$(sed -n 's/^expires_unix=//p' "$active_archive/retention-info.txt")
project_expiry_utc=$(node -e 'console.log(new Date(Number(process.argv[1]) * 1000).toISOString().replace(".000Z", "Z"))' "$project_expiry")
expected_project=$'status=scheduled\naffected_archives=1\nunknown_archives=0\ninventory_changed=false\nlast_expiry_utc='"$project_expiry_utc"
test "$(report_project "$work/project-combined" "$project_request" --publish)" = "$expected_project"$'\npublication=published'
project_report="SELECT state || ':' || affected_archives || ':' || extract(epoch FROM last_expiry_at)::bigint
  FROM crossclause.project_backup_expiry_report WHERE (organisation_id, project_id, request_id) =
    ('$organisation', '$project', '$project_request')"
test "$(run_sql "$report_as_owner $project_report")" = "dated:1:$project_expiry"
test -z "$(run_sql "SET crossclause.organisation_id = '$other_organisation'; SET crossclause.actor_id = '$other_account';
  SET ROLE crossclause_app; $project_report")"
test "$(run_sql "SELECT has_table_privilege('crossclause_app', 'crossclause.project_backup_expiry_report', 'UPDATE')")" = f
run_sql "UPDATE crossclause.project_backup_expiry_report SET inspected_at = clock_timestamp() + interval '1 minute'
  WHERE request_id = '$project_request';" >/dev/null
test "$(report_project "$work/project-replacement" "$project_request" --publish)" = "$none"$'\npublication=superseded'
test "$(run_sql "$project_report")" = "dated:1:$project_expiry"
