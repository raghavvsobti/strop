#!/usr/bin/env bash
# Runs the phone flows and gathers screenshots into $1. Retries a failed run once:
# a cold emulator sometimes drops the first tap.
set -uo pipefail
OUT=${1:-shots}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$OUT"
cd "$ROOT/apps/mobile/.maestro"
# Each journey runs on its own and gets one retry: a cold emulator sometimes drops the first tap.
status=0
for flow in 01-customer.yaml 02-owner.yaml 03-barber.yaml; do
  name=${flow%.yaml}
  ok=0
  for attempt in 1 2; do
    if maestro test "$flow" --format junit --output "$OUT/$name.xml" --test-output-dir "$OUT/debug-$name-$attempt"; then ok=1; break; fi
    echo "::warning::$flow failed on attempt $attempt"
  done
  [ $ok = 1 ] || status=1
done
find . "$OUT" -maxdepth 3 -name 'phone-*.png' -exec cp {} "$OUT/" \; 2>/dev/null || true
exit $status
