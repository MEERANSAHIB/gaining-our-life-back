# Availability & Recovery Runbook (L13)

## Recovery Objectives (Free Tier)
- **Target Uptime:** 99.5% (accounting for Render Free cold starts)
- **RPO (Max Data Loss):** 24 hours via encrypted nightly `pg_dump` (+ 6-hour Neon history window)
- **RTO (Max Recovery Time):** <= 30 minutes to restore into a fresh Neon branch

## Nightly Automated Backups (Zero Cost / No Card)
- `.github/workflows/backup.yml` runs nightly at `02:00 IST` (`20:30 UTC`), dumps Neon (`NEON_DIRECT_DATABASE_URL`), encrypts with AES-256-CBC + PBKDF2 (`BACKUP_ENCRYPTION_KEY`), and uploads a 14-day artifact.
- Manual trigger: GitHub Repo > Actions > **Nightly Encrypted Neon Backup** > **Run workflow**.

## Restore Verification Procedure
Run `scripts/backup/restore_test.sh` against a scratch Neon branch or local Postgres instance:
```bash
export BACKUP_ENCRYPTION_KEY="<your-key>"
bash scripts/backup/restore_test.sh backups/lifeback_YYYYMMDD.dump.enc "postgresql://user:pass@ep-scratch.neon.tech/neondb?sslmode=require"
```
Record tested restore duration (`<= 30 min`) below after first cloud run:
- Last restore drill: *Pending first live Neon DB provisioning (`bash -n scripts/backup/restore_test.sh` verified in CI).*

## Incident Playbooks
### 1. Render Free Cold Start / Slow Response
- Frontend automatically warms `/health` on boot, displays `"Waking free backend server..."`, and retries `502`/`504` up to 2 times with backoff while local stopwatch continues uninterrupted.

### 2. AI Provider Outage / Quota Exhausted (`429` or `503`)
- Gateway switches automatically from `gemini-2.5-flash` -> `gemini-2.5-flash-lite`.
- If both fail, API returns friendly `503` with `Retry-After: 30`; deterministic relapse patterns, timer, urge surfer, and exports stay 100% online.

### 3. Maintenance Mode (`MAINTENANCE_MODE`)
- Set Render env var `MAINTENANCE_MODE=read_only` to safely inspect/migrate data without losing reads (`POST`/`PUT`/`PATCH`/`DELETE` return `503`), or `down` for full maintenance (`/health` and `/ready` remain `200`).
