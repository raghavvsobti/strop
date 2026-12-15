#!/usr/bin/env bash
# Fresh database, API, web build, then the browser run.
# Locally it uses the PostgreSQL socket in /tmp. CI sets E2E_DB_ADMIN to its own server.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
ADMIN=${E2E_DB_ADMIN:-"postgresql://postgres@localhost:5432/postgres?host=/tmp"}
APP_PASSWORD=${E2E_APP_PASSWORD:-"e2e-app-password-123"}
OWNER_URL=$(node -e 'const u=new URL(process.argv[1]); u.pathname="/strop_e2e"; console.log(u.toString())' "$ADMIN")
APP_URL=$(node -e 'const u=new URL(process.argv[1]); u.pathname="/strop_e2e"; u.username="strop_app"; u.password=process.argv[2]; console.log(u.toString())' "$ADMIN" "$APP_PASSWORD")

psql "$ADMIN" -qc "DROP DATABASE IF EXISTS strop_e2e WITH (FORCE)" -c "CREATE DATABASE strop_e2e"
export DATABASE_OWNER_URL="$OWNER_URL" DATABASE_APP_PASSWORD="$APP_PASSWORD"
(cd "$ROOT/apps/api" && npx tsx src/scripts/migrate.ts && npx tsx src/scripts/seed.ts)

for f in /tmp/strop-api.pid /tmp/strop-web.pid; do [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null || true; done
(cd "$ROOT/apps/api" && npx tsc -p tsconfig.json)
(cd "$ROOT/apps/api" && DATABASE_URL="$APP_URL" PORT=4000 NODE_ENV=development nohup node dist/index.js > /tmp/api.log 2>&1 & echo $! > /tmp/strop-api.pid)
(cd "$ROOT/apps/mobile" && rm -rf dist-web && EXPO_OFFLINE=1 CI=1 EXPO_PUBLIC_API_URL=http://localhost:4000 npx expo export -p web --output-dir dist-web > /tmp/export.log 2>&1)
(cd "$ROOT/apps/mobile" && nohup node "$ROOT/tools/e2e/serve.mjs" dist-web 8081 > /tmp/web.log 2>&1 & echo $! > /tmp/strop-web.pid)

for i in $(seq 1 30); do curl -sf http://localhost:4000/health > /dev/null && break; sleep 1; done
mkdir -p "$ROOT/tools/e2e/shots"
status=0
python3 "$ROOT/tools/e2e/e2e.py" http://localhost:8081 http://localhost:4000 || status=$?
for f in /tmp/strop-api.pid /tmp/strop-web.pid; do [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null || true; done
exit $status
