# L11 Load Balancing & Scaling Skill

> Stateless instances behind a load balancer, healthy DB pooling, readiness checks, an LLM fallback path, and a load test that proves the launch numbers in INITIAL.md.

---

## Rules

- The app is stateless: no sessions, uploads or caches in process memory or local disk. State lives in Postgres, Redis or object storage.
- `/health` = process alive (no dependencies). `/ready` = DB + Redis reachable; the load balancer and host use `/ready`.
- DB connections: `pool_size × instances × workers` must stay under the database's connection limit; use a pooler (PgBouncer / provider pooler URL) in production.
- Autoscaling has a **maximum** instance count (cost guard).
- The LLM call path has a fallback: primary model → retry with backoff (L09) → fallback provider/model → friendly 503.
- Before launch, a k6 test runs at the "peak concurrent users" from INITIAL.md.

---

## Structure

```
backend/app/resilience/
├── health.py          # /health, /ready router
├── fallback.py        # call_with_fallback (sets hooks.CALL)
├── circuit.py         # simple circuit breaker per provider
└── providers_openai.py (or reuse llm/providers/openai.py from L02)
loadtest/
├── k6-smoke.js
└── k6-launch.js
```

---

## health.py

```python
from fastapi import APIRouter, Response
from sqlalchemy import text
from app.database import engine
from app.limits.limiter import redis

router = APIRouter()

@router.get("/ready")
async def ready(response: Response) -> dict:
    checks = {}
    try:
        async with engine.connect() as c:
            await c.execute(text("SELECT 1"))
        checks["db"] = "ok"
    except Exception:
        checks["db"] = "down"
    try:
        await redis.ping()
        checks["redis"] = "ok"
    except Exception:
        checks["redis"] = "down"
    if "down" in checks.values():
        response.status_code = 503
    return checks
```

---

## fallback.py

```python
import structlog
from app.config import settings
from app.exceptions import ProviderError
from app.limits.backoff import with_backoff
from app.llm.providers import anthropic as primary, openai as secondary
from app.resilience.circuit import breaker

log = structlog.get_logger()

async def call_with_fallback(ctx):
    if not breaker.is_open("primary"):
        try:
            result = await with_backoff(primary.generate, ctx)
            breaker.success("primary")
            return result
        except Exception as e:
            breaker.failure("primary")
            log.warning("primary_llm_failed", error=type(e).__name__, feature=ctx.feature)
    if settings.LLM_FALLBACK_MODEL:
        try:
            ctx.meta["fallback"] = True
            return await secondary.generate(ctx, model=settings.LLM_FALLBACK_MODEL)
        except Exception as e:
            log.error("fallback_llm_failed", error=type(e).__name__)
    raise ProviderError("Our AI is busy right now. Please try again in a minute.")
```

## circuit.py (minimal)

```python
import time

class Breaker:
    def __init__(self, threshold: int = 5, cooldown: int = 60):
        self.fail: dict[str, int] = {}
        self.opened: dict[str, float] = {}
        self.threshold, self.cooldown = threshold, cooldown
    def is_open(self, name: str) -> bool:
        t = self.opened.get(name)
        return bool(t and time.time() - t < self.cooldown)
    def failure(self, name: str) -> None:
        self.fail[name] = self.fail.get(name, 0) + 1
        if self.fail[name] >= self.threshold:
            self.opened[name] = time.time()
    def success(self, name: str) -> None:
        self.fail[name] = 0
        self.opened.pop(name, None)

breaker = Breaker()
```

Per-instance breaker state is acceptable (it only decides which provider to try first). Move it to Redis if you need fleet-wide state.

---

## Pool + Worker Sizing (write the numbers into docs/DEPLOY.md)

```
DB max connections (plan limit)        e.g. 60
instances (max autoscale)              e.g. 3
gunicorn workers per instance          e.g. 2
pool_size + max_overflow per worker    must be ≤ 60 / (3 × 2) = 10  → pool_size=5, max_overflow=5
```

Use the provider's pooled connection string (transaction mode) for the web service.

---

## k6-launch.js

```javascript
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  stages: [{ duration: "1m", target: 50 }, { duration: "3m", target: 100 }, { duration: "1m", target: 0 }],
  thresholds: { http_req_failed: ["rate<0.01"], http_req_duration: ["p(95)<1500"] },
};

const BASE = __ENV.BASE_URL || "http://localhost:8000";
const TOKEN = __ENV.TOKEN;

export default function () {
  const r = http.get(`${BASE}/api/v1/usage/me`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  check(r, { "200": (res) => res.status === 200 });
  sleep(1);
}
```

Run AI endpoints in a separate low-rate scenario with the fake provider (`LLM_FAKE=1`) so load tests do not burn real tokens. Real-provider capacity = check your tier's RPM/TPM limits and request an increase before launch.

---

## WIRING (return to Orchestrator)

```
main.py: include resilience.health.router (no prefix)
llm/hooks.py: CALL = call_with_fallback
gunicorn.conf.py: workers/timeout from sizing table
database.py: pool_size/max_overflow from sizing table
deploy configs: healthcheck path /ready, autoscale max instances
```

---

## Definition of Done (L11)

- [ ] No in-memory/local-disk state (grep for module-level dicts used as stores, local file writes)
- [ ] `/health` and `/ready` live; host health check uses `/ready`
- [ ] Pool sizing table filled in; pooled DB URL used in production
- [ ] LLM fallback path tested: primary error → fallback → 503 message if both fail
- [ ] Autoscale max set; provider rate-limit tier checked against peak users
- [ ] k6 launch test passes thresholds at INITIAL.md peak concurrency
