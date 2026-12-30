#!/usr/bin/env python3
"""Skip automatic API deployment for the narrowly scoped Play-preparation merge.

All other changes keep the ordinary main-push deployment behavior. Fail closed if
Git cannot compute the full pushed range (do not deploy an unknown diff).
"""
import subprocess
import sys

PLAY_PREP = {
    ".github/workflows/ci.yml",
    ".github/workflows/mobile-release.yml",
    ".github/workflows/play-preflight.yml",
    "apps/mobile/app.config.js",
    "apps/mobile/eas.json",
    "docs/PLAY_STORE.md",
    "tools/ci/api_deploy_scope.py",
    "tools/ci/test_api_deploy_scope.py",
}


def should_deploy(paths):
    changed = set(paths)
    # This distinct marker is added by this Play-preparation PR. A regular push
    # (including the empty redeploy commits the owner may use) is unaffected.
    return not ("docs/PLAY_STORE.md" in changed and changed <= PLAY_PREP)


if __name__ == "__main__":
    before, after = sys.argv[1:]
    changes = subprocess.check_output(
        ["git", "diff", "--no-renames", "--name-only", "-z", before, after]
    )
    paths = [p.decode("utf-8", "surrogateescape") for p in changes.split(b"\0") if p]
    print("go=" + str(should_deploy(paths)).lower())
