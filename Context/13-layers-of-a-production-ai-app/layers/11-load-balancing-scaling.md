# Layer 11: Load Balancing & Scaling

Scaling is how your app handles more users without slowing down or falling over; a load balancer spreads traffic across multiple copies of your app. For AI apps, the bottleneck is usually not your server but the database, provider limits and long-running requests.

### What it is

**Vertical scaling** means a bigger machine (more CPU and RAM). **Horizontal scaling** means more machines running the same app, with a **load balancer** in front sending each request to a healthy instance. To scale horizontally, your app should be **stateless**: no user session or file kept only in one server's memory or disk. **Autoscaling** adds and removes instances based on load. Databases scale with **connection pooling**, **read replicas** and indexes.

**Analogy:** vertical scaling is replacing your one billing counter clerk with a faster clerk. Horizontal scaling is opening five counters. The load balancer is the person at the entrance pointing each customer to the shortest queue, and skipping any counter whose clerk is on break.

### Why it matters for AI apps

- **AI requests hold connections for a long time.** A 30-second streaming reply ties up a worker; you need enough concurrency for many slow requests at once.
- **Provider limits cap your scale.** Even with infinite servers, your tokens-per-minute quota with OpenAI or Anthropic is a hard ceiling; plan fallbacks and request higher tiers before launch.
- **Databases break first.** Serverless functions can open hundreds of database connections in a spike; without pooling, Postgres refuses new connections.

### Core concepts

| Concept | What it means |
| --- | --- |
| Vertical vs horizontal scaling | Bigger machine vs more machines |
| Load balancer | Distributes requests across healthy instances |
| Health check | A simple endpoint (/health) the balancer calls to know an instance is alive |
| Stateless app | No user data kept only in one instance's memory; state lives in the database or Redis |
| Autoscaling | Automatically adding or removing instances based on CPU, requests or queue length |
| Connection pooling | Reusing a small set of database connections across many requests (Supavisor, PgBouncer) |

### How it works

1. Make the app stateless: sessions in the auth provider, data in Postgres, temporary state in Redis, files in object storage.
2. Run two or more instances behind a load balancer (or use a platform that does this automatically).
3. Add a /health endpoint; the balancer stops sending traffic to failing instances.
4. Configure autoscaling on CPU, request count or queue depth, with a sensible maximum to cap cost.
5. Use connection pooling for the database, queues for heavy AI jobs, and a fallback model or provider for when one hits its limit.

### Tool picks

| Need | Free to start | Scale-up option |
| --- | --- | --- |
| Automatic scaling | Vercel, Cloud Run (scale to zero) | Cloud Run with min instances, AWS ECS autoscaling |
| Load balancer | Built into Railway, Render, Fly.io | AWS ALB, GCP Load Balancer, Cloudflare Load Balancing |
| DB connection pooling | Supabase Supavisor (pooler URL) | PgBouncer, read replicas |
| Queues for AI work | Upstash QStash, Inngest | AWS SQS, BullMQ on Redis |
| Multi-provider fallback | LiteLLM, OpenRouter | Portkey or a custom gateway with routing rules |
| Load testing | k6, Artillery | k6 Cloud, Grafana |

### Mini build: a health check and a model fallback

```python
# FastAPI: health endpoint for the load balancer
@app.get("/health")
def health():
    return {"status": "ok"}

# Fallback when the primary provider is rate-limited or down
def generate(prompt: str) -> str:
    try:
        return call_claude(prompt, timeout=30)
    except (RateLimitError, TimeoutError):
        log.warning("primary model unavailable, using fallback")
        return call_fallback_model(prompt, timeout=30)
```

### Common mistakes

| Do | Don't |
| --- | --- |
| Keep app instances stateless | Store sessions or uploads on one server's local disk |
| Use the pooled database connection string from serverless code | Open a new direct Postgres connection on every request |
| Load test before a launch or webinar | Discover your limits live in front of 2,000 attendees |
| Request higher provider rate-limit tiers in advance | Assume the AI provider will scale with you automatically |
| Set a maximum on autoscaling | Let a bot attack scale you to 200 instances and a huge bill |
| Add a fallback model for critical features | Let your whole product go down when one provider has an incident |

### Layer 11 exam

1. What is horizontal scaling?
   - A) Buying a faster CPU
   - B) Making the UI wider
   - C) Running more instances of the app behind a load balancer
   - D) Adding more columns to a table
2. Why must an app be stateless to scale horizontally?
   - A) Stateless apps use fewer tokens
   - B) It is required for HTTPS
   - C) So CSS loads faster
   - D) So any instance can serve any request without losing user data
3. What does a health check endpoint do?
   - A) Monitors the user's heart rate
   - B) Lets the load balancer know an instance is alive and ready
   - C) Encrypts traffic
   - D) Runs database migrations
4. During a launch, Postgres starts rejecting connections from your serverless functions. What is the best fix?
   - A) Use connection pooling (Supavisor or PgBouncer)
   - B) Turn off the database
   - C) Add more CSS
   - D) Remove indexes
5. Your servers autoscale perfectly, but AI replies fail with provider 429 errors. What is the real ceiling?
   - A) Your CDN
   - B) Your domain name
   - C) Your provider's tokens-per-minute and requests-per-minute limits
   - D) The user's browser
6. Why set a maximum instance count on autoscaling?
   - A) To make deploys faster
   - B) To cap cost if a traffic spike or attack hits
   - C) Because more than 3 instances is illegal
   - D) To improve SEO
7. Before a big live webinar demo, what should you do?
   - A) Nothing, it will be fine
   - B) Turn off monitoring
   - C) Delete the staging environment
   - D) Load test the expected traffic and check provider limits
8. What does a multi-provider fallback protect you from?
   - A) One AI provider's outage or rate limits taking your whole feature down
   - B) Slow CSS
   - C) DNS changes
   - D) Git conflicts

**Scenario:** You are launching your AI bootcamp's practice-bot to 1,500 students at 7 PM on a Saturday, all at once. Today it runs on one small server with direct database connections and a single model provider. List the five changes you would make before Saturday, in priority order.

