#!/usr/bin/env bash
# Takes a compressed backup of the EduTrack database and deletes old ones.
# Run from anywhere:   ./deploy/backup.sh
# Schedule it nightly: see DEPLOYMENT.md.
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE="docker compose -f docker-compose.prod.yml"
DEST="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"

mkdir -p "$DEST"
umask 077
FILE="$DEST/edutrack-$(date +%Y%m%d-%H%M%S).dump"

$COMPOSE exec -T db pg_dump -U edutrack -d edutrack --format=custom > "$FILE.partial"

# A backup you have not checked is a hope, not a backup: make sure it can be read back.
if [ ! -s "$FILE.partial" ] || ! $COMPOSE exec -T db pg_restore --list < "$FILE.partial" > /dev/null; then
  rm -f "$FILE.partial"
  echo "Backup FAILED: the file was empty or unreadable." >&2
  exit 1
fi

mv "$FILE.partial" "$FILE"
find "$DEST" -name 'edutrack-*.dump' -mtime +"$KEEP_DAYS" -delete
echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1)). Copy it off this server too."
