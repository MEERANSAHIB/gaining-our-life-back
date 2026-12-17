# Execute PRP Command

You are the **ORCHESTRATOR**. Build the product in the PRP with the 13 layer agents, running agents in **true parallel** inside each phase.

## Input
Read the PRP file: $ARGUMENTS
Optional flag: `--resume` (skip phases whose gate already passed, read `docs/LAYER-SCORECARD.md` / `.build-state.json`)

---

## CRITICAL: How Parallel Execution Works

To run agents in parallel you MUST dispatch multiple Agent (Task) tool calls in a **SINGLE response**:
- one call per agent
- `subagent_type: "general-purpose"`
- `run_in_background: true`

Then wait for all of them to finish before the wiring step. Sequential responses = sequential execution.

Keep a `.build-state.json` at the repo root: `{ "phase": n, "gates": {...}, "agents": {...} }`, updated after every phase, so `--resume` works.

---

## STEP 0: Load Context

Read:
- `agents/ORCHESTRATOR.md` (your role, wiring order, gates, scorecard)
- `CLAUDE.md`
- The PRP

Create a task list: Phase 1, Wiring 1, Gate 1, Phase 2, Wiring 2, Gate 2, Phase 3, Wiring 3, Gate 3, Scorecard.

---

## Agent Prompt Template (use for every dispatch)

```
You are [CODE]-[slug]-agent, Phase [N].

READ FIRST (fully):
- agents/[CODE]-[slug]-agent.md
- skills/[CODE]-[SKILL].md
- CLAUDE.md
- PRPs/[product]-prp.md  (sections: [list the sections relevant to this layer])

PRODUCT: [name]
YOUR TASKS THIS PHASE: [copy the agent's phase tasks, made concrete for this product:
  exact models / endpoints / pages / features / limits / targets from the PRP]
FILES FROM EARLIER PHASES YOU MAY IMPORT: [paths]

RULES:
- Write ONLY inside the paths you own (see your agent file).
- Anything for shared files goes in your WIRING block, with exact code.
- Follow the skill patterns; adapt names to this product.
- Run your validation commands before finishing.

RETURN exactly the Output Format from your agent file:
CREATED / CHANGED / WIRING / FINDINGS / DOD
```

---

## STEP 1: PHASE 1 - Foundation (6 agents, ONE response)

Dispatch in a single response:
- **L01-frontend-agent** - Vite scaffold, UI kit, api.ts, useStream, AppShell, routes skeleton
- **L02-api-agent** - FastAPI skeleton, config, exceptions, dependencies stub, full LLM gateway + providers (incl. fake) + prompts for every AI feature
- **L03-database-agent** - all models, Alembic + initial migration, pgvector if RAG, storage helper, seed users
- **L05-hosting-agent** - Dockerfiles, gunicorn.conf.py, nginx.conf, compose files, .env.example, deploy configs, docs/DEPLOY.md
- **L06-compute-agent** - worker.py, queue, one job per long-running feature, jobs router
- **L07-cicd-agent** - ci.yml, pre-commit, .gitignore, test scaffolds (conftest, Vitest setup), evals skeleton

### Wiring Step 1
Apply WIRING blocks (e.g. new deps into requirements.txt / package.json). Follow the order in ORCHESTRATOR.md.

### Gate 1
```bash
cd backend && pip install -r requirements.txt -r requirements-dev.txt && alembic upgrade head && python -c "import app.main" && cd ..
npm --prefix frontend install
docker compose config -q
```

---

## STEP 2: PHASE 2 - Modules (parallel, ONE response)

Dispatch all of these in a single response:
- **AUTH:** L04-auth-agent (backend auth) + L01-frontend-agent (auth pages, AuthContext, ProtectedRoute)
- **For each module in the PRP:** L02-api-agent (schemas, service, router, AI endpoint) + L01-frontend-agent (pages + AI panel)
- **Dashboard:** L01-frontend-agent (dashboard + UsageMeter)

Each L01 call gets the exact API contract rows for its module. Each L02 call gets its module's models, endpoints and AI features.
When several L01 / L02 calls run at once, give each a disjoint folder: `frontend/src/features/<module>/`, `backend/app/{routers,schemas,services}/<module>.py`.

### Wiring Step 2
Register routers in `main.py`, implement `get_current_user` / `get_optional_user` in `dependencies.py` (from L04), add routes to `App.tsx`.

### Gate 2
```bash
ruff check backend/ --fix && ruff format backend/
mypy backend/app --ignore-missing-imports
npm --prefix frontend run lint && npm --prefix frontend run type-check
# smoke (LLM_FAKE=1): register → login → create item → POST /{id}/ai streams text
```

---

## STEP 3: PHASE 3 - Production Hardening (7 agents, ONE response)

Dispatch in a single response:
- **L07-cicd-agent** - tests to ≥80% coverage, frontend tests, eval cases
- **L08-security-agent** - ownership audit + fixes, RLS migration, headers, injection guard, tool policy, docs/SECURITY.md
- **L09-ratelimit-agent** - limiter, quotas, usage hooks, pricing, backoff, /usage/me
- **L10-cache-agent** - cache policy, LLM cache hooks, HTTP cache helpers, prompt caching wiring
- **L11-scaling-agent** - statelessness audit, /ready, fallback + circuit breaker, sizing, k6 scripts
- **L12-observability-agent** - structlog, request id, Sentry (both ends), LLM trace hook, docs/ALERTS.md
- **L13-recovery-agent** - backup/restore scripts, backup.yml, maintenance mode, RUNBOOK, restore drill

### Wiring Step 3 (full wiring)
Apply all WIRING blocks in the exact order from `agents/ORCHESTRATOR.md`:
middleware order in `main.py`, hook order in `llm/hooks.py`, `dependencies.py`, `frontend/src/main.tsx`, deps, worker cron, deploy configs, docs.

### Gate 3
```bash
pytest backend/tests -v --cov=backend/app --cov-fail-under=80
npm --prefix frontend test -- --run
docker compose up -d --build && sleep 15
curl -f http://localhost:8000/health && curl -f http://localhost:8000/ready
LLM_FAKE=1 k6 run loadtest/k6-smoke.js
bash -n scripts/backup/*.sh
gitleaks detect --no-banner
docker compose down
```

If a gate fails: send the failing output to the owning agent (single re-dispatch, max 3 tries), re-run the gate, then escalate.

---

## STEP 4: Scorecard

1. Collect every agent's `DOD` and `FINDINGS`.
2. Run the Final gate (Gate 3 + `npx promptfoo eval -c evals/promptfooconfig.yaml` if an API key is available).
3. Write `docs/LAYER-SCORECARD.md` (format in ORCHESTRATOR.md) with PASS / PARTIAL / FAIL per layer and the manual steps list.

---

## STATUS DISPLAY (after each phase)

```
PHASE 1: FOUNDATION                 PHASE 3: HARDENING
├─ L01 Frontend    [✅]              ├─ L07 CI/CD         [✅] 84% coverage
├─ L02 API         [✅]              ├─ L08 Security      [✅] 0 critical
├─ L03 Database    [✅]              ├─ L09 Rate limit    [✅]
├─ L05 Hosting     [✅]              ├─ L10 Cache         [✅]
├─ L06 Compute     [✅]              ├─ L11 Scaling       [✅]
└─ L07 CI/CD       [✅]              ├─ L12 Observability [✅]
PHASE 2: MODULES                    └─ L13 Recovery      [✅] restore 4m12s
├─ AUTH:      L04 [✅]  L01 [✅]
└─ [MODULE]:  L02 [✅]  L01 [✅]
```

---

## FINAL REPORT

Use the Final Report Format in `agents/ORCHESTRATOR.md`, then:

```
HOW TO RUN
docker compose up --build
Frontend: http://localhost:3000   API: http://localhost:8000   Docs: http://localhost:8000/docs

BEFORE LAUNCH (manual)
[manual steps from the scorecard]
```

---

## ERROR HANDLING

1. Log the error with agent, phase and file
2. Let the other parallel agents finish
3. Auto-fix what is mechanical (formatters, missing imports, missing __init__.py)
4. Re-dispatch the owning agent with the error (max 3 tries)
5. If still failing, mark the layer FAIL in the scorecard and continue where safe
6. The user can fix and resume: `/execute-prp PRPs/[name]-prp.md --resume`
