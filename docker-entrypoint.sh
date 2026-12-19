#!/bin/sh
# One image, two apps. The APP environment variable chooses which one this container runs:
#
#   APP=backend   (default)  prisma migrate deploy, then the API. SEED_ON_EMPTY is handled by the API itself.
#   APP=frontend             the website, as a prebuilt Next.js "standalone" server. No database, nothing is built at boot.
#
# Anything else is an error. All paths are relative to this script's folder (/app in the image).
set -eu

cd "$(dirname "$0")"

APP="${APP:-backend}"

case "$APP" in
  backend)
    echo "[entrypoint] APP=backend: applying database migrations, then starting the API on ${HOST:-0.0.0.0}:${PORT:-4000}"
    npx prisma migrate deploy --schema backend/prisma/schema.prisma
    exec node backend/dist/main.js
    ;;

  frontend)
    SERVER_DIR="web/frontend"
    if [ ! -f "$SERVER_DIR/server.js" ]; then
      echo "[entrypoint] ERROR: APP=frontend but $SERVER_DIR/server.js is missing. This image was not built with the website in it." >&2
      exit 1
    fi
    # The standalone server does not include the static files or public/ on its own. The Dockerfile puts them next to
    # it; if either is somehow missing, fill it in from a plain build output when there is one, and stop clearly if not.
    if [ ! -d "$SERVER_DIR/.next/static" ]; then
      if [ -d frontend/.next/static ]; then
        mkdir -p "$SERVER_DIR/.next" && cp -R frontend/.next/static "$SERVER_DIR/.next/static"
      else
        echo "[entrypoint] ERROR: $SERVER_DIR/.next/static is missing, so the website would have no CSS or JavaScript." >&2
        exit 1
      fi
    fi
    if [ ! -d "$SERVER_DIR/public" ]; then
      if [ -d frontend/public ]; then cp -R frontend/public "$SERVER_DIR/public"; else mkdir -p "$SERVER_DIR/public"; fi
    fi
    export HOSTNAME="0.0.0.0"
    export PORT="${PORT:-4000}"
    echo "[entrypoint] APP=frontend: starting the website (prebuilt standalone server) on $HOSTNAME:$PORT"
    exec node "$SERVER_DIR/server.js"
    ;;

  *)
    echo "[entrypoint] ERROR: unknown APP value '$APP'. Use APP=backend (default) or APP=frontend." >&2
    exit 1
    ;;
esac
