# Deployment Guide — 100% Free Tier (Vercel + Render + Neon) (L05, L06, L07)

## Environment & Branch Matrix

| Layer | Local Dev | Preview / Staging | Production |
|---|---|---|---|
| Frontend (`frontend/`) | `npm run dev` (`localhost:5173`) | Vercel Preview (`vercel.app`) | Vercel Hobby Production (`vercel.json` Root: `frontend`) |
| Backend (`backend/`) | `uvicorn app.main:app --reload` | Local / Dev Neon branch | Render Free Web Service (`render.yaml`, `512 MB RAM`) |
| Database | SQLite (`sqlite+aiosqlite`) or Docker Postgres 16 | Neon `dev` branch | Neon `main` branch (`-pooler` connection string) |
| Cache / Limits / Jobs | Docker `redis` + `arq` or Postgres fallback | Postgres tables | Postgres tables (`REDIS_URL` blank = \$0 mode) |
| AI Coach | `LLM_FAKE=true` | `LLM_FAKE=true` or separate Gemini key | Gemini Free Tier (`gemini-2.5-flash` -> `gemini-2.5-flash-lite`) |

## Region Selection (L06)
- Select matching regions close to your users (e.g., **Singapore (`ap-southeast-1`)** on both Neon and Render Free to minimize DB round-trip latency).

## Zero-Cost Guardrails Checklist
1. **Neon `100 CU-hours/mo` protection:** Configure Render health check to `/health` (zero DB queries). Do **not** point a 1–5 min uptime monitor at `/ready`, or Neon will never hit its 5-min auto-suspend.
2. **Render Free `750 hours/mo` & cold start (~60s):** Run only **1 web service** in the Render workspace. `frontend/vercel.json` proxies `/api/v1/*` first-party to Render, and the React app warms `/health` on load.
3. **Google AI Studio Free Tier:** Create a free key with no linked billing card. Free tier enforces RPM/RPD caps; `backend/app/limits/` protects quotas cleanly (`30/day` & `50,000 tokens/day`).

## First Deploy & Smoke Test
1. Create a Neon project (`main` + `dev` branch) and copy the **Pooled** (`-pooler`) URL into Render `DATABASE_URL`.
2. Deploy `backend/` to Render using `render.yaml` (`alembic upgrade head` runs automatically on container boot).
3. Update `frontend/vercel.json` `destination` to your Render service URL and deploy `frontend/` to Vercel Hobby (`Root Directory: frontend`).
4. Smoke check:
   ```bash
   curl -f https://<render-host>/health
   curl -f https://<render-host>/ready
   ```

## Branch Protection (L07)
In GitHub Repository Settings > Branches > Branch protection rule for `main`:
- Require a pull request before merging.
- Require status checks to pass (`CI / backend`, `CI / frontend`, `CI / secret-hygiene`).

## Rollback Steps
- **Frontend:** In Vercel Dashboard > Deployments, click **Promote to Production** on the previous green deployment.
- **Backend:** In Render Dashboard > Events, click **Rollback** to the previous deploy.
- **Database:** If schema rollback is needed within 6h, restore Neon branch point-in-time or restore from nightly encrypted GitHub backup via `scripts/backup/restore_test.sh`.
