#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

if [[ "$#" -ne 1 ]]; then
  echo "Usage: bash scripts/test-browser.sh PATH_TO_SCENARIO" >&2
  exit 2
fi

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
work=$(mktemp -d)
container=
server_pid=

cleanup() {
  if [[ -n "$server_pid" ]]; then
    kill -TERM "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  if [[ -n "$container" ]]; then
    docker stop --time 2 "$container" >/dev/null 2>&1 || true
  fi
  rm -r -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

export NEXT_TELEMETRY_DISABLED=1
if [[ -n "${CROSSCLAUSE_EXPECTED_BUILD_ID:-}" ]]; then
  if [[ ! -s .next/BUILD_ID || "$(cat .next/BUILD_ID)" != "$CROSSCLAUSE_EXPECTED_BUILD_ID" ]]; then
    echo "The production bundle does not match the expected verification build." >&2
    exit 2
  fi
elif [[ "${CROSSCLAUSE_BROWSER_BUILD_WEBPACK:-0}" == 1 ]]; then
  pnpm build --webpack
else
  pnpm build
fi

image=$(bash "$root/scripts/prepare-verification-postgres.sh")
container=$(docker run --detach --rm --publish 127.0.0.1::5432 \
  --env POSTGRES_DB=crossclause --env POSTGRES_PASSWORD=crossclause-synthetic-tests \
  --mount "type=bind,source=$root/db,target=/crossclause-db,readonly" "$image")

for ((attempt = 0; attempt < 40; attempt++)); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d crossclause >/dev/null 2>&1; then break; fi
  sleep 0.25
done
docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d crossclause
docker exec "$container" psql -X -v ON_ERROR_STOP=1 -d crossclause -U postgres \
  -f /crossclause-db/test/roles.sql >/dev/null
docker exec "$container" psql -X -v ON_ERROR_STOP=1 -d crossclause -U crossclause_migrator \
  -f /crossclause-db/migrate.sql >/dev/null

address=$(docker port "$container" 5432/tcp)
port=$(node --input-type=module -e '
  import { createServer } from "node:net"
  const listener = createServer().listen(0, "127.0.0.1", () => {
    console.log(listener.address().port)
    listener.close()
  })
')
export CROSSCLAUSE_URL="http://127.0.0.1:$port"
export CROSSCLAUSE_FIXTURE_PASSWORD=Synthetic-owner-53
printf '%s' "$CROSSCLAUSE_FIXTURE_PASSWORD" | \
  CROSSCLAUSE_MIGRATION_DATABASE_URL="postgresql://crossclause_migrator:crossclause-migrator-fixture@$address/crossclause" \
  node scripts/provision-owner.ts owner@example.test "Browser Owner" "Browser Fixture Studio" >/dev/null
fixture_actor=$(
  docker exec "$container" psql -X -At -v ON_ERROR_STOP=1 -d crossclause -U postgres \
    -c "SELECT account_id FROM crossclause.account WHERE display_name = 'Browser Owner'"
)
export CROSSCLAUSE_FIXTURE_ACTOR_ID="$fixture_actor"
export CROSSCLAUSE_FIXTURE_APP_DATABASE_URL="postgresql://crossclause_app:crossclause-adapter-fixture@$address/crossclause"
export CROSSCLAUSE_FIXTURE_AUTH_DATABASE_URL="postgresql://crossclause_auth_app:crossclause-auth-fixture@$address/crossclause"
export CROSSCLAUSE_FIXTURE_SERVER_LOG="$work/server.log"

CROSSCLAUSE_ORIGIN="$CROSSCLAUSE_URL" \
CROSSCLAUSE_AUTH_SECRET=browser-fixture-secret-with-a-long-random-enough-test-value \
CROSSCLAUSE_AUTH_DATABASE_URL="$CROSSCLAUSE_FIXTURE_AUTH_DATABASE_URL" \
CROSSCLAUSE_DATABASE_URL="$CROSSCLAUSE_FIXTURE_APP_DATABASE_URL" \
  node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port "$port" >"$CROSSCLAUSE_FIXTURE_SERVER_LOG" 2>&1 &
server_pid=$!
for ((attempt = 0; attempt < 40; attempt++)); do
  if ! kill -0 "$server_pid" 2>/dev/null; then break; fi
  if curl --silent --fail --output /dev/null "$CROSSCLAUSE_URL/api/ready"; then break; fi
  sleep 0.25
done
if ! kill -0 "$server_pid" 2>/dev/null || ! curl --silent --fail --output /dev/null "$CROSSCLAUSE_URL/api/ready"; then
  cat "$work/server.log" >&2
  exit 1
fi
node "$1" || {
  status=$?
  cat "$work/server.log" >&2
  exit "$status"
}
