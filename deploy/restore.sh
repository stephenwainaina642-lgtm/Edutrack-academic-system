#!/usr/bin/env bash
# Restores a backup made by backup.sh. THIS REPLACES THE CURRENT DATABASE CONTENTS.
#   ./deploy/restore.sh backups/edutrack-20261224-020000.dump
set -euo pipefail

cd "$(dirname "$0")/.."
FILE="${1:?Give the backup file to restore, for example backups/edutrack-20261224-020000.dump}"
[ -s "$FILE" ] || { echo "No such backup: $FILE" >&2; exit 1; }

read -r -p "This replaces ALL current data with the backup. Type RESTORE to continue: " answer
[ "$answer" = "RESTORE" ] || { echo "Cancelled."; exit 1; }

COMPOSE="docker compose -f docker-compose.prod.yml"
$COMPOSE stop api web
$COMPOSE exec -T db pg_restore -U edutrack -d edutrack --clean --if-exists --no-owner < "$FILE"
$COMPOSE start api web
echo "Restored from $FILE."
