# EduTrack API. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t edutrack-api .
FROM node:22-slim

# Prisma needs OpenSSL at build and run time.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install first, so this layer is cached until the dependency files change.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci

COPY apps/api apps/api
RUN npm run db:generate -w apps/api && npm run build -w apps/api

ENV NODE_ENV=production
WORKDIR /app/apps/api
RUN chmod +x docker-entrypoint.sh

# Never run as root.
USER node
EXPOSE 4000
ENTRYPOINT ["./docker-entrypoint.sh"]
