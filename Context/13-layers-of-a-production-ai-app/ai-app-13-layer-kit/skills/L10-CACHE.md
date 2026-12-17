# L10 Caching & CDN Skill

> Don't pay twice for the same answer. Versioned AI response cache in Redis, provider prompt caching for long stable prompts, CDN for static assets.

---

## Rules

- Cache only what is safe to share: either public answers (same for everyone) or keys that include `user_id`.
- Every AI cache key includes `feature + prompt_version + model + normalised input` (+ `user_id` if personal). Changing a prompt version invalidates old answers automatically.
- Every entry has a TTL. No "forever" caches.
- Never cache: account data, balances, live stock/prices, anything with PII under a shared key.
- Long, stable prompt prefixes (system prompt, policy docs, few-shot examples) go FIRST in the prompt so provider prompt caching can apply. Timestamps and per-request ids go LAST.
- Static frontend assets are served through a CDN with long cache headers (hashed filenames).

---

## Structure

```
backend/app/cache/
├── redis_cache.py     # get/set JSON with TTL, namespaced keys
├── llm_cache.py       # cache_lookup (BEFORE hook) + cache_store (AFTER hook)
├── policy.py          # which features are cacheable, TTL, shared vs per-user
└── http.py            # Cache-Control helpers for GET endpoints
```

---

## policy.py

```python
# feature -> cache policy (from INITIAL.md "Cacheable?" field)
CACHE_POLICY = {
    "faq_answer":     {"enabled": True,  "ttl": 86_400, "scope": "shared"},
    "resume_rewrite": {"enabled": True,  "ttl": 3_600,  "scope": "user"},
    "support_agent":  {"enabled": False},
}
```

---

## llm_cache.py

```python
import hashlib, json
from app.cache.policy import CACHE_POLICY
from app.cache.redis_cache import cache_get, cache_set
from app.llm.types import LLMContext, LLMResult

def _norm(text: str) -> str:
    return " ".join(text.lower().split())

def cache_key(ctx: LLMContext) -> str | None:
    pol = CACHE_POLICY.get(ctx.feature, {})
    if not pol.get("enabled"):
        return None
    payload = json.dumps({"m": ctx.messages, "s": ctx.system[:200]}, sort_keys=True, default=str)
    digest = hashlib.sha256(_norm(payload).encode()).hexdigest()
    owner = f":{ctx.user_id}" if pol["scope"] == "user" else ""
    return f"llm:{ctx.feature}:{ctx.prompt_version}:{ctx.model or 'default'}{owner}:{digest}"

async def cache_lookup(ctx: LLMContext) -> LLMResult | None:
    key = cache_key(ctx)
    if key is None:
        return None
    hit = await cache_get(key)
    if hit:
        ctx.meta["cache"] = "hit"
        return LLMResult(**hit, cached=True)
    ctx.meta["cache"] = "miss"
    return None

async def cache_store(ctx: LLMContext, result: LLMResult) -> None:
    key = cache_key(ctx)
    if key and not result.cached:
        await cache_set(key, {"text": result.text, "model": result.model}, ttl=CACHE_POLICY[ctx.feature]["ttl"])
```

Cache hits still pass through AFTER hooks with `cached=True`, so L09 records a zero-cost usage event and L12 logs the hit.

---

## Provider Prompt Caching (Anthropic example)

```python
# llm/providers/anthropic.py (L10 returns this change as WIRING for L02's file)
system_blocks = [
    {"type": "text", "text": ctx.system, "cache_control": {"type": "ephemeral"}},  # long, stable prefix
]
msg = await client.messages.create(model=model, max_tokens=ctx.max_tokens, system=system_blocks, messages=ctx.messages)
```

OpenAI applies prompt caching automatically to long repeated prefixes; keep the stable part first.

---

## HTTP Caching for Read Endpoints

```python
# cache/http.py
from fastapi import Response

def public_cache(response: Response, seconds: int = 300) -> None:
    response.headers["Cache-Control"] = f"public, max-age={seconds}, stale-while-revalidate=60"

def private_no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"
```

Public catalogue/FAQ endpoints use `public_cache`; anything per-user uses `private_no_store`.

---

## CDN

- Frontend on Vercel/Netlify/Cloudflare Pages is CDN-served by default.
- `nginx.conf` / host config: `Cache-Control: public, max-age=31536000, immutable` for `/assets/*`; `no-cache` for `index.html`.
- User-uploaded public images: serve via the storage provider's CDN (R2 public bucket or CloudFront), never via the API.

---

## WIRING (return to Orchestrator)

```
llm/hooks.py: BEFORE.append(cache_lookup)   (after quota_check)
llm/hooks.py: AFTER.append(cache_store)     (last)
llm/providers/anthropic.py: system as cache_control blocks
```

---

## Definition of Done (L10)

- [ ] Cache policy defined per AI feature; personal features keyed by `user_id`
- [ ] Keys include prompt version + model; all entries have TTL
- [ ] Cache hit returns in <100 ms and records a zero-cost usage event
- [ ] Provider prompt caching enabled for long stable prompts
- [ ] Per-user endpoints send `private, no-store`; static assets long-cached via CDN
- [ ] Tests: same input twice → second is `cached=True`; prompt version bump → miss; user A never gets user B's cached answer
