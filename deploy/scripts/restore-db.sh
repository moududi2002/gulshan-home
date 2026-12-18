#!/usr/bin/env bash
# Restores an encrypted backup into a database. Used for the monthly restore test (into a
# scratch database) and, in a real emergency, into production.
# Usage: RESTORE_CONFIRM=<target-db-name> deploy/scripts/restore-db.sh <backup.dump.age> <age-identity-file> <target-database-url>
# The target is wiped first (--clean). RESTORE_CONFIRM must repeat the target database name.
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"

FILE="${1:-}" IDENTITY="${2:-}" TARGET="${3:-}"
[[ -f "$FILE" && -f "$IDENTITY" && -n "$TARGET" ]] ||
  die "usage: RESTORE_CONFIRM=<db> restore-db.sh <backup.dump.age> <identity-file> <target-url>"
DBNAME="$(psql "$TARGET" -Atc 'select current_database()')" || die "cannot connect to the target"
[[ "${RESTORE_CONFIRM:-}" == "$DBNAME" ]] || die "set RESTORE_CONFIRM=$DBNAME to confirm wiping it"

if [[ -f "$FILE.sha256" ]]; then
  (cd "$(dirname "$FILE")" && sha256sum --check --quiet "$(basename "$FILE").sha256") || die "checksum mismatch"
fi

log "restoring $(basename "$FILE") into $DBNAME"
age --decrypt --identity "$IDENTITY" "$FILE" |
  pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error --dbname="$TARGET"
ORDERS="$(psql "$TARGET" -Atc 'select count(*) from orders')"
MIGRATIONS="$(psql "$TARGET" -Atc 'select count(*) from drizzle.__drizzle_migrations' 2>/dev/null || echo '?')"
log "restored: $ORDERS orders, $MIGRATIONS migrations recorded"
log "next: run scripts/db/app-role.sql again so the app role gets its grants back"
