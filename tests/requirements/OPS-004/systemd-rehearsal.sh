#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

if [[ "$EUID" != 0 || ! -r /proc/1/comm || $(cat /proc/1/comm) != systemd ]]; then
  echo "Run the backup timer rehearsal as root on a disposable systemd host." >&2
  exit 2
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)
fixture=$(mktemp -d)
operator="crossclause-backup-test-$$"
operator_home="$fixture/operator home"
operator_uid=
operator_created=false
backup_unit=crossclause-backup.service
alert_unit=crossclause-backup-alert.service
timer_unit=crossclause-backup.timer

unit_journal() {
  journalctl --boot --quiet --no-pager --output=cat "_UID=$operator_uid" "_SYSTEMD_USER_UNIT=$1"
}

cleanup() {
  local result=$?
  if [[ -n "$operator_uid" ]]; then
    if (( result != 0 )); then
      unit_journal "$backup_unit" >&2 || true
      unit_journal "$alert_unit" >&2 || true
    fi
    systemctl stop "user@$operator_uid.service" "user-runtime-dir@$operator_uid.service" || result=1
  fi
  if [[ "$operator_created" == true ]]; then userdel "$operator" || result=1; fi
  rm -r -- "$fixture" || result=1
  exit "$result"
}
trap cleanup EXIT

chmod 0711 "$fixture"
useradd --create-home --home-dir "$operator_home" --shell /bin/bash "$operator"
operator_created=true
operator_uid=$(id -u "$operator")

as_operator() {
  runuser -u "$operator" -- env -i PATH=/usr/bin:/bin HOME="$operator_home" \
    XDG_RUNTIME_DIR="/run/user/$operator_uid" "$@"
}

user_systemctl() {
  as_operator systemctl --user "$@"
}

wait_for() {
  local description=$1
  shift
  for ((attempt = 0; attempt < 150; attempt++)); do
    if "$@"; then return; fi
    sleep 0.1
  done
  printf 'Timed out waiting for %s.\n' "$description" >&2
  return 1
}

expect_failed_backup() {
  if user_systemctl start "$backup_unit"; then
    echo "The test backup unexpectedly succeeded." >&2
    return 1
  fi
  test "$(user_systemctl show --property=Result --value "$backup_unit")" = exit-code
}

config="$operator_home/.config/crossclause"
units="$operator_home/.config/systemd/user"
installation="$operator_home/fixture installation"
archives="$operator_home/fixture backups"
invocations="$archives/invocations"
record="$operator_home/.local/state/crossclause-backup/last-failure"
as_operator mkdir -p -- "$config" "$units" "$installation/scripts" "$archives"
install -o "$operator" -m 0644 "$root/deploy/systemd/$backup_unit" "$root/deploy/systemd/$alert_unit" \
  "$root/deploy/systemd/$timer_unit" "$units/"
install -o "$operator" -m 0700 "$root/deploy/systemd/backup-alert.sh" "$config/backup-alert.sh"
cat > "$config/backup.env" <<ENV
CROSSCLAUSE_INSTALL_DIRECTORY="$installation"
CROSSCLAUSE_BACKUP_DIRECTORY="$archives"
ENV
cat > "$installation/scripts/backup-installation.sh" <<'BACKUP'
#!/usr/bin/env bash
set -euo pipefail
[[ $# == 3 && "$1" == "$HOME/fixture backups" && "$2" == --env-file && "$3" == "$HOME/fixture installation/.env" ]]
id -u >> "$1/invocations"
if [[ -f "$1/fail-dump" ]]; then exit 17; fi
printf 'Synthetic backup completed.\n' > "$1/completed"
BACKUP

systemctl start "user@$operator_uid.service"
user_systemctl daemon-reload
expect_failed_backup
wait_for 'the missing-marker alert record' test -s "$record"
test ! -e "$invocations"
test "$(stat -c '%u:%a' "$record")" = "$operator_uid:600"
grep -Fxq 'unit=crossclause-backup.service' "$record"
grep -Fxq 'result=exit-code' "$record"
first_record_inode=$(stat -c '%i' "$record")
echo "OPS-004 the user service stopped before backup and recorded the missing-marker failure."

cat > "$config/backup-alert-hook" <<'HOOK'
#!/usr/bin/env bash
set -euo pipefail
test -z "${MONITOR_SERVICE_RESULT+x}"
cat > "$(dirname "$0")/delivered"
exit 19
HOOK
chown "$operator" "$config/backup-alert-hook"
chmod 0700 "$config/backup-alert-hook"
as_operator touch -- "$archives/.crossclause-backup-target" "$archives/fail-dump"
expect_failed_backup
wait_for 'the hook input' test -s "$config/delivered"
wait_for 'the failed alert unit' user_systemctl is-failed --quiet "$alert_unit"
test "$(user_systemctl show --property=ExecMainStatus --value "$backup_unit")" = 17
test "$(stat -c '%i' "$record")" != "$first_record_inode"
cmp -s "$config/delivered" "$record"
cp -- "$record" "$fixture/previous-failure"
journalctl --sync
unit_journal "$alert_unit" | grep -F 'The configured Crossclause backup alert hook failed.' >/dev/null
echo "OPS-004 the alert retained the failed backup record when the operator hook failed."

as_operator rm -- "$archives/fail-dump"
stamp_dir="$operator_home/.local/share/systemd/timers"
as_operator mkdir -p -- "$stamp_dir"
stamp="$stamp_dir/stamp-$timer_unit"
as_operator touch -d '3 days ago' -- "$stamp"
previous_run=$(stat -c '%Y' "$stamp")
user_systemctl start "$timer_unit"
wait_for 'the timer catch-up backup' test -s "$archives/completed"
user_systemctl stop "$timer_unit"
test "$(stat -c '%Y' "$stamp")" -gt "$previous_run"
test "$(user_systemctl show --property=Result --value "$backup_unit")" = success
test "$(cat "$invocations")" = "$(printf '%s\n%s' "$operator_uid" "$operator_uid")"
cmp -s "$record" "$fixture/previous-failure"
echo "OPS-004 the persistent timer caught up one backup under the same operator without replacing the failure record."
