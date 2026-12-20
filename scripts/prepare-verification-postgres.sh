#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

image=docker.io/library/postgres:19.0-trixie@sha256:ffa9a6909478743bc0d0ad74a0540bba05b2986730665aa4ad8b092ec0422553

if [[ "$#" -eq 0 ]]; then
  printf '%s\n' "$image"
  exit 0
fi
if [[ "$#" -ne 1 || "$1" != "--prepare" ]]; then
  echo "Usage: bash scripts/prepare-verification-postgres.sh [--prepare]" >&2
  exit 2
fi
if docker image inspect "$image" >/dev/null 2>&1; then
  exit 0
fi

for attempt in 1 2 3; do
  if docker pull "$image"; then
    docker image inspect "$image" >/dev/null
    exit 0
  fi
  if [[ "$attempt" -lt 3 ]]; then
    printf 'PostgreSQL image pull failed on attempt %s of 3. Retrying.\n' "$attempt" >&2
    sleep "$((attempt * 3))"
  fi
done
echo "The pinned PostgreSQL verification image could not be prepared." >&2
exit 1
