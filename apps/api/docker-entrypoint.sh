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

# Optional first-time setup: when both settings exist, create the platform administrator (only if missing).
if [ -n "${SUPERADMIN_EMAIL:-}" ] && [ -n "${SUPERADMIN_PASSWORD:-}" ]; then
  SUPERADMIN_ONLY_IF_MISSING=1 node dist/prisma/createSuperAdmin.js || echo "Could not create the platform administrator (see the message above). Continuing." >&2
  echo "WARNING: SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD are still set. Sign in, then delete both settings so the password is not left in your hosting dashboard." >&2
fi

echo "Starting EduTrack API..."
exec node dist/src/index.js
