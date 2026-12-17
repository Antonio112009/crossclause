#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
project="crossclause-smoke-$$"
port=${CROSSCLAUSE_SMOKE_PORT:-$(node --input-type=module -e '
  import { createServer } from "node:net"
  const listener = createServer().listen(0, "127.0.0.1", () => {
    console.log(listener.address().port)
    listener.close()
  })
')}
origin="http://127.0.0.1:$port"
fixture=$(mktemp)
compose=(docker compose --env-file "$fixture" --project-name "$project" --file compose.yaml)

clean_up() {
  local status=$?
  if (( status != 0 )); then
    "${compose[@]}" logs --no-color db migrate web integrity-worker >&2 || true
  fi
  "${compose[@]}" down --volumes --remove-orphans
  rm -f "$fixture"
}
trap clean_up EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

image="$project:local"
{
  printf 'CROSSCLAUSE_IMAGE=%s\nCROSSCLAUSE_ORIGIN=%s\nCROSSCLAUSE_WEB_PORT=%s\n' "$image" "$origin" "$port"
  for setting in CROSSCLAUSE_DB_ADMIN_PASSWORD CROSSCLAUSE_MIGRATOR_PASSWORD CROSSCLAUSE_AUTH_PASSWORD CROSSCLAUSE_APP_PASSWORD CROSSCLAUSE_AUTH_SECRET; do
    printf '%s=%s\n' "$setting" "$(openssl rand -hex 32)"
  done
} > "$fixture"

docker build --tag "$image" .
trap 'clean_up; docker image rm "$image" >/dev/null' EXIT
if startup_output=$(docker run --rm --network none "$image" 2>&1); then
  echo "The image unexpectedly started without identity settings" >&2
  exit 1
fi
case "$startup_output" in
  *"Missing required secret CROSSCLAUSE_AUTH_SECRET"*) ;;
  *) printf '%s\n' "$startup_output" >&2; exit 1 ;;
esac
"${compose[@]}" config --quiet
"${compose[@]}" up -d --wait --wait-timeout 90
test "$(curl -fsS -o /dev/null -w '%{http_code}' "$origin/api/ready")" = 204
db_fixture=(exec -T db psql -X -q -v ON_ERROR_STOP=1 -d crossclause -U postgres)
"${compose[@]}" "${db_fixture[@]}" -c 'REVOKE SELECT ON crossclause.project_template FROM crossclause_app'
test "$(curl -sS -o /dev/null -w '%{http_code}:%{size_download}' "$origin/api/ready")" = '503:0'
"${compose[@]}" "${db_fixture[@]}" -c 'GRANT SELECT ON crossclause.project_template TO crossclause_app'
"${compose[@]}" "${db_fixture[@]}" -c 'REVOKE SELECT ON crossclause_auth.session FROM crossclause_auth_app'
test "$(curl -sS -o /dev/null -w '%{http_code}:%{size_download}' "$origin/api/ready")" = '503:0'
"${compose[@]}" "${db_fixture[@]}" -c 'GRANT SELECT ON crossclause_auth.session TO crossclause_auth_app'
test "$(curl -fsS -o /dev/null -w '%{http_code}:%{size_download}' "$origin/api/ready")" = '204:0'

test "$(curl -fsS -o /dev/null -w '%{redirect_url}' "$origin/")" = "$origin/workspace"
test -z "$(docker inspect --format '{{range .HostConfig.PortBindings}}{{println .}}{{end}}' "$("${compose[@]}" ps -q db)")"
"${compose[@]}" exec -T web sh -ec '
  test "$(id -u)" -ne 0
  test -r /run/secrets/CROSSCLAUSE_AUTH_SECRET
  test ! -e /run/secrets/CROSSCLAUSE_DB_ADMIN_PASSWORD
  test ! -e /run/secrets/CROSSCLAUSE_MIGRATOR_PASSWORD
'

"${compose[@]}" exec -T integrity-worker sh -ec '
  test "$(id -u)" -ne 0
  test -r /run/secrets/CROSSCLAUSE_APP_PASSWORD
  test ! -e /run/secrets/CROSSCLAUSE_AUTH_PASSWORD
  test ! -e /run/secrets/CROSSCLAUSE_AUTH_SECRET
  test ! -e /run/secrets/CROSSCLAUSE_MIGRATOR_PASSWORD
'

owner=(run --rm -T --no-deps owner provision-owner owner@example.test "Synthetic Owner" "Synthetic Organisation")
export CROSSCLAUSE_FIXTURE_PASSWORD=Synthetic-owner-53
printf '%s\n' "$CROSSCLAUSE_FIXTURE_PASSWORD" | "${compose[@]}" "${owner[@]}"
node --input-type=module - "$origin" <<'JS'
import assert from "node:assert/strict"
const origin = process.argv[2]
const response = await fetch(origin + "/api/auth/sign-in/email", {
  method: "POST",
  headers: { origin, "content-type": "application/json" },
  body: JSON.stringify({ email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }),
})
assert.equal(response.status, 200)
assert.deepEqual(await response.json(), { ok: true })
assert(response.headers.getSetCookie().some(cookie => /;\s*httponly(?:;|$)/i.test(cookie)))
JS
"${compose[@]}" run --rm -T --no-deps migrate
CROSSCLAUSE_URL="$origin" node tests/browser/compose-restart.mjs "${compose[@]}"
if printf '%s\n' "$CROSSCLAUSE_FIXTURE_PASSWORD" | "${compose[@]}" "${owner[@]}"; then
  echo "Repeated owner provisioning unexpectedly succeeded" >&2
  exit 1
fi

echo "OPS-001 the hosted stack retained its first owner and the saved contract after a restart."

bash scripts/test-compose-backup.sh "$fixture" "$project"
