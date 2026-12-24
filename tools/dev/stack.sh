#!/usr/bin/env bash
# A private copy of everything for one developer (or agent): own database, API and web build.
#   tools/dev/stack.sh NAME PORT          fresh database + API on PORT, web build on PORT+1000
#   tools/dev/stack.sh NAME PORT api      restart the API only (keeps the data)
#   tools/dev/stack.sh NAME PORT web      rebuild the web app only
#   tools/dev/stack.sh NAME PORT stop
# The web build is heavy: only one runs at a time on this machine (lock file).
set -euo pipefail
NAME=$1 PORT=$2 WHAT=${3:-all}; WEB=$((PORT + 1000)); ROOT=$(cd "$(dirname "$0")/../.." && pwd); D=/tmp/stack-$NAME; mkdir -p "$D"
ADMIN="postgresql://postgres@localhost:5432/postgres?host=/tmp"; DB=dev_$NAME
export DATABASE_OWNER_URL="postgresql://postgres@localhost:5432/$DB?host=/tmp" DATABASE_APP_PASSWORD="e2e-app-password-123"
stop() { [ -f "$D/$1.pid" ] && kill -- "-$(cat "$D/$1.pid")" 2>/dev/null || true; rm -f "$D/$1.pid"; }
if [ "$WHAT" = stop ]; then stop api; stop web; exit 0; fi
if [ "$WHAT" = all ] || [ "$WHAT" = api ]; then
  stop api
  (cd "$ROOT/packages/domain" && flock /tmp/domain-build.lock npx tsc -p tsconfig.build.json)
  if [ "$WHAT" = all ]; then
    psql "$ADMIN" -qc "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "CREATE DATABASE $DB"
    (cd "$ROOT/apps/api" && flock /tmp/migrate.lock npx tsx src/scripts/migrate.ts && npx tsx src/scripts/seed.ts)
  fi
  (cd "$ROOT/apps/api"
    DATABASE_URL="postgresql://strop_app:$DATABASE_APP_PASSWORD@localhost:5432/$DB?host=/tmp" PORT=$PORT NODE_ENV=development
    export DATABASE_URL PORT NODE_ENV
    # setsid gives it its own process group, so "stop" ends node too. Nothing keeps our stdout open.
    setsid npx tsx src/index.ts > "$D/api.log" 2>&1 < /dev/null &
    echo $! > "$D/api.pid")
  for _ in $(seq 1 40); do curl -sf "http://localhost:$PORT/health" > /dev/null && break; sleep .5; done
  curl -sf "http://localhost:$PORT/health" > /dev/null || { echo "API did not start:"; tail -20 "$D/api.log"; exit 1; }
fi
if [ "$WHAT" = all ] || [ "$WHAT" = web ]; then
  stop web
  (cd "$ROOT/apps/mobile" && mkdir -p "$D/tmp" && TMPDIR="$D/tmp" EXPO_OFFLINE=1 CI=1 EXPO_PUBLIC_API_URL="http://localhost:$PORT" flock /tmp/web-build.lock npx expo export -p web --output-dir "$D/web" > "$D/export.log" 2>&1) || { echo "Web build failed:"; tail -30 "$D/export.log"; exit 1; }
  setsid node "$ROOT/tools/e2e/serve.mjs" "$D/web" "$WEB" > "$D/web.log" 2>&1 < /dev/null &
  echo $! > "$D/web.pid"
  sleep 1
fi
echo "API http://localhost:$PORT  web http://localhost:$WEB  logs $D"
