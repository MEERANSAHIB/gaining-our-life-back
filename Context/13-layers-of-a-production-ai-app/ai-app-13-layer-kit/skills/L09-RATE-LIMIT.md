# L09 Rate Limiting Skill

> Three walls between your users and your bill: per-request rate limits, per-plan daily quotas, and a hard spend cap at the provider.

---

## Rules

- Rate limit every public endpoint by user id (logged in) or IP (anonymous). Stricter limits on `/auth/login`, `/auth/register` and AI endpoints.
- Counters live in Redis (shared across all instances), never in process memory.
- AI endpoints also check a **daily token quota** per plan before the provider call.
- Every LLM call records tokens and cost in `usage_events` (AFTER hook).
- Over limit → `429` with `Retry-After` and a human message. Never 500, never a silent drop.
- Provider 429s are retried with exponential backoff + jitter (max 3), then handed to L11 fallback.
- A monthly spend cap is set in every provider console (manual step, listed in `docs/DEPLOY.md`).

---

## Structure

```
backend/app/limits/
├── plans.py         # limits per plan (from INITIAL.md)
├── limiter.py       # Redis sliding-window limiter + FastAPI dependency
├── quota.py         # quota_check (BEFORE hook) + usage_record (AFTER hook)
├── pricing.py       # cost per 1M tokens per model (INR)
├── backoff.py       # with_backoff() for provider 429s (used by L11 fallback)
└── router.py        # GET /usage/me
```

---

## plans.py

```python
PLANS = {
    "free": {"rpm": 10, "ai_per_day": 30, "tokens_per_day": 50_000},
    "pro":  {"rpm": 30, "ai_per_day": 500, "tokens_per_day": 1_000_000},
}
ANON = {"rpm": 5}
AUTH_ENDPOINTS = {"rpm": 5}   # login/register per IP
```

---

## limiter.py (sliding window with a Redis sorted set)

```python
import time, uuid
from fastapi import Depends, Request
from redis.asyncio import Redis
from app.config import settings
from app.exceptions import LimitError

redis = Redis.from_url(settings.REDIS_URL, decode_responses=True)

async def hit(key: str, limit: int, window_s: int = 60) -> tuple[bool, int]:
    now = time.time()
    k = f"rl:{key}"
    async with redis.pipeline(transaction=True) as p:
        p.zremrangebyscore(k, 0, now - window_s)
        p.zadd(k, {uuid.uuid4().hex: now})
        p.zcard(k)
        p.expire(k, window_s)
        _, _, count, _ = await p.execute()
    retry_after = window_s if count > limit else 0
    return count <= limit, retry_after

def rate_limit(scope: str, per_minute: int | None = None):
    async def dep(request: Request, user=Depends(get_optional_user)):
        ident = f"u:{user.id}" if user else f"ip:{client_ip(request)}"
        limit = per_minute or (PLANS[user.plan]["rpm"] if user else ANON["rpm"])
        ok, retry = await hit(f"{scope}:{ident}", limit)
        if not ok:
            err = LimitError("Too many requests. Please slow down.")
            err.headers = {"Retry-After": str(retry)}
            raise err
    return dep

def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    return fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "unknown")
```

Usage: `@router.post("/login", dependencies=[Depends(rate_limit("login", per_minute=5))])`.
The `AppError` handler (L02) must copy `exc.headers` onto the response; include this in WIRING if missing.

---

## quota.py (gateway hooks)

```python
from datetime import date
from app.limits.plans import PLANS
from app.limits.pricing import cost_inr

def _key(user_id) -> str:
    return f"quota:{user_id}:{date.today().isoformat()}"

async def quota_check(ctx):
    used = await redis.hgetall(_key(ctx.user_id))
    plan = PLANS[ctx.plan]
    if int(used.get("calls", 0)) >= plan["ai_per_day"] or int(used.get("tokens", 0)) >= plan["tokens_per_day"]:
        err = LimitError("Daily AI limit reached. Upgrade to Pro or try again tomorrow.")
        err.headers = {"Retry-After": str(seconds_until_midnight_ist())}
        raise err
    return None

async def usage_record(ctx, result):
    tokens = result.input_tokens + result.output_tokens
    k = _key(ctx.user_id)
    async with redis.pipeline() as p:
        p.hincrby(k, "calls", 1)
        p.hincrby(k, "tokens", 0 if result.cached else tokens)
        p.expire(k, 60 * 60 * 26)
        await p.execute()
    result.cost_inr = 0.0 if result.cached else cost_inr(result.model, result.input_tokens, result.output_tokens)
    await save_usage_event(ctx, result)      # row in usage_events (L03 model)
```

## pricing.py

```python
# INR per 1M tokens. Update from provider pricing pages; keep a "last checked" date.
PRICES_LAST_CHECKED = "YYYY-MM-DD"
PRICES = {"claude-sonnet-5-5": {"in": 0.0, "out": 0.0}, "gpt-4.1-mini": {"in": 0.0, "out": 0.0}}

def cost_inr(model: str, tin: int, tout: int) -> float:
    p = PRICES.get(model, {"in": 0.0, "out": 0.0})
    return round((tin * p["in"] + tout * p["out"]) / 1_000_000, 4)
```

## Provider Backoff

```python
# limits/backoff.py
import asyncio, random
import anthropic, openai

async def with_backoff(call, ctx, tries: int = 3):
    for attempt in range(tries):
        try:
            return await call(ctx)
        except (anthropic.RateLimitError, openai.RateLimitError):
            if attempt == tries - 1:
                raise
            await asyncio.sleep((2 ** attempt) + random.random())
```

---

## WIRING (return to Orchestrator)

```
llm/hooks.py: BEFORE.append(quota_check)  (after injection_guard)
llm/hooks.py: AFTER.append(usage_record)  (after trace)
main.py: include limits.router at /api/v1
routers: add Depends(rate_limit(...)) to auth + AI endpoints
exceptions.py: AppError handler copies exc.headers to the response
```

---

## Definition of Done (L09)

- [ ] Redis limiter on all public endpoints; login/register 5/min/IP; AI endpoints per plan
- [ ] Daily quota enforced before provider calls; usage recorded after every call (cached calls cost 0)
- [ ] 429 responses include `Retry-After` and a clear message
- [ ] Provider 429 → backoff → fallback (L11)
- [ ] `GET /api/v1/usage/me` returns today's calls, tokens, limits
- [ ] Spend caps + alert emails set in each provider console (checklist in docs/DEPLOY.md)
- [ ] Tests: 11th request in a minute on free → 429; quota exhausted → 429
