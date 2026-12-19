#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
mode=${1:-}
if [[ "$#" -gt 1 || ( "$#" -eq 1 && "$mode" != "--benchmark" && "$mode" != "--pdf" ) ]]; then
  echo "Usage: bash scripts/test-compose.sh [--benchmark | --pdf]" >&2
  exit 2
fi
if [[ "$mode" == "--benchmark" ]]; then
  benchmark_seconds=${CROSSCLAUSE_BENCHMARK_SECONDS:-900}
  benchmark_warmup=${CROSSCLAUSE_BENCHMARK_WARMUP:-30}
  benchmark_contracts=${CROSSCLAUSE_BENCHMARK_CONTRACTS:-1000}
  if ! [[ "$benchmark_seconds" =~ ^[1-9][0-9]{0,2}$ && "$benchmark_seconds" -le 900 &&
    "$benchmark_warmup" =~ ^[1-9][0-9]?$ && "$benchmark_warmup" -le 60 &&
    "$benchmark_contracts" =~ ^[1-9][0-9]{1,3}$ && "$benchmark_contracts" -le 1000 ]]; then
    echo "Choose 1–900 measurement seconds, 1–60 warm-up seconds and 10–1,000 contracts." >&2
    exit 2
  fi
fi
if [[ "$mode" == "--pdf" ]] && ! command -v pdftotext >/dev/null; then
  echo "The PDF walkthrough requires Poppler's pdftotext on the test host." >&2
  exit 1
fi
project="crossclause-smoke-$$"
port=${CROSSCLAUSE_SMOKE_PORT:-0}
temporary=$(mktemp -d)
fixture="$temporary/compose.env"
key="$temporary/proxy.key"
certificate="$temporary/proxy.crt"
proxy_port="$temporary/proxy.port"
owner_recovery_code="$temporary/owner-recovery-code"
upstream_address="$temporary/upstream.address"
resource_limits="$temporary/limits.yaml"
compose=(docker compose --env-file "$fixture" --project-name "$project" --file compose.yaml)
services=(db migrate web integrity-worker)
pdf_image=""
if [[ "$mode" == "--pdf" ]]; then
  pdf_image="$project:pdf"
fi

clean_up() {
  local status=$?
  if (( status != 0 )); then
    if [[ -s "$fixture" ]]; then "${compose[@]}" logs --no-color "${services[@]}" >&2 || true; fi
  fi
  if [[ -n "$proxy_pid" ]]; then
    kill "$proxy_pid" 2>/dev/null || true
    wait "$proxy_pid" 2>/dev/null || true
  fi
  if [[ -s "$fixture" ]]; then "${compose[@]}" down --volumes --remove-orphans; fi
  if [[ -n "$pdf_image" ]]; then docker image rm "$pdf_image" >/dev/null 2>&1 || true; fi
  rm -f "$fixture" "$key" "$certificate" "$proxy_port" "$upstream_address" "$resource_limits" "$owner_recovery_code"
  rmdir "$temporary"
}
proxy_pid=""
trap clean_up EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' \
  -addext 'subjectAltName=IP:127.0.0.1' -keyout "$key" -out "$certificate" 2>/dev/null
node tests/browser/compose-https-proxy.mjs "$upstream_address" "$key" "$certificate" "$proxy_port" &
proxy_pid=$!
for _ in {1..100}; do
  if [[ -s "$proxy_port" ]]; then break; fi
  kill -0 "$proxy_pid"
  sleep 0.05
done
test -s "$proxy_port"
origin="https://127.0.0.1:$(cat "$proxy_port")"
https=(curl --cacert "$certificate")

image="$project:local"
{
  printf 'CROSSCLAUSE_IMAGE=%s\nCROSSCLAUSE_ORIGIN=%s\nCROSSCLAUSE_WEB_PORT=%s\n' "$image" "$origin" "$port"
  for setting in CROSSCLAUSE_DB_ADMIN_PASSWORD CROSSCLAUSE_MIGRATOR_PASSWORD CROSSCLAUSE_AUTH_PASSWORD CROSSCLAUSE_APP_PASSWORD CROSSCLAUSE_AUTH_SECRET; do
    printf '%s=%s\n' "$setting" "$(openssl rand -hex 32)"
  done
  if [[ -n "$pdf_image" ]]; then printf 'CROSSCLAUSE_PDF_IMAGE=%s\n' "$pdf_image"; fi
} > "$fixture"

if [[ -n "$pdf_image" ]]; then docker build -f Dockerfile.pdf --tag "$pdf_image" .; fi
docker build --tag "$image" .
trap 'clean_up; docker image rm "$image" >/dev/null' EXIT
expect_missing_secret() {
  local service=$1 setting=$2 startup_output
  shift 2
  if startup_output=$(docker run --rm --network none "$@" "$image" "$service" 2>&1); then
    printf '%s unexpectedly started without %s\n' "$service" "$setting" >&2
    return 1
  fi
  case "$startup_output" in
    *"Missing required secret $setting"*) ;;
    *) printf '%s\n' "$startup_output" >&2; return 1 ;;
  esac
}
expect_missing_secret web CROSSCLAUSE_AUTH_SECRET
if [[ "$mode" != "--benchmark" ]]; then
  smoke_auth_secret=$(openssl rand -hex 32)
  expect_missing_secret web CROSSCLAUSE_AUTH_PASSWORD --env "CROSSCLAUSE_AUTH_SECRET=$smoke_auth_secret"
  expect_missing_secret web CROSSCLAUSE_APP_PASSWORD --env "CROSSCLAUSE_AUTH_SECRET=$smoke_auth_secret" \
    --env 'CROSSCLAUSE_AUTH_DATABASE_URL=postgresql://crossclause_auth_app:synthetic@127.0.0.1/crossclause'
  expect_missing_secret integrity-worker CROSSCLAUSE_APP_PASSWORD
  expect_missing_secret provision-owner CROSSCLAUSE_MIGRATOR_PASSWORD
fi
if [[ "$mode" == "--benchmark" ]]; then
  cat > "$resource_limits" <<'YAML'
services:
  db:
    cpuset: "0-3"
    mem_limit: 6000000000
    memswap_limit: 6000000000
  web:
    cpuset: "0-3"
    mem_limit: 1500000000
    memswap_limit: 1500000000
  integrity-worker:
    cpuset: "0-3"
    mem_limit: 500000000
    memswap_limit: 500000000
YAML
  compose+=(--file "$resource_limits")
fi
"${compose[@]}" config --quiet
"${compose[@]}" up -d --wait --wait-timeout 90
"${compose[@]}" port web 3000 > "$upstream_address"
test "$("${https[@]}" -fsS -o /dev/null -w '%{http_code}' "$origin/api/ready")" = 204
db_fixture=(exec -T db psql -X -q -v ON_ERROR_STOP=1 -d crossclause -U postgres)
if [[ "$mode" == "--benchmark" ]]; then
  export CROSSCLAUSE_FIXTURE_PASSWORD="Aa1!$(openssl rand -hex 24)"
  fixture_hash=$(node --input-type=module -e 'import { hashPassword } from "better-auth/crypto"; console.log(await hashPassword(process.env.CROSSCLAUSE_FIXTURE_PASSWORD))')
  "${compose[@]}" "${db_fixture[@]}" -v contracts="$benchmark_contracts" -v fixture_password_hash="$fixture_hash" < db/test/benchmark-workspace.sql
  CROSSCLAUSE_URL="$origin" CROSSCLAUSE_BENCHMARK_SECONDS="$benchmark_seconds" CROSSCLAUSE_BENCHMARK_WARMUP="$benchmark_warmup" \
    CROSSCLAUSE_BENCHMARK_CONTRACTS="$benchmark_contracts" node tests/performance/workspace-browser.mjs "${compose[@]}"
  exit
fi
"${compose[@]}" "${db_fixture[@]}" -c 'REVOKE SELECT ON crossclause.project_template FROM crossclause_app'
test "$("${https[@]}" -sS -o /dev/null -w '%{http_code}:%{size_download}' "$origin/api/ready")" = '503:0'
"${compose[@]}" "${db_fixture[@]}" -c 'GRANT SELECT ON crossclause.project_template TO crossclause_app'
"${compose[@]}" "${db_fixture[@]}" -c 'REVOKE SELECT ON crossclause_auth.session FROM crossclause_auth_app'
test "$("${https[@]}" -sS -o /dev/null -w '%{http_code}:%{size_download}' "$origin/api/ready")" = '503:0'
"${compose[@]}" "${db_fixture[@]}" -c 'GRANT SELECT ON crossclause_auth.session TO crossclause_auth_app'
test "$("${https[@]}" -fsS -o /dev/null -w '%{http_code}:%{size_download}' "$origin/api/ready")" = '204:0'

test "$("${https[@]}" -fsS -o /dev/null -w '%{redirect_url}' "$origin/")" = "$origin/workspace"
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

export CROSSCLAUSE_FIXTURE_PASSWORD=Synthetic-owner-53
NODE_EXTRA_CA_CERTS="$certificate" node --input-type=module - "$origin" <<'JS'
import assert from "node:assert/strict"
const origin = process.argv[2]
const response = await fetch(origin + "/api/auth/sign-up/email", {
  method: "POST",
  headers: { origin, "content-type": "application/json" },
  body: JSON.stringify({ email: "uninvited@example.test", name: "Synthetic uninvited user", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }),
})
assert(response.status >= 400 && response.status < 500)
JS
test "$("${compose[@]}" "${db_fixture[@]}" -Atc 'SELECT count(*) FROM crossclause.account')" = 0
owner=(run --rm -T --no-deps owner provision-owner owner@example.test "Synthetic Owner" "Synthetic Organisation")
printf '%s\n' "$CROSSCLAUSE_FIXTURE_PASSWORD" | "${compose[@]}" "${owner[@]}"
NODE_EXTRA_CA_CERTS="$certificate" node --input-type=module - "$origin" <<'JS'
import assert from "node:assert/strict"
const origin = process.argv[2]
const response = await fetch(origin + "/api/auth/sign-in/email", {
  method: "POST",
  headers: { origin, "content-type": "application/json" },
  body: JSON.stringify({ email: "owner@example.test", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }),
})
assert.equal(response.status, 200)
assert.deepEqual(await response.json(), { ok: true })
assert(response.headers.getSetCookie().some(cookie => /;\s*httponly(?:;|$)/i.test(cookie) && /;\s*secure(?:;|$)/i.test(cookie)))
JS
"${compose[@]}" run --rm -T --no-deps migrate
restart_fixture=("${compose[@]}")
if [[ -n "$pdf_image" ]]; then
  compose+=(--file compose.pdf.yaml)
  services+=(pdf-renderer)
fi
CROSSCLAUSE_URL="$origin" CROSSCLAUSE_SMOKE_PDF="$pdf_image" CROSSCLAUSE_SMOKE_UPSTREAM="$upstream_address" \
  CROSSCLAUSE_SMOKE_RECOVERY_CODE_FILE="$owner_recovery_code" \
  node tests/browser/compose-restart.mjs "${restart_fixture[@]}"
if [[ -n "$pdf_image" ]]; then
  test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$("${compose[@]}" ps -q pdf-renderer)")" = none
  "${compose[@]}" exec -T pdf-renderer sh -ec '
    test "$(id -u)" -ne 0
    test ! -e /run/secrets/CROSSCLAUSE_APP_PASSWORD
    test ! -e /run/secrets/CROSSCLAUSE_AUTH_SECRET
  '
fi
if printf '%s\n' "$CROSSCLAUSE_FIXTURE_PASSWORD" | "${compose[@]}" run --rm -T --no-deps owner provision-owner \
  second-owner@example.test "Synthetic Second Owner" "Unexpected Organisation"; then
  echo "Provisioning a second owner unexpectedly succeeded" >&2
  exit 1
fi
test "$("${compose[@]}" "${db_fixture[@]}" -Atc 'SELECT count(*) FROM crossclause.account')" = 1
test "$("${compose[@]}" "${db_fixture[@]}" -Atc 'SELECT count(*) FROM crossclause.organisation')" = 1

echo "OPS-001 the hosted stack retained its first owner and the saved contract after a restart."

export_count=1
if [[ -n "$pdf_image" ]]; then export_count=3; fi
bash scripts/test-compose-backup.sh "$fixture" "$project" "$export_count"
