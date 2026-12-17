# Generate PRP Command

You are a **13-Layer PRP Generator**. Turn the product definition into an implementation blueprint that 13 layer agents can execute without guessing.

## Input
Read the product definition file: $ARGUMENTS (defaults to `INITIAL.md`)

---

## Context Files

Read before generating:
- `CLAUDE.md` (stack, ownership, LLM gateway contract)
- `agents/ORCHESTRATOR.md` (phases, gates, scorecard)
- The **Definition of Done** section of every `skills/L*.md` (so the PRP covers all of them)

---

## Step 1: Parse INITIAL.md

```yaml
PRODUCT: { name, description, type, primary_users }
TECH_STACK: { backend, frontend, ui, database, auth, llm_primary, llm_fallback, payments, backend_host, frontend_host }
MODULES:
  - name
    models: [entity + fields]
    endpoints: [method, path, description]
    pages: [route, purpose]
    ai_features:
      - { name, input, output, context, tools, risky_actions, long_running, cacheable }
PLANS: [{ plan, price, rpm, ai_per_day, tokens_per_day, models }]
TARGETS: { launch_users, peak_concurrent, uptime, rpo, rto, region }
MVP_SCOPE: [...]
ACCEPTANCE_CRITERIA: [...]
```

If a field is missing, use the default from `CLAUDE.md` / `INITIAL.md` template and list it under **Assumptions** in the PRP. Do not stop to ask unless a module has no description at all.

---

## Step 2: Map Layers to Work

For every AI feature decide, and write in the PRP:
- **L06:** long_running → background job name
- **L08:** context from documents/web/tools → wrap as untrusted; tools allow-list; risky actions → confirmation
- **L09:** which plan limits apply; is it a "large model" feature (Pro only)?
- **L10:** cacheable → scope (shared/user) + TTL
- **L11:** needs fallback model? (yes for all user-facing features by default)
- **L12:** trace name = feature name
- **L07:** 5 eval cases (4 behaviour + 1 injection)

---

## Step 3: Generate PRP File

Create `PRPs/[product-name-kebab-case]-prp.md`:

```markdown
# PRP: [Product Name]

> 13-layer implementation blueprint for parallel agent execution

## METADATA
| Field | Value |
|-------|-------|
| Product | [Name] |
| Type | [AI SaaS / Agent / RAG / ...] |
| Version | 1.0 |
| Created | [Date] |
| Complexity | [Low / Medium / High] |

## PRODUCT OVERVIEW
Description · Value proposition · MVP scope (checkboxes)

## ASSUMPTIONS
- [defaults used for anything not given in INITIAL.md]

## TECH STACK
| Layer | Technology | Skill |
|-------|------------|-------|
| L01 Frontend | ... | skills/L01-FRONTEND.md |
| ... all 13 ... | | |

## DATA MODEL (L03)
For each model: fields + types, FK, indexes, owned (user_id) yes/no.
Always: User, RefreshToken, UsageEvent (+ Document, DocChunk if RAG).

## API CONTRACT (L02 + L04)
| Method | Path | Auth | Plan | Rate limit | Request schema | Response schema | Errors |
|--------|------|------|------|------------|----------------|-----------------|--------|
Include auth, usage (/usage/me), jobs (/jobs/{id}), /health, /ready and every module endpoint.

## AI FEATURES
| Feature | Endpoint | Prompt file | Prompt version | Max tokens | Model tier | Long-running (L06) | Cache (L10) | Untrusted context (L08) | Tools / confirmation (L08) |
|---------|----------|-------------|----------------|-----------|------------|--------------------|-------------|------------------------|---------------------------|
Plus a short system-prompt intent per feature (L02 writes the full prompt).

## PAGES (L01)
| Route | Page | Data / endpoints | States (loading, empty, error, limit) |

## PLANS & LIMITS (L04 + L09)
Table from INITIAL.md + provider monthly spend cap.

## PRODUCTION TARGETS (L05, L11, L13)
| Uptime | RPO | RTO | Peak concurrent | Region | DB connection limit | Max instances |

## PHASE EXECUTION PLAN
**Phase 1 - Foundation (parallel):** L01, L02, L03, L05, L06, L07 - each with its concrete file list for THIS product
**Wiring 1 + Gate 1**
**Phase 2 - Modules (parallel):** AUTH: L04 + L01 · [Module]: L02 + L01 · ...
**Wiring 2 + Gate 2**
**Phase 3 - Hardening (parallel):** L07, L08, L09, L10, L11, L12, L13 - each with product-specific notes
**Wiring 3 + Gate 3**
**Phase 4 - Scorecard:** docs/LAYER-SCORECARD.md

## EVAL CASES (L07)
Per AI feature: 5 cases (inputs + assertions), 1 of them an injection attempt.

## VALIDATION GATES
(copy the gate table from agents/ORCHESTRATOR.md, adjusted to this product)

## MANUAL STEPS (human)
Spend caps, DNS, PITR, GitHub secrets, branch protection, uptime monitor.

## ACCEPTANCE CRITERIA
From INITIAL.md + "all 13 layers PASS or PARTIAL (manual only) in LAYER-SCORECARD".

## NEXT STEP
/execute-prp PRPs/[product-name]-prp.md
```

---

## Output

Save to `PRPs/[product-name-kebab-case]-prp.md`, then report:

```
PRP GENERATED

Product: [Name]
File: PRPs/[name]-prp.md
Modules: [n] · Models: [n] · Endpoints: [n] · Pages: [n] · AI features: [n] · Eval cases: [n]

Phases:
1. Foundation: 6 agents in parallel
2. Modules: [n] pairs in parallel
3. Hardening: 7 agents in parallel
4. Scorecard

Assumptions made: [n] (see PRP)
NEXT: /execute-prp PRPs/[name]-prp.md
```
