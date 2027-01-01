#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

if [[ ! -d "${1-}" ]] || ! [[ ( "$#" == 2 && "$2" == --no-deletion-journal ) ||
    ( "$#" == 3 && "$2" == --replay-deletions && -n "$3" ) ]]; then
  echo "Usage: bash scripts/restore-database.sh COMPLETED_BACKUP_DIRECTORY (--replay-deletions JOURNAL | --no-deletion-journal)" >&2
  exit 2
fi

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

volume=
container=
staged=false
replay_work=
journal_lock=
release_journal_lock() {
  if [[ -n "$journal_lock" ]]; then
    rmdir -- "$journal_lock" || return 1
    journal_lock=
  fi
}

cleanup() {
  local result=$?
  if [[ "$container" =~ ^[0-9a-f]{64}$ ]] && ! docker rm --force "$container" >/dev/null 2>&1; then
    printf 'Could not remove the recovery container %s.\n' "$container" >&2
    result=1
  fi
  if [[ "$staged" == false && "$volume" =~ ^[0-9a-f]{64}$ ]] && ! docker volume rm "$volume" >/dev/null 2>&1; then
    printf 'Could not remove the recovery volume %s.\n' "$volume" >&2
    result=1
  fi
  if [[ -n "$replay_work" ]]; then rm -rf -- "$replay_work" || result=1; fi
  release_journal_lock || result=1
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source "$root/scripts/lib/retention-journal-format.sh"
archive=$(cd -- "$1" && pwd -P)
for file in database.dump backup-info.txt SHA256SUMS; do
  [[ -f "$archive/$file" && ! -L "$archive/$file" ]] || fail "The backup must contain the three regular archive files."
done
verify_archive() (
  cd -- "$archive"
  sha256sum database.dump backup-info.txt | cmp -s -- SHA256SUMS -
)
verified_installation_checksums() (
  cd -- "$archive"
  local file checksums present=false
  for file in installation.env installation-info.txt INSTALLATION-SHA256SUMS; do
    if [[ -e "$file" || -L "$file" ]]; then present=true; fi
  done
  if [[ "$present" == false ]]; then return 0; fi
  for file in installation.env installation-info.txt INSTALLATION-SHA256SUMS; do
    [[ -f "$file" && ! -L "$file" ]] || return 1
  done
  grep -Fxq 'format=crossclause-compose-settings-1' installation-info.txt || return 1
  checksums=$(sha256sum installation.env installation-info.txt) || return 1
  printf '%s\n' "$checksums" | cmp -s -- INSTALLATION-SHA256SUMS - || return 1
  printf '%s\n' "$checksums"
)
verify_archive || fail "The backup checksums do not match."
installation_checksums=$(verified_installation_checksums) ||
  fail "The installation settings are incomplete or their checksums do not match."
if ! {
  IFS= read -r format &&
    IFS= read -r created &&
    IFS= read -r version &&
    ! IFS= read -r extra &&
    [[ -z "$extra" ]]
} < "$archive/backup-info.txt"; then
  fail "The backup metadata is incomplete or invalid."
fi
[[ "$format" == format=crossclause-postgresql-1 &&
  "$created" =~ ^created_utc=[0-9]{8}T[0-9]{6}Z$ &&
  "$version" =~ ^application_version=[0-9A-Za-z][0-9A-Za-z.+-]{0,80}$ ]] ||
  fail "The backup format, timestamp or application version is unsupported."

read_journal_file() {
  LC_ALL=C awk -F '\t' '
    function uuid(value) {
      return value ~ /^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$/
    }
    { sub(/\r$/, "") }
    NR == 1 {
      if ($0 != "crossclause-retention-deletions-1") exit 1
      next
    }
    NF == 5 && $1 == "integrity-run" && uuid($2) && uuid($3) && uuid($4) && uuid($5) {
      print $1 "\t" $2 "\t" $3 "\t" $4 "\t" $5 "\t\\N"
      next
    }
    { exit 1 }
    END { if (NR == 0) exit 1 }
  ' < "$1"
}

read_journal_directory() (
  local journal=$1 record name version
  local uuid='[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}'
  version=$(retention_directory_version "$journal/.format") || return 1

  shopt -s dotglob nullglob
  for record in "$journal"/*; do
    name=${record##*/}
    case "$name" in
      .format|.lock) continue ;;
    esac
    [[ "$name" =~ ^$uuid\.tsv$ && -f "$record" && ! -L "$record" ]] || return 1
    LC_ALL=C awk -F '\t' -v uuid="^${uuid}$" -v version="$version" '
      function utc(value, year, month, day, days) {
        if (value !~ /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/) return 0
        year = substr(value, 1, 4) + 0
        month = substr(value, 6, 2) + 0
        day = substr(value, 9, 2) + 0
        split("31 28 31 30 31 30 31 31 30 31 30 31", days, " ")
        if (year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)) days[2] = 29
        return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= days[month] &&
          substr(value, 12, 2) + 0 < 24 && substr(value, 15, 2) + 0 < 60 && substr(value, 18, 2) + 0 < 60
      }
      NR != 1 || $1 !~ /^(pending|completed|cancelled)$/ || $3 !~ uuid || $4 !~ uuid { invalid = 1; exit }
      $2 == "archived-project" && version >= 3 && NF == 5 && utc($5) {
        state = $1; entry = $2 "\t" $3 "\t" $4 "\t\\N\t\\N\t" $5; next
      }
      ($2 == "integrity-run" || ($2 == "clause-discussion" && version >= 2)) && NF == 6 && $5 ~ uuid && $6 ~ uuid {
        state = $1; entry = $2 "\t" $3 "\t" $4 "\t" $5 "\t" $6 "\t\\N"; next
      }
      { invalid = 1; exit }
      END {
        if (invalid || NR != 1) exit 1
        if (state == "pending") exit 3
        if (state == "completed") print entry
      }
    ' < "$record" || return $?
  done
)

replay_requested=false
if [[ "$2" == --replay-deletions ]]; then
  replay_requested=true
  [[ ! -L "$3" ]] || fail "The deletion journal must be a regular file or directory."
  umask 077
  replay_work=$(mktemp -d)
  if [[ -d "$3" ]]; then
    journal=$(cd -- "$3" && pwd -P) || fail "Could not open the deletion journal directory."
    mkdir -- "$journal/.lock" 2>/dev/null || fail "Could not lock the deletion journal directory."
    journal_lock="$journal/.lock"
    if read_journal_directory "$journal" > "$replay_work/entries.tsv"; then
      :
    elif [[ "$?" == 3 ]]; then
      fail "The deletion journal contains a pending operation. Reconcile it before recovery."
    else
      fail "The deletion journal directory format or records are invalid."
    fi
  elif [[ -f "$3" ]]; then
    read_journal_file "$3" > "$replay_work/entries.tsv" || fail "The deletion journal format or entries are invalid."
  else
    fail "The deletion journal must be a regular file or directory."
  fi
fi

secrets=(CROSSCLAUSE_DB_ADMIN_PASSWORD CROSSCLAUSE_MIGRATOR_PASSWORD CROSSCLAUSE_AUTH_PASSWORD CROSSCLAUSE_APP_PASSWORD)
for name in "${secrets[@]}"; do
  [[ "${!name:-}" =~ ^[0-9a-f]{64}$ ]] || fail "Set $name to a separate 64-character hexadecimal database secret."
done
export "${secrets[@]}"
image=$(CROSSCLAUSE_IMAGE=unused CROSSCLAUSE_ORIGIN=https://localhost   docker compose --env-file /dev/null --project-directory "$root" --file "$root/compose.yaml" config --images db) ||
  fail "Could not read the pinned PostgreSQL image from Compose."
[[ "$image" =~ ^[a-zA-Z0-9./:_-]+@sha256:[0-9a-f]{64}$ ]] ||
  fail "The Compose database must use a pinned PostgreSQL image."

started=$SECONDS

volume=$(docker volume create --driver local --label com.crossclause.purpose=recovery) ||
  fail "Could not allocate a recovery volume."
[[ "$volume" =~ ^[0-9a-f]{64}$ ]] || fail "Docker did not return a generated recovery volume name."
container=$(POSTGRES_PASSWORD="$CROSSCLAUSE_DB_ADMIN_PASSWORD" docker create --network none   --label com.crossclause.purpose=recovery --env POSTGRES_DB=crossclause --env POSTGRES_PASSWORD   --mount "type=volume,source=$volume,target=/var/lib/postgresql" "$image") ||
  fail "Could not create the isolated recovery container."
[[ "$container" =~ ^[0-9a-f]{64}$ ]] || fail "Docker did not return a recovery container ID."
docker start "$container" >/dev/null || fail "Could not start the isolated recovery container."

ready=false
for ((attempt = 0; attempt < 120; attempt++)); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d crossclause >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 0.5
done
[[ "$ready" == true ]] || fail "The recovery database did not become ready."

psql=(psql -X --no-password -v ON_ERROR_STOP=1 -U postgres -d crossclause)
docker exec --interactive --env CROSSCLAUSE_MIGRATOR_PASSWORD --env CROSSCLAUSE_AUTH_PASSWORD   --env CROSSCLAUSE_APP_PASSWORD "$container" "${psql[@]}" < "$root/deploy/roles.sql" >/dev/null 2>&1 ||
  fail "Could not initialise the recovery database roles."
docker exec --interactive "$container" pg_restore --no-password --single-transaction --exit-on-error   --dbname=crossclause --username=postgres < "$archive/database.dump" >/dev/null 2>&1 ||
  fail "Could not restore the PostgreSQL archive."
verify_archive || fail "The backup changed during recovery."

migrations=$(docker exec "$container" "${psql[@]}" -Atq -c 'SELECT count(*) FROM crossclause.schema_migration' 2>/dev/null) ||
  fail "Could not read the recovered Crossclause migration ledger."
[[ "$migrations" =~ ^[1-9][0-9]*$ ]] || fail "The recovered Crossclause migration ledger is empty."

replay_result=$(
  {
    cat <<'SQL'
-- A recovered queue cannot know what the original installation already dispatched.
DO $restore$
BEGIN
  -- Keep private evidence but never reinstate an undecided offer from a backup.
  IF to_regclass('crossclause.playbook_record') IS NOT NULL THEN
    UPDATE crossclause.playbook_record SET pending = NULL WHERE pending IS NOT NULL;
  END IF;
  IF to_regclass('crossclause.playbook_automation') IS NOT NULL THEN
    UPDATE crossclause.playbook_automation SET enabled = false, outcome = 'disabled', version = version + 1,
      ticket = NULL, claimed_at = NULL, claimed_contract_id = NULL, claimed_revision = NULL
      WHERE enabled OR ticket IS NOT NULL;
    DELETE FROM crossclause.playbook_queue;
    UPDATE crossclause.playbook_record SET risk_event_id = NULL, risk_at = NULL, risk_read_at = NULL,
      risk_count = NULL WHERE risk_event_id IS NOT NULL;
  END IF;
  IF to_regclass('crossclause.playbook_watch') IS NOT NULL THEN
    UPDATE crossclause.playbook_watch SET enabled = false, outcome = 'disabled', version = version + 1,
      ticket = NULL, claimed_at = NULL, claimed_revision = NULL, due_at = NULL, next_revision = NULL
      WHERE enabled;
  END IF;
  IF to_regclass('crossclause.agent_schedule') IS NOT NULL THEN
    UPDATE crossclause.agent_schedule SET enabled = false, outcome = 'disabled', version = version + 1,
      ticket = NULL, claimed_at = NULL, edit_due = NULL, next_run = NULL, pending_id = NULL,
      pending_revision = NULL, pending_reason = NULL, pending_max_pence = NULL, notice_at = NULL, read_at = NULL
      WHERE enabled;
  END IF;
  IF to_regclass('crossclause.background_task') IS NOT NULL THEN
    UPDATE crossclause.background_task SET state = 'stopped', reason = 'interrupted',
      sealed = NULL, ticket = NULL, claimed_at = NULL, updated_at = clock_timestamp(),
      notice_at = clock_timestamp(), read_at = NULL WHERE sealed IS NOT NULL;
  END IF;
END
$restore$;

CREATE TEMP TABLE retention_deletions (
  kind text NOT NULL CHECK (kind IN ('integrity-run', 'clause-discussion', 'archived-project')),
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid,
  entity_id uuid,
  source_created_at timestamptz,
  CHECK (CASE WHEN kind = 'archived-project' THEN
    contract_id IS NULL AND entity_id IS NULL AND source_created_at IS NOT NULL AND isfinite(source_created_at)
  ELSE contract_id IS NOT NULL AND entity_id IS NOT NULL AND source_created_at IS NULL END)
);
COPY pg_temp.retention_deletions FROM STDIN;
SQL
    if [[ "$replay_requested" == true ]]; then cat "$replay_work/entries.tsv" || exit 1; fi
    printf '%s\n' '\.'
    printf '%s\n' '\set project_purge_schema pg_temp'
    cat "$root/db/purge-project-data.sql"
    cat "$root/deploy/replay-retention-deletions.sql"
  } | docker exec --interactive "$container" "${psql[@]}" --quiet -At --single-transaction \
    -F $'\t' --file - 2>/dev/null
) || fail "Could not replay confirmed deletions in the recovery database."
if [[ "$replay_result" == incomplete-journal ]]; then
  if [[ "$replay_requested" == false ]]; then
    fail "The archive records completed deletions. Supply the independent deletion journal."
  fi
  fail "The deletion journal omits a completed deletion recorded in the archive."
fi
replay_counts=$'^[0-9]+\t[0-9]+\t[0-9]+$'
[[ "$replay_result" =~ $replay_counts ]] || fail "The recovery database did not report the replay result."
IFS=$'\t' read -r removed_runs removed_discussions removed_projects <<< "$replay_result"

docker stop --time 60 "$container" >/dev/null || fail "Could not stop the recovery database."
[[ $(docker inspect --format '{{.State.ExitCode}}' "$container") == 0 ]] ||
  fail "The recovery database did not shut down cleanly."
docker rm "$container" >/dev/null || fail "Could not remove the temporary recovery container."
container=
final_installation_checksums=$(verified_installation_checksums) &&
  [[ "$final_installation_checksums" == "$installation_checksums" ]] || fail "The backup changed during recovery."
release_journal_lock || fail "Could not release the deletion journal lock."
printf 'Staged Crossclause %s from %s in %ss.\n' "${version#application_version=}" "${created#created_utc=}" \
  "$((SECONDS - started))" >&2
if [[ "$replay_requested" == true ]]; then
  printf 'Removed %s integrity runs while replaying confirmed deletions.\n' "$removed_runs" >&2
  printf 'Discussion removals during replay totalled %s.\n' "$removed_discussions" >&2
  printf 'Project removals during replay totalled %s.\n' "$removed_projects" >&2
else
  printf '%s\n' 'The operator declared that the source installation has no deletion journal.' >&2
fi
printf '%s\n' "$volume"
staged=true
