#!/usr/bin/env bash
# shellcheck disable=SC2012 # release folder names are timestamps we create
# Deploys one git ref (tag, branch or commit) as a new release, with a backup first.
# Usage: deploy/scripts/deploy.sh <git-ref>        e.g. deploy/scripts/deploy.sh main
# Order: fetch → build in a new folder → back up the database → migrate → switch → reload →
# health check. If the new release is not healthy, the previous one is put back.
# Migrations are forward-only: a rollback restores the code, not the schema (see runbook).
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"

REF="${1:-}"
[[ -n "$REF" ]] || die "usage: deploy.sh <git-ref>"
[[ -d "$GH_SOURCE/.git" ]] || die "no git clone at $GH_SOURCE (see docs/deployment.md)"

log "fetching $REF"
git -C "$GH_SOURCE" fetch --tags --prune origin
COMMIT="$(git -C "$GH_SOURCE" rev-parse --verify "origin/$REF^{commit}" 2>/dev/null ||
  git -C "$GH_SOURCE" rev-parse --verify "$REF^{commit}")" || die "unknown ref $REF"
STAMP="$(date '+%Y%m%d-%H%M%S')"
RELEASE="$GH_RELEASES/$STAMP-${COMMIT:0:7}"
mkdir -p "$RELEASE"
git -C "$GH_SOURCE" archive "$COMMIT" | tar -x -C "$RELEASE"
echo "$COMMIT" >"$RELEASE/REVISION"
log "release $RELEASE"

cd "$RELEASE"
log "installing dependencies"
pnpm install --frozen-lockfile --prefer-offline

log "building"
(
  load_env "$GH_ETC/app.env"
  if [[ -n "$GH_BUILD_MEMORY_MB" ]]; then export NODE_OPTIONS="--max-old-space-size=$GH_BUILD_MEMORY_MB"; fi
  NEXT_TELEMETRY_DISABLED=1 pnpm build
)

if [[ -n "$GH_RUN_AS" ]]; then
  # Built as root (the server's PM2 runs as root); the app runs as $GH_RUN_AS. It reads the
  # release and writes only inside .next (page and image cache). node_modules stays root's:
  # pnpm hard-links it to root's store, so changing its owner would change the store too.
  chown -R "$GH_RUN_AS:$GH_RUN_AS" "$RELEASE/.next"
fi

log "backing up the database before migrating"
"$SCRIPT_DIR/backup-db.sh" "pre-deploy-${COMMIT:0:7}"

log "applying migrations"
(
  load_env "$GH_ETC/migrate.env"
  pnpm db:migrate
)

PREVIOUS="$(readlink -f "$GH_CURRENT" 2>/dev/null || true)"
ln -sfn "$RELEASE" "$GH_CURRENT.new" && mv -T "$GH_CURRENT.new" "$GH_CURRENT"
log "switched current → $RELEASE"

cd "$GH_CURRENT"
pm2_apply

if wait_healthy 90; then
  pm2 save >/dev/null
  log "healthy: $(curl -fsS "$GH_HEALTH_URL")"
else
  log "new release is not healthy"
  if [[ -n "$PREVIOUS" && -d "$PREVIOUS" ]]; then
    ln -sfn "$PREVIOUS" "$GH_CURRENT.new" && mv -T "$GH_CURRENT.new" "$GH_CURRENT"
    pm2_apply
    die "rolled back to $PREVIOUS. Check: pm2 logs gh-web --lines 100"
  fi
  die "no previous release to go back to. Check: pm2 logs gh-web --lines 100"
fi

# Keep the newest releases only (never the live one).
mapfile -t OLD < <(ls -1dt "$GH_RELEASES"/*/ | tail -n +"$((GH_KEEP_RELEASES + 1))")
for d in "${OLD[@]}"; do
  [[ "$(readlink -f "$d")" == "$(readlink -f "$GH_CURRENT")" ]] && continue
  rm -rf -- "$d"
done
log "done: ${COMMIT:0:7} is live"
