#!/bin/sh
# Applies database migrations, then starts the API. Stops with a clear message if it cannot.
set -eu

if ! ls prisma/migrations 2>/dev/null | grep -qv 'migration_lock.toml'; then
  cat >&2 <<'MSG'
EduTrack cannot start: this image has no database migrations.

Create them once on your development computer, then commit them:
  npm run db:migrate -w apps/api -- --name init
  git add apps/api/prisma/migrations
  git commit -m "Add database migrations" && git push

Then pull on the server and rebuild:  docker compose -f docker-compose.prod.yml up -d --build
MSG
  exit 1
fi

echo "Applying database migrations..."
npx prisma migrate deploy

echo "Starting EduTrack API..."
exec node dist/src/index.js
