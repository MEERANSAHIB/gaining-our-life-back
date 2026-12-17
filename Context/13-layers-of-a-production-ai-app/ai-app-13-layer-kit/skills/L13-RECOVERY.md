# L13 Availability & Recovery Skill

> Agreed targets (uptime, RPO, RTO), nightly off-site backups, a restore that has actually been tested, graceful degradation when a dependency fails, and a one-page runbook.

---

## Rules

- Targets come from INITIAL.md (default: 99.9% uptime, RPO 1 h, RTO 1 h) and are written in `docs/RUNBOOK.md`.
- Two backup layers: the DB provider's automated backups / point-in-time recovery (enable it), plus a nightly `pg_dump` to a bucket in a **different account or provider**.
- Object storage (user files) is replicated or copied nightly to the backup bucket.
- A restore is tested into a scratch database before launch, then quarterly; time taken is recorded against RTO.
- When the AI provider, Redis or a third party is down, the app degrades instead of crashing: fallback model (L11), cached answers (L10), read-only/maintenance mode, clear user message.
- Incidents are communicated on a status page.

---

## Structure

```
backend/app/recovery/
├── maintenance.py     # MaintenanceModeMiddleware (flag in Redis or env)
└── degrade.py         # helpers: friendly 503 bodies, read-only guard
scripts/backup/
├── backup_db.sh       # pg_dump → gzip → upload
├── restore_db.sh      # download → pg_restore into target DB
└── verify_restore.sh  # row counts on key tables after restore
.github/workflows/backup.yml
docs/RUNBOOK.md
```

---

## backup_db.sh

```bash
#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL_SYNC:?postgresql://... (no +asyncpg)}"
: "${BACKUP_BUCKET:?s3://bucket/path}"
STAMP=$(date -u +%Y-%m-%dT%H%MZ)
FILE="db_${STAMP}.dump"
pg_dump "$DATABASE_URL_SYNC" --format=custom --no-owner --file="$FILE"
aws s3 cp "$FILE" "${BACKUP_BUCKET}/${FILE}" ${STORAGE_ENDPOINT:+--endpoint-url "$STORAGE_ENDPOINT"}
rm -f "$FILE"
echo "backup ok: ${BACKUP_BUCKET}/${FILE}"
```

## restore_db.sh

```bash
#!/usr/bin/env bash
set -euo pipefail
: "${TARGET_DATABASE_URL:?restore target - NEVER production unless incident commander approves}"
: "${BACKUP_FILE:?s3://bucket/path/db_xxx.dump}"
aws s3 cp "$BACKUP_FILE" ./restore.dump ${STORAGE_ENDPOINT:+--endpoint-url "$STORAGE_ENDPOINT"}
pg_restore --clean --if-exists --no-owner --dbname="$TARGET_DATABASE_URL" ./restore.dump
rm -f ./restore.dump
echo "restore ok into target"
```

`verify_restore.sh` prints row counts for `users`, `usage_events` and each module table so the restore can be compared with production.

---

## backup.yml

```yaml
name: Nightly backup
on:
  schedule: [{ cron: "30 20 * * *" }]    # 02:00 IST
  workflow_dispatch:
jobs:
  backup:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: sudo apt-get update && sudo apt-get install -y postgresql-client
      - run: bash scripts/backup/backup_db.sh
        env:
          DATABASE_URL_SYNC: ${{ secrets.DATABASE_URL_SYNC }}
          BACKUP_BUCKET: ${{ secrets.BACKUP_BUCKET }}
          STORAGE_ENDPOINT: ${{ secrets.BACKUP_ENDPOINT }}
          AWS_ACCESS_KEY_ID: ${{ secrets.BACKUP_ACCESS_KEY_ID }}
          AWS_SECRET_ACCESS_KEY: ${{ secrets.BACKUP_SECRET_ACCESS_KEY }}
```

Match the `pg_dump` major version to the server (install `postgresql-client-16` from the PGDG repo if the runner default is older). Set a bucket lifecycle rule: keep 30 daily + 12 monthly.

---

## maintenance.py

```python
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse
from app.limits.limiter import redis

SAFE_PATHS = {"/health", "/ready"}

class MaintenanceModeMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        if request.url.path not in SAFE_PATHS:
            mode = await redis.get("app:maintenance")          # "read_only" | "down" | None
            if mode == "down":
                return JSONResponse({"error": "maintenance", "message": "We'll be right back. Check our status page."}, status_code=503)
            if mode == "read_only" and request.method not in ("GET", "HEAD", "OPTIONS"):
                return JSONResponse({"error": "read_only", "message": "Saving is paused for a few minutes."}, status_code=503)
        return await call_next(request)
```

Toggle: `redis-cli SET app:maintenance read_only` / `DEL app:maintenance`. If Redis itself is down, the middleware must fail open (catch the error and continue).

---

## docs/RUNBOOK.md (write this, one page)

1. **Targets:** uptime, RPO, RTO, region, status page URL.
2. **Who:** on-call person, backup person, how to reach them.
3. **Triage:** check status page of host / DB / AI provider → Sentry → `/ready` → recent deploys.
4. **Playbooks:**
   - Bad deploy → roll back on host (link to DEPLOY.md).
   - AI provider down → confirm fallback active (L12 alert); if both down, set `read_only` and post status.
   - Data deleted by mistake → point-in-time restore to just before the event into a new DB, verify, then swap.
   - DB corrupted / account lost → restore latest nightly dump from off-site bucket with `restore_db.sh`.
   - Key leaked → rotate key, redeploy, check usage logs for abuse.
5. **Communicate:** status page update within 15 min, every 30 min until resolved.
6. **After:** short post-incident note within 48 h + new eval/test that would have caught it.
7. **Restore test log:** date, backup file, duration, row-count check, who ran it.

---

## WIRING (return to Orchestrator)

```
main.py: app.add_middleware(MaintenanceModeMiddleware)   (inside RequestIdMiddleware)
GitHub secrets: DATABASE_URL_SYNC, BACKUP_BUCKET, BACKUP_ENDPOINT, BACKUP_ACCESS_KEY_ID, BACKUP_SECRET_ACCESS_KEY
```

---

## Definition of Done (L13)

- [ ] Targets written in RUNBOOK; provider PITR/automated backups enabled (or noted as a manual step)
- [ ] Nightly off-site backup workflow present; manual run succeeds
- [ ] Restore tested into a scratch DB; duration ≤ RTO recorded in the restore test log
- [ ] Maintenance mode (`read_only` / `down`) works and fails open if Redis is down
- [ ] Friendly messages when AI provider or dependencies fail (no blank screens)
- [ ] `docs/RUNBOOK.md` complete with playbooks and status page link
