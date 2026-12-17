#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

if [[ "$#" -lt 1 || ! -d "$1" ]]; then
  echo "Usage: bash scripts/backup-database.sh EXISTING_BACKUP_DIRECTORY [COMPOSE_OPTIONS...]" >&2
  exit 2
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
destination=$(cd -- "$1" && pwd -P)
shift
compose=(docker compose --project-directory "$root" --file "$root/compose.yaml" "$@")

umask 077
created=$(date -u +%Y%m%dT%H%M%SZ)
staging=$(mktemp -d "$destination/.crossclause-$created.XXXXXXXX")
cleanup() {
  if [[ -d "$staging" ]]; then
    rm -f -- "$staging/database.dump" "$staging/backup-info.txt" "$staging/SHA256SUMS"
    rmdir -- "$staging"
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

"${compose[@]}" exec -T db pg_dump --no-password --format=custom --dbname=crossclause --username=postgres \
  > "$staging/database.dump"
"${compose[@]}" exec -T db pg_restore --list < "$staging/database.dump" >/dev/null
printf 'format=crossclause-postgresql-1\ncreated_utc=%s\napplication_version=%s\n' \
  "$created" "$(cat "$root/version.txt")" > "$staging/backup-info.txt"
(
  cd -- "$staging"
  sha256sum database.dump backup-info.txt > SHA256SUMS
)

published="$destination/${staging##*/.}"
if [[ -e "$published" || -L "$published" ]]; then
  echo "Backup path already exists" >&2
  exit 1
fi
mv -- "$staging" "$published"
printf '%s\n' "$published"
