# 13-Layer Architecture Scorecard — Gaining Our Life Back (Free Tier)

*Target stack: React + TS (Vercel Hobby) · FastAPI (Render Free) · PostgreSQL 16 (Neon Free) · Gemini Free Tier*

| Layer | Status | Implemented Artifacts & Verified Evidence | Cloud / Manual Setup Remaining |
|---|---|---|---|
| **L01 Frontend Foundations** | **SOLID (Code Ready)** | `frontend/src/` React+TS strict (`tsc`, `eslint` 0 warnings, `vitest` pass, `vite build` pass); zero provider keys in `frontend/src`; 401 silent refresh + 429/cold-start UI; safe JSX Markdown (`SafeMarkdown`); daily AI usage meter. | Configure `VITE_SENTRY_DSN` (optional) and set Render URL in `frontend/vercel.json` before Vercel deploy. |
| **L02 APIs & Backend Logic** | **SOLID** | `backend/app/routers/`, `schemas/`, `services/`, `llm/gateway.py`; Pydantic input caps; `LLM_FAKE=true` fake provider; `/docs` disabled in `production`; `ruff` & `mypy` (49 files) clean. | Set real `GEMINI_API_KEY` on Render when enabling live AI Coach. |
| **L03 Database & Storage** | **SOLID** | `backend/app/models/` + `alembic/versions/0001_initial_schema.py`; indexed `user_id` on all owned tables; Neon `-pooler` & `sslmode` normalizer tested; `alembic upgrade head` verified. | Provision Neon project (`main` + `dev` branches) and set `DATABASE_URL`. |
| **L04 Auth & Permissions** | **SOLID** | `backend/app/auth/` & `auth_service.py`: bcrypt passwords, SHA-256 hashed rotating refresh tokens, `httpOnly` cookies, Google OAuth2 callback, server-side `get_current_user` & `require_plan`, tests verified. | Add Google Cloud OAuth client ID/secret in Render env for social login. |
| **L05 Hosting & Deployment** | **SOLID (Config Ready)** | Non-root `backend/Dockerfile`, `backend/gunicorn.conf.py` (`WEB_CONCURRENCY=1`, `$PORT`), `render.yaml`, `frontend/vercel.json`, `docker-compose.yml`, `.env.example`, `docs/DEPLOY.md`. | Docker daemon not installed locally (`docker build` runs in CI/Render). Connect GitHub repo to Render & Vercel. |
| **L06 Cloud & Compute** | **SOLID** | `backend/app/workers/` implements idempotent `arq` worker (`WorkerSettings`) + zero-cost Postgres `BackgroundTasks` mode (`202` + `/api/v1/jobs/{id}` tested). | Region documented in `docs/DEPLOY.md` (`ap-southeast-1`). |
| **L07 CI/CD & Version Control** | **SOLID** | `.github/workflows/ci.yml`, `.pre-commit-config.yaml`, `evals/run_evals.py` (`5/5` prompt & injection evals pass), `pytest --cov=app --cov-fail-under=80` (`18 passed`, **80.45%** coverage). | Enable branch protection on GitHub `main`. |
| **L08 Security & RLS** | **SOLID** | Every query `user_id`-scoped (cross-user returns `404`), `0002_security_rls.py` Postgres RLS policies, `SecurityHeadersMiddleware`, `injection_guard` wrapping `<USER_LOG_DATA>`, CSV formula guard, `docs/SECURITY.md`. | RLS DDL executes automatically against Neon PostgreSQL on `alembic upgrade head` (SQLite test runs skip Postgres DDL). |
| **L09 Rate Limiting** | **SOLID** | `backend/app/limits/` sliding-window limiter (`5/min/IP` auth, `10/min/user` AI) + daily quota cap (`30` msgs / `50k` tokens on `free`) + `Retry-After` on `429` (`test_rate_limit_and_daily_quota_return_429_with_retry_after` & quota test pass). | Set AI Studio project free-tier limits/alerts if upgrading later. |
| **L10 Caching & CDN** | **SOLID** | Per-user versioned response cache (`cache_lookup` -> `cache_store`, `0` cost on hit, cross-user isolated); `Cache-Control: private, no-store` on `/api/*`; `vercel.json` immutable asset headers. | — |
| **L11 Load Balancing & Scaling** | **SOLID (Code Ready)** | Stateless backend (Postgres/Redis backed), Neon pooled engine settings, `/health` & `/ready` (`200`/`503` verified), primary -> fallback LLM failover tested, `loadtest/k6-smoke.js`. | Run `k6 run loadtest/k6-smoke.js` against deployed staging URL. |
| **L12 Error Tracking & Logs** | **SOLID** | `structlog` JSON logs with `X-Request-ID`, verified PII/secret redaction (`test_helpers_neon_url_buckets_and_plans`), Sentry integration (`send_default_pii=False`), `docs/ALERTS.md`. | Optionally add `$0` Sentry Developer DSN env vars (`SENTRY_DSN`, `VITE_SENTRY_DSN`). |
| **L13 Availability & Recovery** | **SOLID (Config Ready)** | `MaintenanceModeMiddleware` (`read_only` & `down` tested), nightly AES-256 encrypted `pg_dump` workflow (`.github/workflows/backup.yml`), `scripts/backup/restore_test.sh`, `docs/RUNBOOK.md`. | Add `NEON_DIRECT_DATABASE_URL` + `BACKUP_ENCRYPTION_KEY` GitHub Secrets and execute one live restore drill. |

---

## Final Local Validation Summary (Observed)
- **Backend Lint (`ruff check .`):** `All checks passed!`
- **Backend Type-check (`mypy app`):** `Success: no issues found in 49 source files`
- **Backend Tests (`pytest tests --cov=app --cov-fail-under=80`):** `18 passed`, **80.45%** coverage
- **Prompt & Injection Evals (`evals/run_evals.py`):** `All 5/5 AI Coach & injection evals passed (v1.0.0)`
- **Frontend Lint (`npm run lint`):** `0` warnings / `0` errors
- **Frontend Type-check (`npm run type-check`):** Clean exit `0`
- **Frontend Tests (`npm test`):** `1 passed` (`src/App.test.tsx`)
- **Frontend Production Build (`npm run build`):** Built cleanly (`dist/`)
