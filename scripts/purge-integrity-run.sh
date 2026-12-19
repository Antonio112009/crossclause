#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

uuid='[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}'
if [[ "$#" -lt 4 || ! "$2" =~ ^$uuid$ || ! "$3" =~ ^$uuid$ || ! "$4" =~ ^$uuid$ ]]; then
  echo "Usage: bash scripts/purge-integrity-run.sh JOURNAL_DIRECTORY ORGANISATION_ID PROJECT_ID REQUEST_ID [COMPOSE_OPTIONS...]" >&2
  exit 2
fi

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

[[ -d "$1" && ! -L "$1" ]] || fail "Use an existing, protected journal directory."
sync --version 2>/dev/null | grep -q '^sync (GNU coreutils) ' || fail "GNU Coreutils sync is required on the operator host."
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
journal=$(cd -- "$1" && pwd -P)
request=$4
postgres=(psql -X --no-password -qAt -F $'\t' -U postgres -d crossclause --set=ON_ERROR_STOP=1
  --set="organisation=$2" --set="project=$3" --set="request=$request" --file=-)
identity=$(printf 'integrity-run\t%s\t%s' "$2" "$3")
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

format=crossclause-retention-directory-1
if [[ ! -e "$journal/.format" && ! -L "$journal/.format" ]]; then
  shopt -s dotglob nullglob
  entries=("$journal"/*)
  [[ ${#entries[@]} == 1 && "${entries[0]}" == "$journal/.lock" ]] || fail "The deletion journal marker is missing."
  publish "$journal/.format" "$format" || fail "Could not initialise the deletion journal durably."
fi
[[ -f "$journal/.format" && ! -L "$journal/.format" ]] && {
  printf '%s\n' "$format" | cmp -s -- "$journal/.format" - ||
    printf '%s\n' 'crossclause-retention-directory-2' | cmp -s -- "$journal/.format" -
} || fail "The deletion journal marker is invalid."

selection=$("${compose[@]}" exec -T db "${postgres[@]}" 2>/dev/null <<'SQL'
SELECT request.contract_id, request.run_id, request.operation_id,
  coalesce(outcome.decision, CASE WHEN run.run_id IS NULL THEN 'absent' ELSE 'requested' END)
FROM crossclause.integrity_deletion_request AS request
LEFT JOIN crossclause.integrity_deletion_outcome AS outcome USING (organisation_id, project_id, request_id)
LEFT JOIN crossclause.integrity_run AS run USING (organisation_id, project_id, contract_id, run_id)
WHERE (request.organisation_id, request.project_id, request.request_id) = (:'organisation'::uuid, :'project'::uuid, :'request'::uuid);
SQL
) || fail "Could not read the deletion request in the selected installation."
[[ -n "$selection" ]] || fail "No confirmed deletion request matches the supplied identifiers."
IFS=$'\t' read -r contract run operation state extra <<< "$selection"
[[ "$contract" =~ ^$uuid$ && "$run" =~ ^$uuid$ && "$operation" =~ ^$uuid$ && -z "$extra" ]] ||
  fail "The deletion request did not return valid identifiers."
identity+=$'\t'"$contract"$'\t'"$run"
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

if [[ "$state" == requested ]]; then
  publish "$record" "pending"$'\t'"$identity" || fail "Could not write the pending deletion record durably."
  state=$("${compose[@]}" exec -T db "${postgres[@]}" 2>/dev/null <<'SQL'
SET synchronous_commit = on;
SELECT crossclause.complete_integrity_deletion(:'organisation'::uuid, :'project'::uuid, :'request'::uuid);
SQL
) || fail "The deletion outcome is uncertain. Retry this request against the source database."
fi

[[ "$state" =~ ^(completed|cancelled)$ ]] || fail "Could not establish the deletion outcome from the source database."
publish "$record" "$state"$'\t'"$identity" || fail "Could not publish the deletion outcome durably. Retry this request."
printf '%s\n' "$state"
