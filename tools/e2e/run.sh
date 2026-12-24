#!/usr/bin/env bash
# The whole app in a browser: one web build, then each area against its own fresh copy of the demo salon.
#   tools/e2e/run.sh                all areas
#   tools/e2e/run.sh chair shop     only these
# Locally it uses the PostgreSQL socket in /tmp. CI sets E2E_DB_ADMIN to its own server.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
ADMIN=${E2E_DB_ADMIN:-"postgresql://postgres@localhost:5432/postgres?host=/tmp"}
APP_PASSWORD=${E2E_APP_PASSWORD:-"e2e-app-password-123"}
AREAS=("$@"); [ $# -gt 0 ] || AREAS=(customer chair shop console account)
db_url() { node -e 'const u=new URL(process.argv[1]); u.pathname="/"+process.argv[2]; if(process.argv[3]){u.username="strop_app";u.password=process.argv[3]} console.log(u.toString())' "$ADMIN" "$1" "${2:-}"; }
# It is always early afternoon in the demo shop, so runs pass at any hour and on any day.
export SEED_ZONE=${SEED_ZONE:-$("$ROOT/tools/dev/midday-zone.sh")} SEED_EVERY_DAY=1 SEED_QUIET=1
echo "Demo shop clock: $SEED_ZONE"
export E2E_API=http://localhost:4000 E2E_WEB=http://localhost:8081
SHOTS="$ROOT/tools/e2e/shots"; rm -rf "$SHOTS"; mkdir -p "$SHOTS"; LOGS=$(mktemp -d)
api=""; web=""
stop() { [ -n "$1" ] && kill -- "-$1" 2>/dev/null || true; }
trap 'stop "$api"; stop "$web"' EXIT

(cd "$ROOT/packages/domain" && npx tsc -p tsconfig.build.json)
psql "$ADMIN" -qc "DROP DATABASE IF EXISTS strop_e2e_base WITH (FORCE)" -c "CREATE DATABASE strop_e2e_base"
(cd "$ROOT/apps/api" && export DATABASE_OWNER_URL=$(db_url strop_e2e_base) DATABASE_APP_PASSWORD="$APP_PASSWORD" && npx tsx src/scripts/migrate.ts && npx tsx src/scripts/seed.ts)
(cd "$ROOT/apps/mobile" && rm -rf dist-web && EXPO_OFFLINE=1 CI=1 EXPO_PUBLIC_API_URL=$E2E_API EXPO_PUBLIC_SERVER_SETTING=1 npx expo export -p web --output-dir dist-web > "$LOGS/export.log" 2>&1) || { tail -40 "$LOGS/export.log"; exit 1; }
setsid node "$ROOT/tools/e2e/serve.mjs" "$ROOT/apps/mobile/dist-web" 8081 > "$LOGS/web.log" 2>&1 < /dev/null & web=$!

fresh() {
  stop "$api"; api=""
  psql "$ADMIN" -qc "DROP DATABASE IF EXISTS strop_e2e WITH (FORCE)" -c "CREATE DATABASE strop_e2e TEMPLATE strop_e2e_base"
  export E2E_DB=$(db_url strop_e2e)
  (cd "$ROOT/apps/api" && export DATABASE_URL=$(db_url strop_e2e "$APP_PASSWORD") PORT=4000 NODE_ENV=development && exec setsid npx tsx src/index.ts > /tmp/api.log 2>&1 < /dev/null) & api=$!
  for _ in $(seq 1 60); do curl -sf $E2E_API/health > /dev/null && return; sleep .5; done
  cat /tmp/api.log; exit 1
}
bad=0
step() { # name, script...
  local name=$1; shift
  echo "::group::$name"
  export E2E_OUT="$SHOTS/$name"
  if (cd "$ROOT/tools/e2e/areas" && timeout 900 python3 "$@") 2>&1 | tee "$LOGS/$name.log" && ! grep -qE "^(FAIL |Traceback)" "$LOGS/$name.log"; then echo "::endgroup::"; echo "ok    $name"; else echo "::endgroup::"; echo "FAIL  $name"; grep -E "^FAIL |Error" "$LOGS/$name.log" | head -20; bad=1; fi
}
for area in "${AREAS[@]}"; do
  fresh
  case $area in
    account)
      step account account.py; fresh
      psql "$E2E_DB" -qc "UPDATE appointment SET status = 'checked_in', service_start = now(), service_end = now() + interval '30 minutes', period = tstzrange(now(), now() + interval '35 minutes', '[)')
        WHERE id = (SELECT a.id FROM appointment a JOIN staff s ON s.id = a.staff_id JOIN tenant t ON t.id = a.tenant_id WHERE t.slug = 'halden' AND s.display_name = 'Idris' AND a.status = 'no_show' LIMIT 1)"
      step account_more account_more.py ;;
    shop) step shop shop_setup.py; step shop shop.py; step shop shop_extra.py ;;
    *) step "$area" "$area.py" ;;
  esac
done
exit $bad
