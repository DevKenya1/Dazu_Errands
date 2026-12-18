# syntax=docker/dockerfile:1
# Dazu Errands API.  Build from the REPO ROOT so shared/ is part of the build context:
#   docker build -f backend/Dockerfile -t dazu-backend .

FROM node:22-bookworm-slim AS base
# Prisma's engine needs OpenSSL
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ---------- build: install everything, bundle our code into backend/dist ----------
FROM base AS build
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY backend/prisma backend/prisma
RUN npm ci -w backend
COPY shared shared
COPY backend backend
RUN npm run build -w backend

# ---------- runtime: production dependencies only, runs as the non-root "node" user ----------
FROM base AS runtime
ENV NODE_ENV=production \
    PORT=4000 \
    UPLOAD_DIR=/data/uploads
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY backend/prisma backend/prisma
RUN npm ci -w backend --omit=dev && npm cache clean --force
COPY shared shared
COPY --from=build /app/backend/dist backend/dist
# Uploads (ID photos, delivery proof) go here. Mount a persistent volume on /data/uploads or they vanish on redeploy.
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Apply database migrations, then start the API (migrations are idempotent, so every start is safe).
CMD ["sh", "-c", "npx prisma migrate deploy --schema backend/prisma/schema.prisma && exec node backend/dist/main.js"]