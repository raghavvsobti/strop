#!/usr/bin/env bash
# Pushes every screenshot from a phone test run to its own branch, replacing the last run's.
set -uo pipefail
SRC=$1 BRANCH=$2
[ -d "$SRC" ] || { echo "No screenshots"; exit 0; }
TMP=$(mktemp -d)
find "$SRC" -name '*.png' -exec cp {} "$TMP/" \;
cd "$TMP" && ls *.png >/dev/null 2>&1 || { echo "No screenshots"; exit 0; }
git init -q && git checkout -q -b "$BRANCH"
git add -A && git -c user.name="Strop CI" -c user.email=ci@strop.local commit -qm "Screenshots from ${GITHUB_SHA::7}"
git push -qf "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "HEAD:$BRANCH" && echo "Pushed to $BRANCH"
