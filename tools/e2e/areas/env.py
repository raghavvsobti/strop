"""Where a run finds its API, web app, database and picture folder. Set by tools/e2e/run.sh; defaults fit tools/dev/stack.sh <name> 4300."""
import os
API = os.environ.get("E2E_API", "http://localhost:4300")
WEB = os.environ.get("E2E_WEB", "http://localhost:5300")
DB = os.environ.get("E2E_DB", "postgresql://postgres@localhost:5432/dev_lead?host=/tmp")
ZONE = os.environ.get("SEED_ZONE") or "America/New_York"
OUT = os.environ.get("E2E_OUT", "/tmp/e2e-shots") + "/"
os.makedirs(OUT, exist_ok=True)
