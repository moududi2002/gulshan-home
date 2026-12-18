#!/usr/bin/env bash
# Encrypted database backup: pg_dump (custom format) → age (public key) → file + checksum.
# Only the public key is on the server; the private key stays with the owner, offline.
# Usage: deploy/scripts/backup-db.sh [label]     (daily timer runs it without a label)
# Settings in /etc/gulshan-home/backup.env:
#   BACKUP_DATABASE_URL   owner-role URL (reads everything)
#   BACKUP_DIR            e.g. /var/backups/gulshan-home
#   BACKUP_AGE_RECIPIENT  age public key (age1...)
#   BACKUP_RETENTION_DAYS default 14
#   BACKUP_RCLONE_REMOTE  optional, e.g. "r2:gulshan-home-backups" for an off-site copy
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
source "$SCRIPT_DIR/lib.sh"

load_env "$GH_ETC/backup.env"
: "${BACKUP_DATABASE_URL:?set in backup.env}" "${BACKUP_DIR:?set in backup.env}" "${BACKUP_AGE_RECIPIENT:?set in backup.env}"
RETENTION="${BACKUP_RETENTION_DAYS:-14}"
LABEL="${1:-daily}"
[[ "$LABEL" =~ ^[A-Za-z0-9._-]+$ ]] || die "label may only use letters, digits, . _ -"

umask 077
mkdir -p "$BACKUP_DIR"
FILE="$BACKUP_DIR/gulshan-home-$(date '+%Y%m%d-%H%M%S')-$LABEL.dump.age"
TMP="$FILE.partial"
trap 'rm -f "$TMP"' EXIT

pg_dump --format=custom --no-owner --no-privileges --dbname="$BACKUP_DATABASE_URL" |
  age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$TMP"
[[ -s "$TMP" ]] || die "backup is empty"
mv "$TMP" "$FILE"
(cd "$BACKUP_DIR" && sha256sum "$(basename "$FILE")" >"$(basename "$FILE").sha256")
log "backup written: $FILE ($(du -h "$FILE" | cut -f1))"

if [[ -n "${BACKUP_RCLONE_REMOTE:-}" ]]; then
  rclone copy --no-traverse "$FILE" "$BACKUP_RCLONE_REMOTE/"
  rclone copy --no-traverse "$FILE.sha256" "$BACKUP_RCLONE_REMOTE/"
  log "copied off-site to $BACKUP_RCLONE_REMOTE"
fi

find "$BACKUP_DIR" -name 'gulshan-home-*.dump.age*' -type f -mtime +"$RETENTION" -delete
log "kept the last $RETENTION days"
