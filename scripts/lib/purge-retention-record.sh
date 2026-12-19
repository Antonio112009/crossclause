#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

kind=$1
shift
case "$kind" in
  integrity-run)
    command_name=purge-integrity-run.sh
    request_table=integrity_deletion_request
    outcome_table=integrity_deletion_outcome
    entity_table=integrity_run
    entity_column=run_id
    completion_function=complete_integrity_deletion
    minimum_version=1
    ;;
  clause-discussion)
    command_name=purge-discussion.sh
    request_table=discussion_deletion_request
    outcome_table=discussion_deletion_outcome
    entity_table=clause_note
    entity_column=note_id
    completion_function=complete_discussion_deletion
    minimum_version=2
    ;;
  archived-project)
    command_name=purge-project.sh
    request_table=project_deletion_request
    outcome_table=project_deletion_operation
    entity_table=project
    entity_column=project_id
    completion_function=complete_project_deletion
    minimum_version=3
    ;;
  *) exit 2 ;;
esac

uuid='[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}'
if [[ "$#" -lt 4 || ! "$2" =~ ^$uuid$ || ! "$3" =~ ^$uuid$ || ! "$4" =~ ^$uuid$ ]]; then
  echo "Usage: bash scripts/$command_name JOURNAL_DIRECTORY ORGANISATION_ID PROJECT_ID REQUEST_ID [COMPOSE_OPTIONS...]" >&2
  exit 2
fi

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

[[ -d "$1" && ! -L "$1" ]] || fail "Use an existing, protected journal directory."
sync --version 2>/dev/null | grep -q '^sync (GNU coreutils) ' || fail "GNU Coreutils sync is required on the operator host."
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
source "$root/scripts/lib/retention-journal-format.sh"
journal=$(cd -- "$1" && pwd -P)
request=$4
postgres=(psql -X --no-password -qAt -F $'\t' -U postgres -d crossclause --set=ON_ERROR_STOP=1
  --set="organisation=$2" --set="project=$3" --set="request=$request"
  --set="request_table=$request_table" --set="outcome_table=$outcome_table" --set="entity_table=$entity_table"
  --set="entity_column=$entity_column" --set="completion_function=$completion_function" --file=-)
identity=$(printf '%s\t%s\t%s' "$kind" "$2" "$3")
shift 4
compose=(docker compose --project-directory "$root" --file "$root/compose.yaml" "$@")

umask 077
mkdir -- "$journal/.lock" 2>/dev/null || fail "Could not lock the deletion journal directory."
staging=
cleanup() {
  local result=$?
  if [[ -n "$staging" ]]; then rm -f -- "$staging" || result=1; fi
  rmdir -- "$journal/.lock" || result=1
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

publish() {
  local destination=$1 value=$2
  staging=$(mktemp "$journal/.lock/record.XXXXXXXX") || return 1
  printf '%s\n' "$value" > "$staging" && sync -- "$staging" &&
    mv -f -- "$staging" "$destination" && sync -- "$journal" || return 1
  staging=
}

marker="$journal/.format"
if [[ ! -e "$marker" && ! -L "$marker" ]]; then
  shopt -s dotglob nullglob
  entries=("$journal"/*)
  [[ ${#entries[@]} == 1 && "${entries[0]}" == "$journal/.lock" ]] || fail "The deletion journal marker is missing."
  publish "$marker" "crossclause-retention-directory-$minimum_version" || fail "Could not initialise the deletion journal durably."
fi
version=$(retention_directory_version "$marker") || fail "The deletion journal marker is invalid."

if [[ "$kind" == archived-project ]]; then
  selection=$("${compose[@]}" exec -T db "${postgres[@]}" 2>/dev/null <<'SQL'
SET synchronous_commit = on;
SELECT to_char(source_created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  operation_id, coalesce(decision, 'requested')
FROM crossclause.register_project_deletion(:'organisation'::uuid, :'project'::uuid, :'request'::uuid);
SQL
  ) || fail "Could not register the project deletion in the selected installation."
  [[ -n "$selection" ]] || fail "No confirmed deletion request matches the supplied identifiers."
  IFS=$'\t' read -r created operation state extra <<< "$selection"
  timestamp='[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z'
  [[ "$created" =~ ^$timestamp$ ]] || fail "The project deletion did not return a valid creation time."
  identity+=$'\t'"$created"
else
  selection=$("${compose[@]}" exec -T db "${postgres[@]}" 2>/dev/null <<'SQL'
SELECT request.contract_id, request.:"entity_column", request.operation_id,
  coalesce(outcome.decision, CASE WHEN entity.:"entity_column" IS NULL THEN 'absent' ELSE 'requested' END)
FROM crossclause.:"request_table" AS request
LEFT JOIN crossclause.:"outcome_table" AS outcome USING (organisation_id, project_id, request_id)
LEFT JOIN crossclause.:"entity_table" AS entity USING (organisation_id, project_id, contract_id, :"entity_column")
WHERE (request.organisation_id, request.project_id, request.request_id) = (:'organisation'::uuid, :'project'::uuid, :'request'::uuid);
SQL
) || fail "Could not read the deletion request in the selected installation."
  [[ -n "$selection" ]] || fail "No confirmed deletion request matches the supplied identifiers."
  IFS=$'\t' read -r contract entity operation state extra <<< "$selection"
  [[ "$contract" =~ ^$uuid$ && "$entity" =~ ^$uuid$ ]] || fail "The deletion request did not return valid identifiers."
  identity+=$'\t'"$contract"$'\t'"$entity"
fi
[[ "$operation" =~ ^$uuid$ && -z "$extra" ]] ||
  fail "The deletion request did not return valid identifiers."
record="$journal/$operation.tsv"

if [[ -e "$record" || -L "$record" ]]; then
  [[ -f "$record" && ! -L "$record" ]] || fail "The existing deletion journal record is invalid."
  IFS=$'\t' read -r recorded_state _ < "$record" || fail "The existing deletion journal record is invalid."
  [[ "$recorded_state" =~ ^(pending|completed|cancelled)$ ]] &&
    printf '%s\t%s\n' "$recorded_state" "$identity" | cmp -s -- "$record" - ||
    fail "The existing deletion journal record is invalid."
  if [[ "$recorded_state" != pending ]]; then
    [[ "$state" == "$recorded_state" || ( "$state" == absent && "$recorded_state" == completed ) ]] ||
      fail "The recorded deletion outcome disagrees with the source database."
    sync -- "$record" "$journal" || fail "Could not confirm the stored journal outcome durably."
    printf '%s\n' "$recorded_state"
    exit 0
  fi
fi

if (( version < minimum_version )); then
  publish "$marker" "crossclause-retention-directory-$minimum_version" || fail "Could not upgrade the deletion journal durably."
fi

if [[ "$state" == requested ]]; then
  publish "$record" "pending"$'\t'"$identity" || fail "Could not write the pending deletion record durably."
  state=$("${compose[@]}" exec -T db "${postgres[@]}" 2>/dev/null <<'SQL'
SET synchronous_commit = on;
SET default_transaction_isolation = 'read committed';
SELECT crossclause.:"completion_function"(:'organisation'::uuid, :'project'::uuid, :'request'::uuid);
SQL
) || fail "The deletion outcome is uncertain. Retry this request against the source database."
fi

[[ "$state" =~ ^(completed|cancelled)$ ]] || fail "Could not establish the deletion outcome from the source database."
publish "$record" "$state"$'\t'"$identity" || fail "Could not publish the deletion outcome durably. Retry this request."
printf '%s\n' "$state"
