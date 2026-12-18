#!/usr/bin/env bash
# Shared settings for the deploy scripts. Paths can be changed with environment variables.
# shellcheck disable=SC2034 # the variables are used by the scripts that source this file
set -euo pipefail

GH_ROOT="${GH_ROOT:-/srv/gulshan-home}"
GH_ETC="${GH_ETC:-/etc/gulshan-home}"
GH_SOURCE="$GH_ROOT/source"     # git clone of the repository (read-only deploy key)
GH_RELEASES="$GH_ROOT/releases" # one folder per deploy
GH_CURRENT="$GH_ROOT/current"   # symlink to the live release
GH_KEEP_RELEASES="${GH_KEEP_RELEASES:-5}"
GH_PORT="${GH_PORT:-3000}"
GH_HEALTH_URL="${GH_HEALTH_URL:-http://127.0.0.1:$GH_PORT/api/health}"

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
die() {
  log "ERROR: $*"
  exit 1
}

# Loads KEY=value lines from an env file into this shell (values are never printed).
load_env() {
  local file="$1"
  [[ -r "$file" ]] || die "cannot read $file"
  set -a
  # shellcheck disable=SC1090
  . "$file"
  set +a
}

# Waits until the health endpoint answers 200, up to $1 seconds.
wait_healthy() {
  local timeout="${1:-60}" i
  for ((i = 0; i < timeout; i += 2)); do
    if curl -fsS --max-time 5 "$GH_HEALTH_URL" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
}
