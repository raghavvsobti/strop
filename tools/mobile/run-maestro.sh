#!/usr/bin/env bash
# Runs the phone flows and gathers screenshots into $1. Retries a failed run once:
# a cold emulator sometimes drops the first tap.
set -uo pipefail
OUT=${1:-shots}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$OUT"
cd "$ROOT/apps/mobile/.maestro"
status=0
for attempt in 1 2; do
  maestro test config.yaml --format junit --output "$OUT/report.xml" --test-output-dir "$OUT/debug-$attempt" && { status=0; break; } || status=$?
  echo "Attempt $attempt failed with $status"
done
find . "$OUT" -maxdepth 3 -name 'phone-*.png' -exec cp {} "$OUT/" \; 2>/dev/null || true
exit $status
