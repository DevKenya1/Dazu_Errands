# syntax=docker/dockerfile:1
# Dazu Errands: ONE image that can run EITHER app. Build context = repo root:
#   docker build -t dazu .
#
#   APP=backend   (default) the API: runs "prisma migrate deploy", then starts it. Needs DATABASE_URL, JWT_SECRET, ...
#   APP=frontend            the website: a prebuilt Next.js standalone server. Needs no database and builds nothing at boot.
#
# Everything is built here, at image build time. Nothing is compiled when the container starts.
# (backend/Dockerfile and frontend/Dockerfile still exist and build one app each.)

FROM node:22-bookworm-slim AS base
# Prisma's engine needs OpenSSL
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ---------- backend build: install everything, bundle our code (and shared/) into backend/dist ----------
FROM base AS backend-build
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY backend/prisma backend/prisma
RUN npm ci -w backend
COPY shared shared
COPY backend backend
RUN npm run build -w backend

# ---------- frontend build: Next.js "standalone" output ----------
FROM base AS frontend-build
# Baked into the website's JavaScript at build time. Set here (not in a .env file: .dockerignore excludes .env*).
# Override with: docker build --build-arg NEXT_PUBLIC_API_URL=https://your-api .
ARG NEXT_PUBLIC_API_URL=https://errands-api.mkontech.app
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
RUN test -n "$NEXT_PUBLIC_API_URL" || (echo "NEXT_PUBLIC_API_URL must not be empty" && exit 1)
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci -w frontend
COPY shared shared
COPY frontend frontend
RUN npm run build -w frontend

# ---------- runtime: both apps, production dependencies only, non-root "node" user ----------
FROM base AS runtime
ENV NODE_ENV=production \
    PORT=4000 \
    HOST=0.0.0.0 \
    UPLOAD_DIR=/data/uploads
# backend
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY backend/prisma backend/prisma
RUN npm ci -w backend --omit=dev && npm cache clean --force
COPY shared shared
COPY --from=backend-build /app/backend/dist backend/dist
# frontend: kept in its own folder (web/) so its node_modules never mix with the backend's.
# The standalone server needs the static files and public/ placed next to it.
COPY --from=frontend-build --chown=node:node /app/frontend/.next/standalone web
COPY --from=frontend-build --chown=node:node /app/frontend/.next/static web/frontend/.next/static
COPY --from=frontend-build --chown=node:node /app/frontend/public web/frontend/public
# entrypoint: picks the app from the APP variable
COPY docker-entrypoint.sh docker-entrypoint.sh
RUN chmod 755 docker-entrypoint.sh
# Uploads (ID photos, delivery proof) go here. Mount a persistent volume on /data/uploads or they vanish on redeploy.
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
EXPOSE 4000
# Checks the right thing for whichever app this container runs: the API's /health, or the website's /offline page.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "const p=process.env.PORT||4000,path=process.env.APP==='frontend'?'/offline':'/api/v1/health';fetch('http://127.0.0.1:'+p+path).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/app/docker-entrypoint.sh"]
