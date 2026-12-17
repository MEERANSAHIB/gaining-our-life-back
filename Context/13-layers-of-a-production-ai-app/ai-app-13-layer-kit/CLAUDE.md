# CLAUDE.md - Project Rules

> Rules Claude and all 13 layer agents follow in every conversation.
> Standard: **The Foundation - 13 Layers of a Production AI App**.

---

## Tech Stack (edit this block to change the whole kit)

| Layer | Default |
|-------|---------|
| L01 Frontend | React + TypeScript + Vite + Tailwind + Framer Motion |
| L02 API | FastAPI + Python 3.11+ + Pydantic v2 |
| L03 Database | PostgreSQL 16 + SQLAlchemy 2 + Alembic + pgvector |
| L04 Auth | JWT (access + refresh) + bcrypt + Google OAuth + plans/roles |
| L05 Hosting | Docker + docker-compose; backend on Railway/Render, frontend on Vercel/Netlify |
| L06 Compute | Uvicorn web + `arq` background worker on Redis |
| L07 CI/CD | GitHub Actions + ruff + mypy + pytest + Vitest + promptfoo evals |
| L08 Security | Ownership scoping + Postgres RLS (optional) + security headers + prompt-injection guard |
| L09 Rate Limit | Redis sliding window + per-plan daily token quota + provider spend cap |
| L10 Cache | Redis response cache (versioned keys) + provider prompt caching + CDN for static |
| L11 Scaling | Stateless app + DB pool + health/readiness + LLM fallback + k6 load test |
| L12 Observability | structlog JSON + request id + Sentry + Langfuse LLM tracing |
| L13 Recovery | Nightly pg_dump to S3/R2 + restore script + maintenance mode + RUNBOOK |
| LLM provider | Anthropic (primary) + OpenAI (fallback), switchable in `.env` |

---

## Project Structure + Ownership

Every path has ONE owner. In parallel phases an agent writes ONLY inside its own paths.

```
project/
├── frontend/                          L01
│   └── src/lib/monitoring.ts          L12
├── backend/
│   ├── app/
│   │   ├── main.py                    L02 (Orchestrator edits it in the WIRING step)
│   │   ├── config.py, dependencies.py, exceptions.py   L02
│   │   ├── routers/, schemas/, services/                L02
│   │   ├── llm/ (gateway.py, hooks.py, providers/)      L02
│   │   ├── database.py, models/       L03
│   │   ├── auth/, routers/auth.py, schemas/auth.py, services/auth_service.py   L04
│   │   ├── workers/                   L06
│   │   ├── security/                  L08
│   │   ├── limits/                    L09
│   │   ├── cache/                     L10
│   │   ├── resilience/                L11
│   │   ├── observability/             L12
│   │   └── recovery/                  L13
│   ├── alembic/                       L03 (L08 may ADD files named *_security_*.py)
│   ├── tests/                         L07
│   └── worker.py                      L06
├── evals/                             L07
├── loadtest/                          L11
├── scripts/backup/                    L13
├── deploy/, Dockerfiles, docker-compose*.yml, .env.example, backend/gunicorn.conf.py   L05
├── .github/workflows/ci.yml           L07
├── .github/workflows/backup.yml       L13
├── docs/DEPLOY.md L05 · docs/SECURITY.md L08 · docs/ALERTS.md L12 · docs/RUNBOOK.md L13 · docs/LAYER-SCORECARD.md Orchestrator
├── skills/            # 13 layer skill files (patterns + definition of done)
├── agents/            # ORCHESTRATOR + 13 layer agents
└── .claude/commands/  # /setup-project, /generate-prp, /execute-prp, /audit-13
```

**One exception:** in Phase 3, L08 may edit `services/` to add missing `user_id` scoping, and must list every such edit in its report.

**Shared entry files** (`backend/app/main.py`, `frontend/src/main.tsx`, `docker-compose.yml`, `ci.yml`, `requirements.txt`, `package.json`) are changed in parallel phases only by their owner. Every other agent returns a `WIRING:` block; the Orchestrator applies all WIRING blocks in one step.

---

## LLM Gateway Contract (all AI calls go through this)

```python
# backend/app/llm/gateway.py  (owned by L02)
async def generate(ctx: LLMContext) -> LLMResult: ...
async def stream(ctx: LLMContext) -> AsyncIterator[str]: ...

# LLMContext: user_id, plan, feature, prompt_version, system, messages, max_tokens, model
# LLMResult:  text, model, input_tokens, output_tokens, cost_inr, cached, latency_ms
```

Hooks run in this order (registered in `backend/app/llm/hooks.py` during WIRING):

| Order | Hook | Owner | Does |
|-------|------|-------|------|
| 1 | `injection_guard` | L08 | screens input, wraps untrusted context |
| 2 | `quota_check` | L09 | blocks if daily tokens / spend exceeded |
| 3 | `cache_lookup` | L10 | returns cached result on hit |
| 4 | (provider call) | L02 + L11 | primary model, fallback on 429/5xx/timeout |
| 5 | `trace` | L12 | Langfuse trace + structured log |
| 6 | `usage_record` | L09 | writes tokens + cost to `usage_events` |
| 7 | `cache_store` | L10 | stores result with TTL |

Never call a provider SDK outside `backend/app/llm/providers/`.

---

## Code Standards

### Python
```python
# Type hints required, async endpoints, services hold business logic
async def get_chat(db: AsyncSession, chat_id: UUID, user_id: UUID) -> Chat: ...

@router.get("/chats/{chat_id}", response_model=ChatOut)
async def read_chat(chat_id: UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    return await chat_service.get_chat(db, chat_id, user.id)   # always scoped by user.id
```

### TypeScript
```typescript
// Interfaces required, NO any
interface Chat { id: string; title: string; createdAt: string; }
const fetchChat = async (id: string): Promise<Chat> => api.get(`/chats/${id}`).then(r => r.data);
```

---

## Forbidden

- API keys or secrets in frontend code, `VITE_*` vars, Git, logs or prompts
- Any query on user data without `user_id` / `tenant_id` scoping
- Calling an LLM without `max_tokens`, without the gateway, or from the frontend
- Trusting `user_id`, `plan` or `role` sent in a request body
- `print()` → use structlog · `console.log` in production · `any` in TypeScript
- Plain-text passwords → bcrypt · raw model output via `dangerouslySetInnerHTML`
- Editing a file you do not own during a parallel phase

---

## Workflow

```
1. /setup-project        (or edit INITIAL.md by hand)
2. /generate-prp INITIAL.md
3. /execute-prp PRPs/[name]-prp.md      → builds with 13 layer agents
4. /audit-13             → 13 agents review any existing app in parallel
```

---

## Skills

| Layer | Skill | Layer | Skill |
|-------|-------|-------|-------|
| L01 | `skills/L01-FRONTEND.md` | L08 | `skills/L08-SECURITY.md` |
| L02 | `skills/L02-API.md` | L09 | `skills/L09-RATE-LIMIT.md` |
| L03 | `skills/L03-DATABASE.md` | L10 | `skills/L10-CACHE.md` |
| L04 | `skills/L04-AUTH.md` | L11 | `skills/L11-SCALING.md` |
| L05 | `skills/L05-HOSTING.md` | L12 | `skills/L12-OBSERVABILITY.md` |
| L06 | `skills/L06-COMPUTE.md` | L13 | `skills/L13-RECOVERY.md` |
| L07 | `skills/L07-CICD.md` | | |

Each skill ends with a **Definition of Done** checklist. A layer is complete only when every box is true.

---

## Validation

```bash
ruff check backend/ && mypy backend/app --ignore-missing-imports
pytest backend/tests --cov=backend/app --cov-fail-under=80
cd frontend && npm run lint && npm run type-check && npm test
docker compose build
npx promptfoo eval -c evals/promptfooconfig.yaml
```

---

## Environment Variables

```env
# App
APP_ENV=development
FRONTEND_URL=http://localhost:5173
# L03
DATABASE_URL=postgresql+asyncpg://app:app@localhost:5432/app
# L04
SECRET_KEY=change-me
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
# LLM (L02 / L11)
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
LLM_PRIMARY_MODEL=claude-sonnet-5-5
LLM_FALLBACK_MODEL=gpt-4.1-mini   # any model from your fallback provider
LLM_FAKE=false                    # true in tests and load tests
# L06 / L09 / L10
REDIS_URL=redis://localhost:6379/0
# L12
SENTRY_DSN=
LANGFUSE_PUBLIC_KEY=
LANGFUSE_SECRET_KEY=
# Object storage (L03) + backups (L13): S3, R2 or MinIO
STORAGE_ENDPOINT=
STORAGE_BUCKET=app-files
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
BACKUP_BUCKET=s3://my-db-backups
# Frontend (public values only)
VITE_API_URL=http://localhost:8000
VITE_SENTRY_DSN=
```
