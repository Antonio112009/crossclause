#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

kind=$1
shift
project_scan=false
case "$kind" in
  integrity-run)
    command_name=report-integrity-backup-expiry.sh
    request_table=integrity_deletion_request
    outcome_table=integrity_deletion_outcome
    archive_table=integrity_run
    entity_column=run_id
    report_table=integrity_backup_expiry_report
    ;;
  clause-discussion)
    command_name=report-discussion-backup-expiry.sh
    request_table=discussion_deletion_request
    outcome_table=discussion_deletion_outcome
    archive_table=clause_note
    entity_column=note_id
    report_table=discussion_backup_expiry_report
    ;;
  archived-project)
    command_name=report-project-backup-expiry.sh
    request_table=project_deletion_request
    outcome_table=project_deletion_operation
    archive_table=project
    entity_column=created_at
    report_table=project_backup_expiry_report
    project_scan=true
    ;;
  *) exit 2 ;;
esac

uuid='[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}'
if [[ "$#" -lt 4 || ! -d "$1" || ! "$2" =~ ^$uuid$ || ! "$3" =~ ^$uuid$ || ! "$4" =~ ^$uuid$ ]]; then
  echo "Usage: bash scripts/$command_name BACKUP_DIRECTORY ORGANISATION_ID PROJECT_ID REQUEST_ID [--publish] [COMPOSE_OPTIONS...]" >&2
  exit 2
fi

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
destination=$(cd -- "$1" && pwd -P)
organisation=$2
project=$3
request=$4
shift 4
publish=false
if [[ "${1:-}" == --publish ]]; then publish=true; shift; fi
compose=(docker compose --project-directory "$root" --file "$root/compose.yaml" "$@")
postgres=(psql -X --no-password -qAt -F $'\t' -U postgres -d crossclause --set=ON_ERROR_STOP=1)

selection=$("${compose[@]}" exec -T db "${postgres[@]}" \
  --set="project_scan=$project_scan" --set="organisation=$organisation" --set="project=$project" --set="request=$request" \
  --set="request_table=$request_table" --set="outcome_table=$outcome_table" --set="entity_column=$entity_column" --file=- 2>/dev/null <<'SQL'
\if :project_scan
SELECT to_char(source_created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), statement_timestamp()
FROM crossclause.project_deletion_operation
WHERE (organisation_id, project_id, request_id) = (:'organisation'::uuid, :'project'::uuid, :'request'::uuid)
  AND decision = 'completed';
\else
SELECT request.contract_id, request.:"entity_column", statement_timestamp()
FROM crossclause.:"request_table" AS request
JOIN crossclause.:"outcome_table" AS outcome USING (organisation_id, project_id, request_id)
WHERE (request.organisation_id, request.project_id, request.request_id) = (:'organisation'::uuid, :'project'::uuid, :'request'::uuid)
  AND outcome.decision = 'completed';
\endif
SQL
) || fail "Could not read the deletion outcome in the selected installation."
contract=
entity=
if [[ "$project_scan" == true ]]; then
  IFS=$'\t' read -r source_created_at inspected_at extra <<< "$selection"
  source_time='[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z'
  [[ "$source_created_at" =~ ^$source_time$ ]] || fail "No completed deletion matches the supplied identifiers."
else
  IFS=$'\t' read -r contract entity inspected_at extra <<< "$selection"
  [[ "$contract" =~ ^$uuid$ && "$entity" =~ ^$uuid$ ]] || fail "No completed deletion matches the supplied identifiers."
fi
[[ -n "$inspected_at" && -z "$extra" ]] || fail "No completed deletion matches the supplied identifiers."

match_project_creation() {
  local archived_creation=$1
  local archive_time='[0-9]{4}-[0-9]{2}-[0-9]{2}[ ][0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?[+-][0-9]{2}(:[0-9]{2}(:[0-9]{2})?)?'
  [[ "$archived_creation" =~ ^$archive_time$ ]] || return 1
  "${compose[@]}" exec -T db "${postgres[@]}" \
    --set="archived_creation=$archived_creation" --set="source_created_at=$source_created_at" --file=- 2>/dev/null <<'SQL'
SELECT CASE WHEN :'archived_creation'::timestamptz = :'source_created_at'::timestamptz THEN 'present' ELSE 'absent' END;
SQL
}

inspect_archive() (
  local file checksums presence expiry
  [[ ! -L "$1" && -d "$1" ]] && cd -- "$1" || return 1
  for file in database.dump backup-info.txt SHA256SUMS; do
    [[ -f "$file" && ! -L "$file" ]] || return 1
  done
  checksums=$(sha256sum database.dump backup-info.txt) || return 1
  printf '%s\n' "$checksums" | cmp -s -- SHA256SUMS - || return 1
  presence=$(
    "${compose[@]}" exec -T db pg_restore --data-only --schema=crossclause --table="$archive_table" --file=- < database.dump |
    LC_ALL=C awk -F '\t' -v organisation="$organisation" -v project="$project" -v contract="$contract" \
      -v entity="$entity" -v field="$entity_column" -v project_scan="$project_scan" -v prefix="COPY crossclause.$archive_table (" '
      index($0, prefix) == 1 && /[)] FROM stdin;$/ && !in_copy {
        if (++sections != 1) { invalid = 1; exit }
        header = substr($0, length(prefix) + 1)
        sub(/[)] FROM stdin;$/, "", header)
        count = split(header, columns, /,[ ]*/)
        for (i = 1; i <= count; i++) index_by_name[columns[i]] = i
        org_column = index_by_name["organisation_id"]
        project_column = index_by_name["project_id"]
        contract_column = index_by_name["contract_id"]
        entity_column = index_by_name[field]
        if (!(org_column && project_column && entity_column) || (project_scan != "true" && !contract_column)) {
          invalid = 1; exit
        }
        in_copy = 1
        next
      }
      in_copy && $0 == "\\." { in_copy = 0; closed = 1; next }
      in_copy {
        if (NF != count) { invalid = 1; exit }
        if ($org_column != organisation || $project_column != project) next
        if (project_scan == "true") {
          if (matched++) { invalid = 1; exit }
          creation = $entity_column
        } else if ($contract_column == contract && $entity_column == entity) {
          matched = 1
        }
      }
      END {
        if (invalid || !closed || in_copy) exit 1
        print matched ? (project_scan == "true" ? creation : "present") : "absent"
      }
    '
  ) || return 1
  if [[ "$project_scan" == true && "$presence" != absent ]]; then
    presence=$(match_project_creation "$presence") || return 1
  fi
  expiry=
  if [[ "$presence" == present ]]; then
    expiry=$(read_expiry "$PWD") || expiry=unknown
  fi
  [[ $(sha256sum database.dump backup-info.txt) == "$checksums" ]] || return 1
  printf '%s\n' "$checksums" | cmp -s -- SHA256SUMS - || return 1
  printf '%s\t%s\n' "$presence" "$expiry"
)

read_expiry() (
  local file format value extra checksums
  cd -- "$1" || return 1
  for file in retention-info.txt RETENTION-SHA256SUMS; do
    [[ -f "$file" && ! -L "$file" ]] || return 1
  done
  checksums=$(sha256sum SHA256SUMS retention-info.txt) || return 1
  printf '%s\n' "$checksums" | cmp -s -- RETENTION-SHA256SUMS - || return 1
  if ! { IFS= read -r format && IFS= read -r value && ! IFS= read -r extra && [[ -z "$extra" ]]; } < retention-info.txt; then
    return 1
  fi
  [[ "$format" == format=crossclause-backup-retention-1 && "$value" =~ ^expires_unix=[1-9][0-9]{0,10}$ ]] || return 1
  [[ $(sha256sum SHA256SUMS retention-info.txt) == "$checksums" ]] || return 1
  printf '%s\n' "$checksums" | cmp -s -- RETENTION-SHA256SUMS - || return 1
  printf '%s\n' "${value#expires_unix=}"
)

shopt -s dotglob nullglob
# The sentinel keeps array length queries portable on an empty directory with Bash 3 and nounset.
inventory=("$destination/" "$destination"/*)
affected=0
unknown=0
latest=0
for archive in "${inventory[@]}"; do
  name=${archive##*/}
  case "$name" in
    ''|.crossclause-backup-target) continue ;;
    .crossclause-*) ((unknown += 1)); continue ;;
    crossclause-*) ;;
    *)
      [[ -d "$archive" && ( -e "$archive/database.dump" || -e "$archive/backup-info.txt" || -e "$archive/SHA256SUMS" ) ]] || continue
      ;;
  esac
  inspection=$(inspect_archive "$archive" 2>/dev/null) || inspection=unknown
  IFS=$'\t' read -r presence expiry <<< "$inspection"
  case "$presence" in
    present)
      ((affected += 1))
      if [[ "$expiry" =~ ^[1-9][0-9]{0,10}$ ]]; then
        if (( expiry > latest )); then latest=$expiry; fi
      else
        ((unknown += 1))
      fi
      ;;
    absent) ;;
    *) ((unknown += 1)) ;;
  esac
done

after=("$destination/" "$destination"/*)
inventory_changed=false
if [[ ${#inventory[@]} != "${#after[@]}" ]]; then
  inventory_changed=true
else
  for ((index = 0; index < ${#inventory[@]}; index++)); do
    if [[ "${inventory[index]}" != "${after[index]}" ]]; then inventory_changed=true; break; fi
  done
fi

if [[ ! -r "$destination" || ! -x "$destination" ]]; then inventory_changed=true; fi
status=none
final_expiry=none
if (( unknown )) || [[ "$inventory_changed" == true ]]; then
  status=unknown
  final_expiry=unknown
elif (( affected )); then
  final_expiry=$(date -u -d "@$latest" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -r "$latest" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null) ||
    fail "Could not format the verified backup expiry."
  status=scheduled
  now=$(date -u +%s)
  if (( latest <= now )); then status=overdue; fi
fi
if [[ "$publish" == true ]]; then
  report_state=$status
  expiry_seconds=
  if [[ "$status" == scheduled || "$status" == overdue ]]; then
    report_state=dated
    expiry_seconds=$latest
  fi
  publication=$("${compose[@]}" exec -T db "${postgres[@]}" \
    --set="organisation=$organisation" --set="project=$project" --set="request=$request" \
    --set="inspected_at=$inspected_at" --set="report_state=$report_state" --set="affected=$affected" --set="unknown=$unknown" \
    --set="inventory_changed=$inventory_changed" --set="expiry_seconds=$expiry_seconds" \
    --set="outcome_table=$outcome_table" --set="report_table=$report_table" --file=- 2>/dev/null <<'SQL'
WITH completed AS (
  SELECT organisation_id, project_id, request_id
  FROM crossclause.:"outcome_table"
  WHERE (organisation_id, project_id, request_id) = (:'organisation'::uuid, :'project'::uuid, :'request'::uuid)
    AND decision = 'completed'
), stored AS (
  INSERT INTO crossclause.:"report_table" AS existing
    (organisation_id, project_id, request_id, inspected_at, state, affected_archives, unknown_archives, inventory_changed, last_expiry_at)
  SELECT organisation_id, project_id, request_id, :'inspected_at'::timestamptz, :'report_state', :'affected'::integer,
    :'unknown'::integer, :'inventory_changed'::boolean, to_timestamp(nullif(:'expiry_seconds', '')::double precision)
  FROM completed
  ON CONFLICT (organisation_id, project_id, request_id) DO UPDATE SET
    inspected_at = excluded.inspected_at, state = excluded.state, affected_archives = excluded.affected_archives,
    unknown_archives = excluded.unknown_archives, inventory_changed = excluded.inventory_changed, last_expiry_at = excluded.last_expiry_at
  WHERE excluded.inspected_at > existing.inspected_at
  RETURNING 1
)
SELECT CASE WHEN EXISTS (SELECT FROM stored) THEN 'published'
            WHEN EXISTS (SELECT FROM completed) THEN 'superseded'
            ELSE 'unavailable' END;
SQL
  ) || fail "Could not publish the backup expiry report."
  [[ "$publication" == published || "$publication" == superseded ]] || fail "The completed deletion is no longer available for publication."
fi
printf 'status=%s\naffected_archives=%s\nunknown_archives=%s\ninventory_changed=%s\nlast_expiry_utc=%s\n' \
  "$status" "$affected" "$unknown" "$inventory_changed" "$final_expiry"
if [[ "$publish" == true ]]; then printf 'publication=%s\n' "$publication"; fi
