#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only

retention_directory_version() {
  local marker=$1 version
  [[ -f "$marker" && ! -L "$marker" ]] || return 1
  for version in 1 2 3; do
    if printf 'crossclause-retention-directory-%s\n' "$version" | cmp -s -- "$marker" -; then
      printf '%s\n' "$version"
      return 0
    fi
  done
  return 1
}
