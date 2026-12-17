# 13-Layer AI App Kit

> **Clone. Define. Build.** A production-grade AI app, built by 13 layer agents, checked against 13 layers.

Most AI apps stop at a working demo: frontend, API, database. This kit makes Claude Code build all 13 layers a real product needs, from frontend to backups, with one agent responsible for each layer.

---

## Quick Start

```bash
# 1. Clone
git clone <this-repo-url> my-ai-app
cd my-ai-app

# 2. Define your product (wizard or by hand)
/setup-project            # or edit INITIAL.md

# 3. Generate the blueprint
/generate-prp INITIAL.md

# 4. Build with 13 layer agents
/execute-prp PRPs/[name]-prp.md

# 5. Audit any existing app (13 agents in parallel, read-only)
/audit-13
```

---

## The 13 Layers

| # | Layer | Agent | What it guarantees |
|---|-------|-------|--------------------|
| L01 | Frontend | `L01-frontend-agent` | Streaming UI, no secrets in the browser |
| L02 | API & Backend | `L02-api-agent` | Validated endpoints, LLM gateway, correct status codes |
| L03 | Database & Storage | `L03-database-agent` | Schema, migrations, indexes, pgvector, file storage |
| L04 | Auth & Permissions | `L04-auth-agent` | JWT + OAuth, roles, plans checked on the server |
| L05 | Hosting & Deployment | `L05-hosting-agent` | Docker, dev / preview / prod environments |
| L06 | Cloud & Compute | `L06-compute-agent` | Background worker for long AI jobs |
| L07 | CI/CD & Version Control | `L07-cicd-agent` | Tests, lint, prompt evals on every PR |
| L08 | Security & RLS | `L08-security-agent` | Ownership scoping, RLS, headers, prompt-injection guard |
| L09 | Rate Limiting | `L09-ratelimit-agent` | Per-user limits, daily quotas, spend cap |
| L10 | Caching & CDN | `L10-cache-agent` | Versioned AI response cache, prompt caching, CDN |
| L11 | Load Balancing & Scaling | `L11-scaling-agent` | Stateless app, pooling, health checks, LLM fallback |
| L12 | Error Tracking & Logs | `L12-observability-agent` | Sentry, JSON logs, LLM traces with cost |
| L13 | Availability & Recovery | `L13-recovery-agent` | Nightly backups, tested restore, runbook |

---

## How It Works

```
INITIAL.md → /generate-prp → PRP blueprint → /execute-prp → Production-ready app

Phase 1 - Foundation (6 agents in parallel)
├─ L01 FRONTEND   → Vite app, UI kit, API client, streaming hook
├─ L02 API        → FastAPI skeleton, config, errors, LLM gateway
├─ L03 DATABASE   → Models, migrations, pgvector, usage_events
├─ L05 HOSTING    → Dockerfiles, compose, env files, deploy configs
├─ L06 COMPUTE    → arq worker + job queue
└─ L07 CI/CD      → GitHub Actions skeleton, test scaffolds, evals folder

Phase 2 - Modules (parallel per module)
├─ AUTH: L04 backend + L01 pages
├─ [MODULE 2]: L02 endpoints + L01 pages
└─ [MODULE 3]: L02 endpoints + L01 pages

Phase 3 - Production Hardening (7 agents in parallel)
├─ L07 CI/CD        → tests to 80%+, prompt evals
├─ L08 SECURITY     → ownership audit, RLS, headers, injection guard
├─ L09 RATE LIMIT   → limiter, quotas, usage meter
├─ L10 CACHE        → response cache, prompt caching
├─ L11 SCALING      → readiness, pooling, fallback, k6 test
├─ L12 OBSERVABILITY→ Sentry, structlog, Langfuse
└─ L13 RECOVERY     → backups, restore, maintenance mode, runbook

Phase 4 - Wiring + Scorecard (Orchestrator)
└─ Applies WIRING blocks → full validation → docs/LAYER-SCORECARD.md
```

Why phases instead of 13 agents all at once? The frontend can't call APIs that don't exist yet, and security can't scope tables that haven't been created. Inside each phase, every agent runs in parallel. Agents only write in folders they own (see `CLAUDE.md`), so parallel work never collides.

---

## Files

| File | Purpose |
|------|---------|
| `INITIAL.md` | Define your product, plans, limits and production targets |
| `CLAUDE.md` | Project rules, stack, folder ownership, LLM gateway contract |
| `skills/L01…L13-*.md` | Code patterns + Definition of Done for each layer (13 files) |
| `agents/ORCHESTRATOR.md` | Phase plan, dispatch format, wiring, scorecard |
| `agents/L01…L13-*-agent.md` | One agent per layer (13 files) |
| `.claude/commands/` | `/setup-project`, `/generate-prp`, `/execute-prp`, `/audit-13` |

---

## Commands

| Command | Description |
|---------|-------------|
| `/setup-project` | Interactive wizard that writes `INITIAL.md` and updates `CLAUDE.md` |
| `/generate-prp` | Creates the implementation blueprint in `PRPs/` |
| `/execute-prp` | Builds the app with the 13 layer agents in 4 phases |
| `/audit-13` | 13 agents audit an existing codebase in parallel and write a scorecard |

---

## Tech Stack (default)

- **Backend:** FastAPI + Python 3.11+ · **Worker:** arq + Redis
- **Frontend:** React + TypeScript + Vite + Tailwind + Framer Motion
- **Database:** PostgreSQL + SQLAlchemy 2 + Alembic + pgvector
- **Auth:** JWT + bcrypt + Google OAuth
- **AI:** Anthropic primary, OpenAI fallback, through one LLM gateway
- **Ops:** Docker, GitHub Actions, Sentry, Langfuse, S3/R2 backups

Change the stack in the table at the top of `CLAUDE.md`; agents follow it.

---

## Output Structure

```
my-ai-app/
├── backend/
│   ├── app/
│   │   ├── main.py, config.py, database.py
│   │   ├── models/ schemas/ routers/ services/
│   │   ├── llm/ (gateway, hooks, providers, prompts)
│   │   ├── auth/ workers/ security/ limits/ cache/
│   │   ├── resilience/ observability/ recovery/
│   ├── alembic/
│   ├── tests/
│   └── worker.py
├── frontend/src/ (components, pages, hooks, services, features)
├── evals/  loadtest/  scripts/backup/  deploy/
├── docs/ (DEPLOY, SECURITY, RUNBOOK, LAYER-SCORECARD)
├── docker-compose.yml
└── .github/workflows/ (ci.yml, backup.yml)
```

---

## Run Locally

```bash
cp .env.example .env            # fill in keys
docker compose up -d db redis
cd backend && pip install -r requirements.txt && alembic upgrade head
uvicorn app.main:app --reload    # API on :8000
arq worker.WorkerSettings        # background worker
cd ../frontend && npm install && npm run dev   # UI on :5173

# or everything at once
docker compose up --build
```

---

Based on *The Foundation: 13 Layers of a Production AI App* by The AI Dude Tamil.
