#!/usr/bin/env bash
# Inside the emulator: install the test APK and run the phone flows against the CI backend.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
adb wait-for-device
adb install -r "$ROOT/apps/mobile/android/app/build/outputs/apk/release/app-release.apk"
"$ROOT/tools/mobile/run-maestro.sh" "$ROOT/phone-shots/android"
