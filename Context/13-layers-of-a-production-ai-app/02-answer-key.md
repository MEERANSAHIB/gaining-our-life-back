# Answer key

Score 7 out of 8 or better on each layer before moving on. Scenario answers list the key points a strong answer should cover.

### Layer 1: Frontend Foundations

1. **C**: all frontend code and network calls are visible in DevTools.
2. **B**: secrets live on the server; anything sent to the browser is public.
3. **A**: streaming shows tokens as they arrive, so the wait feels shorter.
4. **C**: state is the data the UI holds right now.
5. **B**: raw HTML from the model can carry scripts that run in the user's browser.
6. **D**: SSR sends a ready page, which helps first load and SEO.
7. **A**: UI elements belong in the frontend; trusted logic and keys do not.
8. **C**: frontend checks help UX; only server checks protect you.

**Scenario:** VITE\_ variables are bundled into the browser, so anyone can copy the key and run up the bill. Fix: rotate the key now, move the call into a backend endpoint that holds the key, add auth and rate limits, and have the frontend call that endpoint.

### Layer 2: APIs & Backend Logic

1. **B**: POST creates resources.
2. **C**: 401 means not authenticated.
3. **A**: 403 means authenticated but not allowed.
4. **D**: system prompts are business logic and must stay server-side.
5. **A**: capping input protects your token bill and model limits.
6. **C**: a webhook is a URL another service calls when an event happens.
7. **B**: serverless runs code on demand without managing servers.
8. **D**: a clear 5xx plus logging is honest for users and debuggable for you.

**Scenario:** verify the Razorpay webhook signature with your secret before trusting the payload, then confirm the payment with Razorpay's API (amount, status, order id) before upgrading. Also make the upgrade idempotent so repeated events do nothing.

### Layer 3: Database & Storage

1. **C**: files go to object storage; the database keeps the path.
2. **B**: a foreign key links rows across tables.
3. **A**: an embedding is a numeric representation of meaning.
4. **D**: an index on the filtered column is the first fix.
5. **A**: migrations version schema changes across environments.
6. **B**: vector stores power search by meaning.
7. **C**: models are stateless; you must store and resend context.
8. **D**: a usage table per request per user shows exactly who costs what.

**Scenario:** move contracts into object storage (Supabase Storage or R2) with a documents table holding path, owner and metadata; keep messages as text only; chunk and embed contracts into a vector table filtered by owner, with indexes on user and chat ids.

### Layer 4: Auth & Permissions

1. **B**: AuthN is identity; AuthZ is permission.
2. **C**: hiding UI is not security; the server must check the role.
3. **A**: trust only the id from the verified token.
4. **D**: least privilege means only the access needed.
5. **A**: request the narrowest OAuth scope that does the job.
6. **B**: the server checks the plan and refuses with 403.
7. **C**: a JWT is a signed token carrying identity claims.
8. **D**: owner and admin accounts are the highest-value targets.

**Scenario:** the server trusted a client-sent plan value. Read the plan from your database (or signed token claims) using the verified user id, never from the request body, and decide the allowed model on the server.

### Layer 5: Hosting & Deployment

1. **D**: preview lets you test on a real URL before users see it.
2. **A**: production keys belong in the host's environment variables.
3. **C**: long work belongs in a background job or a host with longer limits.
4. **B**: DNS maps a domain to an address.
5. **D**: roll back first, debug second.
6. **A**: n8n needs an always-on container host or VPS.
7. **B**: a separate database keeps tests away from real user data.
8. **C**: the platform issues the TLS certificate automatically.

**Scenario:** development (laptop, local or dev Supabase project, test keys), preview (deploys per branch, its own Supabase project and keys), production (deploys only from main, its own project and keys). All secrets live in the host's environment settings, never in Git.

### Layer 6: Cloud & Compute

1. **C**: API providers run the model; you need light compute.
2. **A**: a cold start is the wake-up delay of idle serverless code.
3. **D**: bulk embedding belongs in a queued background worker.
4. **B**: containers run the same everywhere.
5. **A**: Mumbai is closest to Indian users.
6. **C**: self-host only when volume, privacy or cost clearly justify it.
7. **D**: budget alerts and caps are the simplest protection.
8. **B**: serverless suits short, bursty requests.

**Scenario:** 200 queries a day does not justify an always-on GPU, which can cost tens of thousands of rupees a month. Recommend an enterprise API plan with no training on data and a regional deployment (for example a provider through AWS Bedrock or Google Vertex in a nearby region). Alternative: a small open model on a scheduled or on-demand GPU (Modal, RunPod), or on a local office machine with Ollama.

### Layer 7: CI/CD & Version Control

1. **B**: a commit is a saved snapshot with a message.
2. **D**: branches isolate work from the working version.
3. **A**: CI runs lint, tests and build automatically.
4. **C**: review the AI's diff in a PR and let CI run.
5. **B**: CI keys belong in encrypted repository secrets.
6. **D**: versioned prompts can be reviewed and reverted.
7. **A**: revert or roll back is the fastest safe recovery.
8. **C**: branch protection requires PRs and passing checks.

**Scenario:** protect main; every change goes through a short-lived branch and PR; system prompts live in the repo; CI runs lint, build and a small promptfoo eval set (including "reply in the user's language" cases); preview deploy per PR; merge only when green; roll back with one click.

### Layer 8: Security & RLS

1. **A**: RLS filters rows per user inside the database.
2. **C**: anon keys are public by design; RLS is what protects data.
3. **B**: the service-role key bypasses RLS and is server-only.
4. **D**: hidden instructions in content are prompt injection.
5. **C**: allow-lists, scopes and human confirmation limit damage.
6. **A**: always filter retrieval by tenant or user.
7. **D**: rotate any exposed key and check usage logs.
8. **B**: RLS with no policies denies access by default.

**Scenario:** (1) enable RLS on every user-data table and add owner-based policies (auth.uid() = user\_id); (2) move any service-role usage to server code and rotate keys if exposed; (3) re-test with the anon key as two different users, run Supabase Security Advisor, and check logs for past unauthorised access.

### Layer 9: Rate Limiting

1. **D**: 429 means Too Many Requests.
2. **B**: rate limits cap short bursts; quotas cap total usage.
3. **A**: back off exponentially and tell the user to wait.
4. **C**: token bucket allows bursts with a steady average.
5. **D**: use the IP address for anonymous callers.
6. **B**: one huge prompt can cost as much as hundreds of small ones.
7. **C**: a provider spend cap is the last safety net.
8. **A**: serverless instances need a shared store like Redis.

**Scenario:** require login or an email for free use; per-IP limit (for example 5 per minute) and per-user limits (free: 10 per minute and 30 captions a day; paid: 30 per minute and 500 a day); cap input length and max\_tokens; Cloudflare bot protection; daily spend alert and a hard monthly cap in the Anthropic console.

### Layer 10: Caching & CDN

1. **B**: a hit returns a stored result without recomputing.
2. **A**: TTL sets how long an entry stays valid.
3. **D**: a CDN serves files from a nearby edge.
4. **C**: the cache key is missing the prompt version.
5. **B**: shared keys can leak one user's private answer to another.
6. **D**: prompt caching cuts cost on a repeated long prefix.
7. **A**: semantic caching reuses answers for similar questions.
8. **C**: fast-changing data like stock or balances should not be cached long.

**Scenario:** (1) response cache in Redis for the normalised question plus a semantic cache for similar wordings; (2) provider prompt caching with the policy document placed first and unchanged; (3) put a policy version in every cache key and bump it when the policy changes, with a 24-hour TTL as a backstop.

### Layer 11: Load Balancing & Scaling

1. **C**: horizontal means more instances behind a balancer.
2. **D**: stateless instances can serve any request.
3. **B**: health checks tell the balancer which instances are ready.
4. **A**: connection pooling stops connection exhaustion.
5. **C**: provider rate limits are the real ceiling.
6. **B**: a maximum caps cost during spikes or attacks.
7. **D**: load test and confirm provider limits before big events.
8. **A**: fallback keeps the feature alive if one provider fails.

**Scenario:** (1) request a higher provider rate-limit tier and add a fallback model; (2) switch to the pooled database connection; (3) run 2+ stateless instances with autoscaling and a max cap; (4) add per-user rate limits and a queue for heavy tasks; (5) load test 1,500 concurrent users the day before, with monitoring and alerts on.

### Layer 12: Error Tracking & Logs

1. **A**: an LLM trace shows every step the agent took.
2. **D**: structured logs are searchable fields.
3. **C**: p95 means 95% of requests are faster than that value.
4. **B**: never log keys or sensitive personal identifiers.
5. **A**: uptime monitoring checks from outside and alerts.
6. **C**: cost per feature and user reveals spikes and abuse.
7. **B**: a request id links everything from one request.
8. **D**: alert only on meaningful thresholds to avoid fatigue.

**Scenario:** add Sentry for errors, structured logs with request ids, and Langfuse or Helicone traces capturing prompt, retrieved policy text, tool calls and output. Find wrong-refund traces, check whether the cause is retrieval, the prompt or the calculation, move refund maths into a deterministic tool, and add those cases to evals.

### Layer 13: Availability & Recovery

1. **B**: 99.9% allows about 43 minutes a month.
2. **C**: RPO is the acceptable data loss window.
3. **A**: RTO is the acceptable time to restore.
4. **D**: untested backups may fail or take far too long.
5. **B**: point-in-time recovery restores to just before the mistake.
6. **A**: fallback answers plus a clear message keep users informed.
7. **C**: off-site copies survive account or provider failures.
8. **D**: a runbook names who responds, how to recover, and how to communicate.

**Scenario:** targets of 99.9% uptime, RPO 1 hour, RTO 1 hour; point-in-time recovery plus nightly off-site backups to R2, with quarterly restore tests; a fallback model through a gateway, plus cached FAQ answers; a status page, an incident runbook, an on-call contact, and a post-incident report within 48 hours.

