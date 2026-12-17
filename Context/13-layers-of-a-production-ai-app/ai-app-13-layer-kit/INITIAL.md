# INITIAL.md - Define Your AI Product

> Fill this out, then run `/generate-prp INITIAL.md`
> Anything you leave as default uses the values in `CLAUDE.md`.

---

## PRODUCT

**Name:** [Your product name]

**Description:** [What does it do? Who is it for?]

**Type:** AI SaaS / AI Agent / RAG App / Internal Tool / API

**Primary users:** [e.g. Tamil small-business owners, recruiters, CA firms]

---

## TECH STACK

| Layer | Choice |
|-------|--------|
| Backend | FastAPI + Python |
| Frontend | React + TypeScript + Vite |
| UI | Tailwind / Chakra UI |
| Database | PostgreSQL (+ pgvector if RAG) |
| Auth | Email + Google OAuth |
| LLM primary | Anthropic / OpenAI / Gemini |
| LLM fallback | OpenAI / Anthropic / None |
| Payments | None / Razorpay / Stripe / Dodo |
| Backend host | Railway / Render / VPS |
| Frontend host | Vercel / Netlify / Cloudflare Pages |

---

## MODULES

### Module 1: Authentication (Built-in, L04)

**Models:** User, RefreshToken, Plan

**Endpoints:**
- POST /auth/register, /auth/login, /auth/refresh, /auth/logout
- GET /auth/me, /auth/google, /auth/google/callback

**Pages:** /login, /register, /profile

---

### Module 2: AI Usage & Billing (Built-in, L09)

**Models:** UsageEvent (user_id, feature, model, input_tokens, output_tokens, cost_inr, cached, created_at)

**Endpoints:** GET /api/usage/me (today's usage + plan limits)

**Pages:** /usage (usage meter on dashboard)

---

### Module 3: [Your Core AI Module]

**Description:** [What does this module do?]

**AI feature:**
```
Feature name:   [e.g. resume_rewrite]
Input:          [what the user sends, max length]
Output:         [what the AI returns: text / JSON / streamed]
System prompt:  [one-paragraph intent; full prompt lives in backend/app/llm/prompts/]
Context:        [none / user's documents (RAG) / web / tools]
Tools:          [none / list of tools the agent may call]
Risky actions:  [none / send email / delete / pay → need user confirmation]
Long running?:  [no / yes → background worker (L06)]
Cacheable?:     [no / yes → same input gives same answer (L10)]
```

**Models:**
```
[ModelName]:
  - id, user_id (FK)
  - [field]: [type]
  - created_at, updated_at
```

**Endpoints:**
```
GET    /api/[resource]           - List mine
POST   /api/[resource]           - Create
GET    /api/[resource]/{id}      - Get one (owner only)
PUT    /api/[resource]/{id}      - Update (owner only)
DELETE /api/[resource]/{id}      - Delete (owner only)
POST   /api/[resource]/{id}/ai   - Run the AI feature (streamed)
```

**Pages:**
```
/[resource]           - List
/[resource]/new       - Create
/[resource]/{id}      - Detail + AI panel
```

---

### Module 4: [Another Module]

[Same structure as above]

---

### Module 5: Dashboard (Optional)

**Pages:** /dashboard, /settings

---

## PLANS & LIMITS (L04 + L09)

| Plan | Price | Requests / min | AI messages / day | Tokens / day | Models allowed |
|------|-------|----------------|-------------------|--------------|----------------|
| free | 0 | 10 | 30 | 50,000 | small |
| pro | [₹ / month] | 30 | 500 | 1,000,000 | small, large |

**Provider monthly spend cap:** [₹ amount, set in provider console]

---

## PRODUCTION TARGETS (L11 + L13)

| Target | Value |
|--------|-------|
| Expected users at launch | [e.g. 500] |
| Peak concurrent users | [e.g. 100] |
| Uptime target | 99.9% |
| RPO (max data loss) | 1 hour |
| RTO (max downtime) | 1 hour |
| Region | ap-south-1 (Mumbai) |

---

## MVP SCOPE

Must Have:
- [x] User registration/login
- [x] Usage limits per plan
- [ ] [Core AI feature 1]
- [ ] [Core feature 2]

---

## ACCEPTANCE CRITERIA

- [ ] Users can register, log in, and only ever see their own data
- [ ] AI feature streams a reply in under 2s to first token
- [ ] Free users are blocked with a clear message after their daily limit
- [ ] No secret appears in frontend bundle, Git, or logs
- [ ] 80%+ backend test coverage, prompt evals pass in CI
- [ ] Docker builds, /health and /ready return 200
- [ ] Backup runs nightly and a restore has been tested
- [ ] All 13 layers score PASS in docs/LAYER-SCORECARD.md

---

## RUN

```bash
/generate-prp INITIAL.md
/execute-prp PRPs/[name]-prp.md
```
