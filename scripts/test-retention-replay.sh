#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
work=$(mktemp -d)
source_db=
restored_db=
volume=

release_recovery() {
  if [[ -n "$restored_db" ]]; then
    docker stop --time 2 "$restored_db" >/dev/null || return 1
    docker rm "$restored_db" >/dev/null || return 1
    restored_db=
  fi
  if [[ "$volume" =~ ^[0-9a-f]{64}$ ]]; then
    docker volume rm "$volume" >/dev/null || return 1
    volume=
  fi
}

cleanup() {
  local result=$?
  release_recovery || result=1
  if [[ -n "$source_db" ]]; then docker stop --time 2 "$source_db" >/dev/null || result=1; fi
  rm -r -- "$work" || result=1
  exit "$result"
}
trap cleanup EXIT

image=$(CROSSCLAUSE_IMAGE=unused CROSSCLAUSE_ORIGIN=https://localhost \
  docker compose --env-file /dev/null --file compose.yaml config --images db)
psql=(psql -X --no-password -v ON_ERROR_STOP=1 -d crossclause -U postgres)

wait_for_database() {
  local attempt
  for ((attempt = 0; attempt < 50; attempt++)); do
    if docker exec "$1" pg_isready -h 127.0.0.1 -U postgres -d crossclause >/dev/null 2>&1; then return 0; fi
    sleep 0.25
  done
  return 1
}

source_db=$(docker run --detach --rm --network none \
  --env POSTGRES_DB=crossclause --env POSTGRES_PASSWORD=crossclause-synthetic-retention \
  --mount "type=bind,source=$root/db,target=/crossclause-db,readonly" "$image")
wait_for_database "$source_db"
docker exec "$source_db" "${psql[@]}" -f /crossclause-db/test/roles.sql >/dev/null
docker exec "$source_db" psql -X -v ON_ERROR_STOP=1 -d crossclause -U crossclause_migrator \
  -f /crossclause-db/migrate.sql >/dev/null
docker exec "$source_db" "${psql[@]}" -f /crossclause-db/test/seed.sql \
  -f /crossclause-db/test/retention-integrity-replay.sql >/dev/null

make_archive() {
  local database=$1 archive=$2
  mkdir -- "$archive"
  docker exec "$database" pg_dump --no-password --format=custom --dbname=crossclause --username=postgres \
    > "$archive/database.dump"
  printf 'format=crossclause-postgresql-1\ncreated_utc=%s\napplication_version=%s\n' \
    "$(date -u '+%Y%m%dT%H%M%SZ')" "$(cat version.txt)" > "$archive/backup-info.txt"
  (cd -- "$archive" && sha256sum database.dump backup-info.txt > SHA256SUMS)
}

make_archive "$source_db" "$work/before"
for setting in CROSSCLAUSE_DB_ADMIN_PASSWORD CROSSCLAUSE_MIGRATOR_PASSWORD CROSSCLAUSE_AUTH_PASSWORD CROSSCLAUSE_APP_PASSWORD; do
  value=$(openssl rand -hex 32)
  export "$setting=$value"
done
unset value

organisation=20000000-0000-4000-8000-000000000001
project=30000000-0000-4000-8000-000000000033
contract=40000000-0000-4000-8000-000000000044
erased=60000000-0000-4000-8000-00000000006a
queued=60000000-0000-4000-8000-000000000063
retry=60000000-0000-4000-8000-000000000062
{
  printf 'crossclause-retention-deletions-1\n'
  for id in "$erased" "$queued"; do
    printf 'integrity-run\t%s\t%s\t%s\t%s\n' "$organisation" "$project" "$contract" "$id"
  done
  printf 'integrity-run\t%s\t%s\t%s\t%s\r\n' "$organisation" "$project" "$contract" "$(printf '%s' "$erased" | tr '[:lower:]' '[:upper:]')"
} > "$work/confirmed.tsv"

expect_failure() {
  if bash scripts/restore-database.sh "$1" --replay-deletions "$2" > "$work/denied-volume" 2> "$work/denied-log"; then
    echo "An invalid deletion replay returned a volume." >&2
    return 1
  fi
  test ! -s "$work/denied-volume"
  if ! grep -Fxq "$3" "$work/denied-log"; then
    cat "$work/denied-log" >&2
    return 1
  fi
}

printf 'crossclause-retention-deletions-1\nintegrity-run\twrong-format\n' > "$work/malformed.tsv"
mkdir -- "$work/deny-docker"
cat > "$work/deny-docker/docker" <<'STUB'
#!/usr/bin/env bash
touch "$CROSSCLAUSE_REPLAY_UNEXPECTED_DOCKER"
exit 1
STUB
chmod 700 "$work/deny-docker/docker"
PATH="$work/deny-docker:$PATH" CROSSCLAUSE_REPLAY_UNEXPECTED_DOCKER="$work/unexpected-docker" \
  expect_failure "$work/before" "$work/malformed.tsv" 'The deletion journal format or entries are invalid.'
test ! -e "$work/unexpected-docker"

journal="$work/journal"
first_operation=70000000-0000-4000-8000-000000000001
second_operation=70000000-0000-4000-8000-000000000002
third_operation=70000000-0000-4000-8000-000000000003
mkdir "$journal"
printf '%s\n' 'crossclause-retention-directory-1' > "$journal/.format"
record() {
  printf '%s\tintegrity-run\t%s\t%s\t%s\t%s\n' "$1" "$organisation" "$project" "$contract" "$2"
}
record completed "$erased" > "$journal/$first_operation.tsv"
record completed "$queued" > "$journal/$second_operation.tsv"
record pending "$retry" > "$journal/$third_operation.tsv"

expect_early_failure() {
  PATH="$work/deny-docker:$PATH" CROSSCLAUSE_REPLAY_UNEXPECTED_DOCKER="$work/unexpected-docker" \
    expect_failure "$work/before" "$journal" "$1"
  test ! -e "$work/unexpected-docker"
}

expect_early_failure 'The deletion journal contains a pending operation. Reconcile it before recovery.'
test ! -e "$journal/.lock"
record cancelled "$retry" > "$journal/$third_operation.tsv"

mkdir "$journal/.lock"
expect_early_failure 'Could not lock the deletion journal directory.'
test -d "$journal/.lock"
rmdir "$journal/.lock"

printf '\n' >> "$journal/$third_operation.tsv"
expect_early_failure 'The deletion journal directory format or records are invalid.'
test ! -e "$journal/.lock"
record cancelled "$retry" > "$journal/$third_operation.tsv"
ln -s -- "$journal/$third_operation.tsv" "$journal/70000000-0000-4000-8000-000000000004.tsv"
expect_early_failure 'The deletion journal directory format or records are invalid.'
test ! -e "$journal/.lock"
rm -- "$journal/70000000-0000-4000-8000-000000000004.tsv"

mkdir "$work/check-lock"
cat > "$work/check-lock/docker" <<'STUB'
#!/usr/bin/env bash
[[ -d "$CROSSCLAUSE_REPLAY_EXPECTED_LOCK" ]] || exit 1
exec "$CROSSCLAUSE_REAL_DOCKER" "$@"
STUB
chmod 700 "$work/check-lock/docker"

start_recovery() {
  local input=$2
  local runner=(bash)
  if [[ -d "$input" ]]; then
    runner=(env "PATH=$work/check-lock:$PATH" "CROSSCLAUSE_REAL_DOCKER=$(command -v docker)"
      "CROSSCLAUSE_REPLAY_EXPECTED_LOCK=$input/.lock" bash)
  fi
  if ! volume=$("${runner[@]}" scripts/restore-database.sh "$1" --replay-deletions "$input" 2> "$work/restore-log"); then
    cat "$work/restore-log" >&2
    return 1
  fi
  test ! -e "$journal/.lock"
  [[ "$volume" =~ ^[0-9a-f]{64}$ ]]
  restored_db=$(docker create --network none \
    --mount "type=volume,source=$volume,target=/var/lib/postgresql" "$image")
  docker start "$restored_db" >/dev/null
  wait_for_database "$restored_db"
}

run_sql() {
  docker exec "$1" "${psql[@]}" -Atq -c "$2"
}

start_recovery "$work/before" "$journal"
grep -Fxq 'Removed 2 integrity runs while replaying confirmed deletions.' "$work/restore-log"
test "$(run_sql "$restored_db" "SELECT count(*) FROM crossclause.integrity_run WHERE organisation_id = '$organisation'")" = 1
test "$(run_sql "$restored_db" "SELECT count(*) FROM crossclause.integrity_run WHERE organisation_id <> '$organisation' AND run_id IN ('$erased', '$queued')")" = 2
test "$(run_sql "$restored_db" "SELECT count(*) FROM crossclause.integrity_run WHERE organisation_id = '$organisation' AND retry_of IS NULL AND result->>'fixture' = 'retry'")" = 1
test "$(run_sql "$restored_db" "SELECT count(*) FROM crossclause.integrity_run WHERE organisation_id <> '$organisation' AND retry_of = '$erased'")" = 1
test "$(run_sql "$restored_db" "SELECT count(*) FROM crossclause.integrity_run_receipt WHERE organisation_id = '$organisation'")" = 1
test "$(run_sql "$restored_db" "SELECT count(*) FROM crossclause.integrity_run_receipt WHERE organisation_id <> '$organisation'")" = 2
test "$(run_sql "$restored_db" 'SELECT count(*) FROM crossclause.contract_snapshot')" = 2
test "$(run_sql "$restored_db" 'SELECT count(*) FROM crossclause.contract_revision')" = 2
test "$(run_sql "$source_db" 'SELECT count(*) FROM crossclause.integrity_run')" = 6

make_archive "$restored_db" "$work/after"
release_recovery
start_recovery "$work/after" "$work/confirmed.tsv"
grep -Fxq 'Removed 0 integrity runs while replaying confirmed deletions.' "$work/restore-log"
test "$(run_sql "$restored_db" 'SELECT count(*) FROM crossclause.integrity_run')" = 4
release_recovery

run_sql "$source_db" "
  CREATE TABLE public.recovery_fixture_dependency (
    organisation_id uuid, project_id uuid, contract_id uuid, run_id uuid,
    FOREIGN KEY (organisation_id, project_id, contract_id, run_id) REFERENCES crossclause.integrity_run
  );
  INSERT INTO public.recovery_fixture_dependency VALUES ('$organisation', '$project', '$contract', '$erased');" >/dev/null
make_archive "$source_db" "$work/conflicting"
expect_failure "$work/conflicting" "$journal" 'Could not replay confirmed deletions in the recovery database.'

test ! -e "$journal/.lock"

echo 'OPS-005 confirmed run deletions replayed before recovery and retained the other organisation and surviving retries.'
