#!/usr/bin/env bash
# Starts PostgreSQL data and the API with demo data, for phone tests on a CI machine.
# Needs DB_ADMIN: a superuser connection to the server's "postgres" database.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
: "${DB_ADMIN:?Set DB_ADMIN to a superuser connection string}"
APP_PASSWORD=phone-tests-app-password
url_for() { node -e 'const u=new URL(process.argv[1]); u.pathname="/strop_phone"; if (process.argv[2]) { u.username="strop_app"; u.password=process.argv[2]; } console.log(u.toString())' "$DB_ADMIN" "${1:-}"; }
psql "$DB_ADMIN" -qc "DROP DATABASE IF EXISTS strop_phone WITH (FORCE)" -c "CREATE DATABASE strop_phone"
export DATABASE_OWNER_URL=$(url_for) DATABASE_APP_PASSWORD=$APP_PASSWORD
# Early afternoon in the demo shop at any hour, so the screens always show a day in progress.
export SEED_ZONE=$("$ROOT/tools/dev/midday-zone.sh") SEED_EVERY_DAY=1
node "$ROOT/apps/api/dist/scripts/migrate.js"
node "$ROOT/apps/api/dist/scripts/seed.js"
DATABASE_URL=$(url_for "$APP_PASSWORD") PORT=4000 NODE_ENV=development CORS_ORIGINS="*" \
  nohup node "$ROOT/apps/api/dist/index.js" > /tmp/strop-api.log 2>&1 &
for i in $(seq 1 30); do curl -sf http://localhost:4000/health > /dev/null && { echo "API is up"; exit 0; }; sleep 1; done
cat /tmp/strop-api.log
exit 1
