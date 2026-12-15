#!/usr/bin/env bash
# Inside the emulator: install the test APK and run the phone flows against the CI backend.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
adb wait-for-device
# A slow software emulator can freeze its own home screen app; hide those system dialogs.
adb shell settings put global hide_error_dialogs 1 || true
adb shell settings put secure anr_show_background 0 || true
sleep 20
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null 2>&1 || true
adb install -r "$ROOT/apps/mobile/android/app/build/outputs/apk/release/app-release.apk"
"$ROOT/tools/mobile/run-maestro.sh" "$ROOT/phone-shots/android"
