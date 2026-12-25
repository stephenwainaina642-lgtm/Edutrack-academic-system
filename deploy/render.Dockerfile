# One image that serves both the web app and the API. Used by Render (see render.yaml).
# Build from the repository root:  docker build -f deploy/render.Dockerfile -t edutrack-render .
FROM node:22-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci

COPY apps/api apps/api
COPY apps/web apps/web
RUN npm run db:generate -w apps/api \
 && npm run build -w apps/api \
 && npm run build -w apps/web

ENV NODE_ENV=production \
    WEB_DIST=/app/apps/web/dist

WORKDIR /app/apps/api
RUN chmod +x docker-entrypoint.sh

# Never run as root.
USER node
EXPOSE 10000
ENTRYPOINT ["./docker-entrypoint.sh"]
