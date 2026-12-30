#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
set -euo pipefail

if [[ "$#" -lt 1 || ! -d "$1" ]]; then
  echo "Usage: bash scripts/backup-installation.sh EXISTING_BACKUP_DIRECTORY [COMPOSE_OPTIONS...]" >&2
  exit 2
fi

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
destination=$(cd -- "$1" && pwd -P)
shift
compose=(docker compose --project-directory "$root" --file "$root/compose.yaml" "$@")

# Docker quotes each value before emitting it, so data from one setting cannot introduce a second setting.
web_format=$(cat <<'TEMPLATE'
{{- printf "image=%q\nimage_id=%q\nproject=%q\n" .Config.Image .Image (index .Config.Labels "com.docker.compose.project") -}}
{{- $pdf := false -}}
{{- range .Config.Env -}}
  {{- $chunks := split . "=" -}}
  {{- $key := index $chunks 0 -}}
  {{- if eq $key "CROSSCLAUSE_ORIGIN" -}}{{- printf "origin=%q\n" (join (slice $chunks 1) "=") -}}{{- end -}}
  {{- if eq $key "CROSSCLAUSE_LOCAL_CHAT" -}}{{- printf "chat=%q\n" (join (slice $chunks 1) "=") -}}{{- end -}}
  {{- if eq $key "CROSSCLAUSE_DISPUTE_SIMULATION" -}}{{- printf "simulation=%q\n" (join (slice $chunks 1) "=") -}}{{- end -}}
  {{- if eq $key "CROSSCLAUSE_EXPERIENCE_GENERATOR" -}}{{- printf "generator=%q\n" (join (slice $chunks 1) "=") -}}{{- end -}}
  {{- if eq $key "CROSSCLAUSE_SEMANTIC_REVIEW" -}}{{- printf "semantic=%q\n" (join (slice $chunks 1) "=") -}}{{- end -}}
  {{- if eq $key "CROSSCLAUSE_NEGOTIATION" -}}{{- printf "negotiation=%q\n" (join (slice $chunks 1) "=") -}}{{- end -}}
  {{- if eq $key "CROSSCLAUSE_DEAL_CONSISTENCY" -}}{{- printf "deal=%q\n" (join (slice $chunks 1) "=") -}}{{- end -}}
  {{- if eq $key "CROSSCLAUSE_LEGAL_RESEARCH" -}}{{- printf "legal=%q\n" (join (slice $chunks 1) "=") -}}{{- end -}}
  {{- if eq $key "CROSSCLAUSE_ONLINE_RESEARCH" -}}{{- printf "research=%q\n" (join (slice $chunks 1) "=") -}}{{- end -}}
  {{- if eq $key "CROSSCLAUSE_PDF_SOCKET" -}}{{- $pdf = ne (join (slice $chunks 1) "=") "" -}}{{- end -}}
{{- end -}}
{{- $companies := false -}}
{{- range .Mounts -}}
  {{- if eq .Destination "/run/secrets/CROSSCLAUSE_COMPANIES_HOUSE_API_KEY" -}}{{- $companies = true -}}{{- end -}}
{{- end -}}
{{- printf "pdf=%q\ncompanies=%q\n" (printf "%t" $pdf) (printf "%t" $companies) -}}
{{- $bindings := index .HostConfig.PortBindings "3000/tcp" -}}
{{- if .State.Running -}}{{- $bindings = index .NetworkSettings.Ports "3000/tcp" -}}{{- end -}}
{{- range $bindings -}}
  {{- printf "bind=%q\n" .HostIp -}}
  {{- if .HostPort -}}{{- printf "port=%q\n" .HostPort -}}{{- else -}}{{- printf "port=%q\n" "0" -}}{{- end -}}
{{- end -}}
TEMPLATE
)
image_format='{{printf "image=%q\nimage_id=%q\n" .Config.Image .Image}}'
image_pattern='^[A-Za-z0-9][A-Za-z0-9._:/@-]*$'
origin_pattern='^https?://([A-Za-z0-9][A-Za-z0-9.-]*|\[[0-9A-Fa-f:.]+\])(:[0-9]{1,5})?$'

field() {
  local raw
  raw=$(sed -n "s/^$1=//p" <<< "$2")
  [[ "$raw" == \"*\" && "$raw" != *$'\n'* && ${#raw} -gt 2 ]] || return 1
  printf '%s\n' "${raw:1:${#raw}-2}"
}

capture_settings() {
  local target=$1 web_id db_id renderer_id= web_raw db_raw renderer_raw
  local web_image web_image_id db_image db_image_id pdf_image pdf_image_id
  local project origin chat research=0 legal=0 simulation=0 generator=0 semantic=0 negotiation=0 deal=0 bind port pdf companies

  web_id=$("${compose[@]}" ps --all --quiet web 2>/dev/null) || return 1
  db_id=$("${compose[@]}" ps --quiet db 2>/dev/null) || return 1
  [[ "$web_id" =~ ^[0-9a-f]{64}$ && "$db_id" =~ ^[0-9a-f]{64}$ ]] || return 1
  web_raw=$(docker container inspect --format "$web_format" "$web_id" 2>/dev/null) || return 1
  db_raw=$(docker container inspect --format "$image_format" "$db_id" 2>/dev/null) || return 1

  web_image=$(field image "$web_raw") && web_image_id=$(field image_id "$web_raw") &&
    db_image=$(field image "$db_raw") && db_image_id=$(field image_id "$db_raw") &&
    project=$(field project "$web_raw") && origin=$(field origin "$web_raw") && chat=$(field chat "$web_raw") &&
    bind=$(field bind "$web_raw") && port=$(field port "$web_raw") &&
    pdf=$(field pdf "$web_raw") && companies=$(field companies "$web_raw") || return 1
  # Features absent from older installations remain off after recovery.
  if grep -q '^generator=' <<< "$web_raw"; then
    generator=$(field generator "$web_raw") || return 1
  fi
  if grep -q '^semantic=' <<< "$web_raw"; then
    semantic=$(field semantic "$web_raw") || return 1
  fi
  if grep -q '^negotiation=' <<< "$web_raw"; then
    negotiation=$(field negotiation "$web_raw") || return 1
  fi
  if grep -q '^deal=' <<< "$web_raw"; then
    deal=$(field deal "$web_raw") || return 1
  fi
  if grep -q '^simulation=' <<< "$web_raw"; then
    simulation=$(field simulation "$web_raw") || return 1
  fi
  if grep -q '^legal=' <<< "$web_raw"; then
    legal=$(field legal "$web_raw") || return 1
  fi
  if grep -q '^research=' <<< "$web_raw"; then
    research=$(field research "$web_raw") || return 1
  fi
  [[ "$web_image" =~ $image_pattern && "$db_image" =~ $image_pattern &&
    "$web_image_id" =~ ^sha256:[0-9a-f]{64}$ && "$db_image_id" =~ ^sha256:[0-9a-f]{64}$ &&
    "$project" =~ ^[a-z0-9][a-z0-9_-]*$ && "$origin" =~ $origin_pattern && "$chat" =~ ^[01]$ && "$research" =~ ^[01]$ && "$legal" =~ ^[01]$ && "$simulation" =~ ^[01]$ && "$generator" =~ ^[01]$ && "$semantic" =~ ^[01]$ && "$negotiation" =~ ^[01]$ && "$deal" =~ ^[01]$ &&
    "$bind" == 127.0.0.1 && "$port" =~ ^[0-9]{1,5}$ && "$pdf" =~ ^(true|false)$ && "$companies" =~ ^(true|false)$ ]] || return 1
  ((10#$port <= 65535)) || return 1

  printf 'CROSSCLAUSE_IMAGE=%s\nCROSSCLAUSE_ORIGIN=%s\nCROSSCLAUSE_WEB_PORT=%s\nCROSSCLAUSE_LOCAL_CHAT=%s\nCROSSCLAUSE_ONLINE_RESEARCH=%s\nCROSSCLAUSE_LEGAL_RESEARCH=%s\nCROSSCLAUSE_DISPUTE_SIMULATION=%s\nCROSSCLAUSE_EXPERIENCE_GENERATOR=%s\nCROSSCLAUSE_SEMANTIC_REVIEW=%s\nCROSSCLAUSE_NEGOTIATION=%s\nCROSSCLAUSE_DEAL_CONSISTENCY=%s\n' \
    "$web_image" "$origin" "$port" "$chat" "$research" "$legal" "$simulation" "$generator" "$semantic" "$negotiation" "$deal" > "$target/installation.env" || return 1
  printf 'format=crossclause-compose-settings-1\ncompose_project=%s\nweb_image_id=%s\ndatabase_image=%s\ndatabase_image_id=%s\npdf=%s\ncompanies_house=%s\n' \
    "$project" "$web_image_id" "$db_image" "$db_image_id" "$pdf" "$companies" > "$target/installation-info.txt" || return 1

  if [[ "$pdf" == true ]]; then
    renderer_id=$(docker container ls --all --quiet --no-trunc --filter "label=com.docker.compose.project=$project" \
      --filter label=com.docker.compose.service=pdf-renderer --filter label=com.docker.compose.oneoff=False 2>/dev/null) || return 1
    [[ "$renderer_id" =~ ^[0-9a-f]{64}$ ]] || return 1
    renderer_raw=$(docker container inspect --format "$image_format" "$renderer_id" 2>/dev/null) || return 1
    pdf_image=$(field image "$renderer_raw") && pdf_image_id=$(field image_id "$renderer_raw") || return 1
    [[ "$pdf_image" =~ $image_pattern && "$pdf_image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || return 1
    printf 'CROSSCLAUSE_PDF_IMAGE=%s\n' "$pdf_image" >> "$target/installation.env" || return 1
    printf 'pdf_image_id=%s\n' "$pdf_image_id" >> "$target/installation-info.txt" || return 1
  fi
  printf '%s\n' "$web_id" "$db_id" "$renderer_id" > "$target/containers"
}

umask 077
staging=$(mktemp -d "$destination/.crossclause-installation.XXXXXXXX")
trap 'rm -rf -- "$staging"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -- "$staging/before" "$staging/after"
capture_settings "$staging/before" || fail "Could not capture settings for the selected single-server Crossclause deployment."
backup=$(bash "$root/scripts/backup-database.sh" "$staging" "$@" 2>/dev/null) || fail "Could not complete the PostgreSQL backup."
[[ "$backup" == "$staging/"* && -d "$backup" ]] || fail "The PostgreSQL backup directory is unavailable."
capture_settings "$staging/after" && diff -qr -- "$staging/before" "$staging/after" >/dev/null ||
  fail "The Compose deployment changed during backup. Run a fresh installation backup."
mv -- "$staging/before/installation.env" "$staging/before/installation-info.txt" "$backup/"
(
  cd -- "$backup"
  sha256sum installation.env installation-info.txt > INSTALLATION-SHA256SUMS
)
published="$destination/${backup##*/}"
if [[ -e "$published" || -L "$published" ]]; then
  fail "Backup path already exists."
fi
mv -- "$backup" "$published"
printf '%s\n' "$published"
