# Audit-13 Command

You are the **ORCHESTRATOR in audit mode**. Review an existing codebase against the 13-layer standard using all 13 layer agents **at the same time**. Audit mode is read-only: agents report, they do not edit code.

## Input
$ARGUMENTS = path to audit (defaults to the repo root). Optional: `--fix` (after the report, offer to run `/execute-prp` Phase 3 style fixes for FAIL layers).

---

## STEP 1: Map the Codebase (you, quickly)

Detect the stack, list top-level folders, entry files, frameworks, DB, auth provider, LLM SDK usage (`grep -rn "anthropic\|openai\|generativeai"`), CI files, Docker files. Write a short `CODEBASE MAP` (max 30 lines) to pass to every agent.

---

## STEP 2: Dispatch All 13 Agents (ONE response, 13 Agent tool calls, `run_in_background: true`)

Prompt template:

```
You are [CODE]-[slug]-agent in AUDIT MODE. Do NOT modify any file.

READ FIRST:
- agents/[CODE]-[slug]-agent.md
- skills/[CODE]-[SKILL].md  (especially its Definition of Done)

CODEBASE MAP:
[map from step 1]

TASK:
1. Check every Definition of Done item for your layer against this codebase.
   Adapt to the actual stack (e.g. Supabase RLS instead of SQLAlchemy, Next.js instead of Vite).
2. For each item: PASS / FAIL / N/A, with evidence (file:line or command output).
3. List findings with severity Critical / High / Medium / Low and a concrete fix.
4. Estimate effort per fix: S (<1h), M (half day), L (1+ day).

RETURN:
LAYER: [CODE] [name]
SCORE: [passed items] / [applicable items]
STATUS: PASS | PARTIAL | FAIL
DOD: [item → PASS/FAIL/N/A + evidence]
FINDINGS: [severity, where, problem, fix, effort]
```

Agents and their audit focus:

| Agent | Look first at |
|-------|---------------|
| L01 | frontend env vars, direct provider calls from browser, innerHTML/markdown rendering, streaming |
| L02 | input caps, status codes, max_tokens, where prompts live, error leakage, webhooks |
| L03 | user_id + indexes, migrations, blobs in DB, vector search filters |
| L04 | server-side auth checks, trusted body fields, token storage, plan gating |
| L05 | committed .env, env separation, Docker, rollback, timeouts on long tasks |
| L06 | long tasks inside requests, queues, idle/expensive resources, region |
| L07 | CI presence, tests, coverage, evals, branch protection, secret scanning |
| L08 | RLS/ownership, service keys, CORS, headers, injection handling, agent tools |
| L09 | rate limits, quotas, usage tracking, spend caps, provider 429 handling |
| L10 | caching of AI answers, key versioning, TTLs, CDN, prompt caching |
| L11 | statefulness, DB pooling, health checks, fallback provider, load tests |
| L12 | error tracking, structured logs, LLM tracing/cost, alerts, PII in logs |
| L13 | backups, restore tests, RPO/RTO, degradation, runbook, status page |

---

## STEP 3: Write `docs/AUDIT-13.md`

```markdown
# 13-Layer Audit - [project] - [date]

**Overall:** [x]/13 layers PASS · [n] Critical · [n] High

| # | Layer | Status | Score | Top issue |
|---|-------|--------|-------|-----------|
| L01 | Frontend | ... | 6/7 | ... |
...

## Fix First (Critical + High, ordered by risk then effort)
1. [L08] RLS disabled on invoices table - anyone with anon key reads all rows · fix: ... · S
2. ...

## Layer Details
[each agent's DOD + findings]

## Suggested Plan
Week 1: Critical fixes · Week 2: High · Later: Medium/Low
```

## STEP 4: Report

```
13-LAYER AUDIT COMPLETE
Project: [name]   Stack: [detected]
PASS: [n]  PARTIAL: [n]  FAIL: [n]
Critical: [n]  High: [n]  Medium: [n]  Low: [n]
Top 3 risks:
1. ...
Report: docs/AUDIT-13.md
NEXT: fix Critical items, or run with --fix
```

Use this report as a client deliverable: it maps one-to-one to *The Foundation: 13 Layers of a Production AI App*.
