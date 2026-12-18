#!/usr/bin/env bash
# shellcheck disable=SC2012 # release folder names are timestamps we create
# Puts the previous release back (code only; the database schema stays as it is).
# Usage: deploy/scripts/rollback.sh [release-folder]   (default: the one before current)
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"

LIVE="$(readlink -f "$GH_CURRENT")"
TARGET="${1:-}"
if [[ -z "$TARGET" ]]; then
  TARGET="$(ls -1dt "$GH_RELEASES"/*/ | sed 's:/$::' | grep -vxF "$LIVE" | head -n 1 || true)"
fi
[[ -n "$TARGET" && -d "$TARGET" ]] || die "no earlier release found"
log "rolling back $LIVE → $TARGET"
ln -sfn "$TARGET" "$GH_CURRENT.new" && mv -T "$GH_CURRENT.new" "$GH_CURRENT"
cd "$GH_CURRENT"
pm2 startOrReload ecosystem.config.cjs --update-env
wait_healthy 90 || die "the old release is not healthy either: pm2 logs gh-web --lines 100"
pm2 save >/dev/null
log "live: $TARGET ($(cat REVISION 2>/dev/null || echo unknown))"
