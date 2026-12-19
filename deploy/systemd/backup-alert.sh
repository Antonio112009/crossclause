#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

case "${MONITOR_SERVICE_RESULT:-unknown}" in
  success) exit 0 ;;
  exit-code|signal|core-dump|timeout|watchdog|start-limit-hit|resources|protocol|oom-kill)
    result="$MONITOR_SERVICE_RESULT" ;;
  *) result=unknown ;;
esac

failed_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
printf 'Crossclause installation backup failed at %s (%s). Inspect crossclause-backup.service.\n' "$failed_at" "$result" >&2
state_directory=${STATE_DIRECTORY:?Backup alert state directory is unavailable}
record="$state_directory/last-failure"
if [[ ! -d "$state_directory" || -d "$record" ]]; then
  echo "Could not store the Crossclause backup failure record." >&2
  exit 1
fi

umask 077
temporary=$(mktemp "$state_directory/.last-failure.XXXXXXXX")
trap 'rm -f -- "$temporary"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
printf 'unit=crossclause-backup.service\nfailed_at_utc=%s\nresult=%s\n' "$failed_at" "$result" > "$temporary"
mv -f -- "$temporary" "$record"

hook=${1:-}
if [[ -n "$hook" && ( -e "$hook" || -L "$hook" ) ]]; then
  if [[ ! -f "$hook" || ! -x "$hook" ]]; then
    echo "The configured Crossclause backup alert hook is not an executable file." >&2
    exit 1
  fi
  if ! env -i PATH=/usr/bin:/bin "$hook" < "$record" >/dev/null 2>&1; then
    echo "The configured Crossclause backup alert hook failed. The failure record is available on the host." >&2
    exit 1
  fi
fi
