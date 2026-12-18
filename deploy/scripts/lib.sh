#!/usr/bin/env bash
# Shared settings for the deploy scripts. Paths can be changed with environment variables.
# shellcheck disable=SC2034 # the variables are used by the scripts that source this file
set -euo pipefail

export GH_ROOT="${GH_ROOT:-/srv/gulshan-home}" # ecosystem.config.cjs starts apps from $GH_ROOT/current
GH_ETC="${GH_ETC:-/etc/gulshan-home}"
# Optional, non-secret server settings (GH_PORT, GH_BUILD_MEMORY_MB): see deploy/env/deploy.env.example.
if [[ -r "$GH_ETC/deploy.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  . "$GH_ETC/deploy.env"
  set +a
fi
GH_SOURCE="$GH_ROOT/source"     # git clone of the repository (read-only deploy key)
GH_RELEASES="$GH_ROOT/releases" # one folder per deploy
GH_CURRENT="$GH_ROOT/current"   # symlink to the live release
GH_KEEP_RELEASES="${GH_KEEP_RELEASES:-5}"
export GH_PORT="${GH_PORT:-3000}" # ecosystem.config.cjs reads it on every (re)load
GH_RUN_AS="${GH_RUN_AS:-}" # when deploying as root: the unprivileged user the app runs as (PM2 uid)
export GH_RUN_AS
GH_BUILD_MEMORY_MB="${GH_BUILD_MEMORY_MB:-}" # caps the build's heap on a server shared with other apps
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

# Starts or reloads both apps from the "current" symlink. PM2 remembers the folder an app was
# first started in; apps started by an older kit point at a fixed release folder and would keep
# running that code after a reload, so those are recreated once.
pm2_apply() {
  local cwd
  cwd="$(pm2 jlist 2>/dev/null | node -e '
    let s = "";
    process.stdin.on("data", (d) => (s += d)).on("end", () => {
      let list = [];
      try { list = JSON.parse(s); } catch {}
      const app = list.find((p) => p.name === "gh-web");
      process.stdout.write(app ? String(app.pm2_env.pm_cwd || "") : "");
    });')"
  if [[ -n "$cwd" && "$cwd" != "$GH_CURRENT" ]]; then
    log "recreating PM2 apps (they ran from $cwd)"
    pm2 delete gh-web gh-worker >/dev/null 2>&1 || true
  fi
  (cd "$GH_CURRENT" && pm2 startOrReload ecosystem.config.cjs --update-env)
}
