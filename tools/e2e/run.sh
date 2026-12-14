#!/usr/bin/env bash
# Fresh database, API, web build, then the browser run.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
PGHOST=${PGHOST:-/tmp}
psql -h "$PGHOST" -U postgres -qc "DROP DATABASE IF EXISTS strop_e2e WITH (FORCE)" -c "CREATE DATABASE strop_e2e"
export DATABASE_OWNER_URL="postgres://postgres@/strop_e2e?host=$PGHOST"
(cd "$ROOT/apps/api" && npx tsx src/scripts/migrate.ts && npx tsx src/scripts/seed.ts)
for f in /tmp/strop-api.pid /tmp/strop-web.pid; do [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null || true; done
fuser -k 4000/tcp 8081/tcp 2>/dev/null || true
(cd "$ROOT/apps/api" && npx tsc -p tsconfig.json)
(cd "$ROOT/apps/api" && DATABASE_URL="postgres://strop_app:strop_app@/strop_e2e?host=$PGHOST" PORT=4000 NODE_ENV=development nohup node dist/index.js > /tmp/api.log 2>&1 & echo $! > /tmp/strop-api.pid)
(cd "$ROOT/apps/mobile" && rm -rf dist-web && EXPO_OFFLINE=1 CI=1 EXPO_PUBLIC_API_URL=http://localhost:4000 npx expo export -p web --output-dir dist-web > /tmp/export.log 2>&1)
(cd "$ROOT/apps/mobile" && nohup node "$ROOT/tools/e2e/serve.mjs" dist-web 8081 > /tmp/web.log 2>&1 & echo $! > /tmp/strop-web.pid)
sleep 2
mkdir -p "$ROOT/tools/e2e/shots"
python3 "$ROOT/tools/e2e/e2e.py" http://localhost:8081 http://localhost:4000
