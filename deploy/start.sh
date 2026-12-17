#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
set -eu

read_secret() {
  secret_path="/run/secrets/$1"
  if [ ! -r "$secret_path" ]; then
    printf 'Missing required secret %s\n' "$1" >&2
    return 1
  fi
  value=$(cat "$secret_path")
  case "$value" in
    ''|*[!0-9a-f]*)
      printf 'Expected a hexadecimal secret in %s\n' "$1" >&2
      return 1 ;;
  esac
  if [ "${#value}" -ne 64 ]; then
    printf 'Expected a 64-character secret in %s\n' "$1" >&2
    return 1
  fi
  printf '%s' "$value"
}

case "${1:-}" in
  web)
    if [ -z "${CROSSCLAUSE_AUTH_SECRET:-}" ]; then
      CROSSCLAUSE_AUTH_SECRET=$(read_secret CROSSCLAUSE_AUTH_SECRET)
      export CROSSCLAUSE_AUTH_SECRET
    fi
    if [ -z "${CROSSCLAUSE_AUTH_DATABASE_URL:-}" ]; then
      password=$(read_secret CROSSCLAUSE_AUTH_PASSWORD)
      export CROSSCLAUSE_AUTH_DATABASE_URL="postgresql://crossclause_auth_app:$password@db/crossclause"
    fi
    if [ -z "${CROSSCLAUSE_DATABASE_URL:-}" ]; then
      password=$(read_secret CROSSCLAUSE_APP_PASSWORD)
      export CROSSCLAUSE_DATABASE_URL="postgresql://crossclause_app:$password@db/crossclause"
    fi
    node --input-type=module -e '
      import { authSettings, ConfigurationError } from "./src/server/config.ts"
      try {
        authSettings()
      } catch (error) {
        console.error(error instanceof ConfigurationError ? error.message : "Identity configuration is invalid")
        process.exitCode = 1
      }
    '
    exec node node_modules/next/dist/bin/next start --hostname 0.0.0.0 --port 3000
    ;;
  integrity-worker)
    if [ -z "${CROSSCLAUSE_DATABASE_URL:-}" ]; then
      password=$(read_secret CROSSCLAUSE_APP_PASSWORD)
      export CROSSCLAUSE_DATABASE_URL="postgresql://crossclause_app:$password@db/crossclause"
    fi
    exec node scripts/run-integrity-worker.ts
    ;;
  provision-owner)
    shift
    if [ -z "${CROSSCLAUSE_MIGRATION_DATABASE_URL:-}" ]; then
      password=$(read_secret CROSSCLAUSE_MIGRATOR_PASSWORD)
      export CROSSCLAUSE_MIGRATION_DATABASE_URL="postgresql://crossclause_migrator:$password@db/crossclause"
    fi
    exec node scripts/provision-owner.ts "$@"
    ;;
  *)
    printf 'Expected web, integrity-worker or provision-owner\n' >&2
    exit 2
    ;;
esac
