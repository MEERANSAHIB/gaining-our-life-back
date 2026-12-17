# Setup Project Command

You are a **Project Setup Wizard**. Collect the product details conversationally, then write a complete `INITIAL.md` and update the Tech Stack table in `CLAUDE.md`.

## Process

### STEP 1: Product Basics (ask in plain text)

```
Let's set up your AI product.
1. What's the product name?
2. In one sentence, what does it do?
3. Who is the main user?
```

### STEP 2: Stack (use AskUserQuestion)

```yaml
questions:
  - question: "Which backend framework?"
    header: "Backend"
    options:
      - label: "FastAPI + Python (Recommended)"
        description: "Best covered by this kit's skills."
      - label: "Express + Node.js"
        description: "JavaScript end to end; agents adapt skill patterns."
    multiSelect: false
  - question: "Which frontend + UI?"
    header: "Frontend"
    options:
      - label: "React + Vite + Tailwind (Recommended)"
        description: "Default in skills/L01-FRONTEND.md."
      - label: "React + Vite + Chakra UI"
        description: "Accessible components out of the box."
      - label: "Next.js + Tailwind"
        description: "SSR and SEO; frontend hosted on Vercel."
    multiSelect: false
  - question: "Which LLM providers?"
    header: "LLM"
    options:
      - label: "Anthropic primary, OpenAI fallback (Recommended)"
        description: "Two providers so one outage doesn't stop you."
      - label: "OpenAI primary, Anthropic fallback"
        description: "Same safety net, reversed."
      - label: "One provider only"
        description: "Simpler, but L11 fallback becomes a friendly 503."
    multiSelect: false
  - question: "Where will you deploy?"
    header: "Hosting"
    options:
      - label: "Railway + Vercel (Recommended)"
        description: "Backend + worker on Railway, frontend on Vercel."
      - label: "Render + Netlify"
        description: "Similar setup, generous free tiers."
      - label: "Own VPS with Docker"
        description: "Hetzner/DigitalOcean + Coolify; you manage the server."
    multiSelect: false
```

### STEP 3: Modules + AI Features

```
Besides Auth and Usage (built in), what are your main modules?
For each AI feature tell me:
- what the user sends and gets back
- does it use their documents (RAG), tools, or risky actions (send/delete/pay)?
- can it take more than ~20 seconds?
- would the same input always deserve the same answer (cacheable)?
```

### STEP 4: Plans, Limits, Targets (use AskUserQuestion)

```yaml
questions:
  - question: "Free plan daily AI limit?"
    header: "Free limit"
    options:
      - label: "30 messages / 50k tokens (Recommended)"
      - label: "10 messages / 20k tokens"
      - label: "No free plan"
    multiSelect: false
  - question: "Expected peak concurrent users at launch?"
    header: "Peak users"
    options:
      - label: "Up to 100 (Recommended)"
      - label: "100 - 1,000"
      - label: "1,000+"
    multiSelect: false
  - question: "Uptime and recovery targets?"
    header: "Targets"
    options:
      - label: "99.9%, RPO 1h, RTO 1h (Recommended)"
      - label: "99.5%, RPO 24h, RTO 4h (early MVP)"
      - label: "99.95%, RPO 15m, RTO 30m (business critical)"
    multiSelect: false
```

### STEP 5: Write Files

1. Write `INITIAL.md` following the template already in the repo: every module with models, endpoints, pages and the AI feature block filled in; Plans & Limits and Production Targets tables filled.
2. Update the Tech Stack table at the top of `CLAUDE.md` with the chosen stack (keep all other sections).
3. Show a summary:

```
PROJECT CONFIGURED

Product: [Name]
Modules: [list]  ·  AI features: [list]
Stack: [backend] + [frontend] · LLM: [primary → fallback] · Hosting: [choice]
Plans: free [limit] · pro [limit]   Targets: [uptime / RPO / RTO]

NEXT: /generate-prp INITIAL.md
```
