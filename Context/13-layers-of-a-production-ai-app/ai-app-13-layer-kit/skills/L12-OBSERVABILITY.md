# L12 Error Tracking & Logs Skill

> Know it broke before users tell you. Sentry for errors, structlog JSON logs with request ids, Langfuse traces for every LLM call with tokens, cost and latency, uptime checks and a few alerts that matter.

---

## Rules

- Logs are JSON (structlog) with `request_id`, `user_id`, `route`, `status`, `latency_ms`. No `print()`.
- Every request gets an `X-Request-ID` (incoming or generated) returned in the response header.
- Never log secrets, passwords, tokens, full card/Aadhaar/PAN numbers, or raw documents. Prompts are logged to Langfuse (access-controlled), not to plain logs.
- Every LLM call produces a trace: feature, prompt_version, model, tokens, cost, latency, cache hit, fallback, injection flag.
- Alerts only on things a human must act on: error rate, p95 latency, `/ready` down, daily AI spend over budget.

---

## Structure

```
backend/app/observability/
├── logging.py        # structlog JSON config
├── request_id.py     # RequestIdMiddleware
├── sentry.py         # init_sentry()
└── llm_trace.py      # trace (AFTER hook) via Langfuse
frontend/src/lib/monitoring.ts   # Sentry browser init
docs/ALERTS.md                   # alert rules + uptime checks
```

---

## logging.py

```python
import logging, structlog

def configure_logging(level: str = "INFO") -> None:
    logging.basicConfig(format="%(message)s", level=level)
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            redact_processor,
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(logging.getLevelName(level)),
    )

SENSITIVE = {"password", "token", "authorization", "api_key", "secret", "refresh_token"}

def redact_processor(_, __, event: dict) -> dict:
    for k in list(event):
        if k.lower() in SENSITIVE:
            event[k] = "[REDACTED]"
    return event
```

## request_id.py

```python
import time, uuid, structlog
from starlette.middleware.base import BaseHTTPMiddleware

log = structlog.get_logger()

class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex
        structlog.contextvars.bind_contextvars(request_id=rid, route=request.url.path)
        start = time.perf_counter()
        try:
            resp = await call_next(request)
        finally:
            structlog.contextvars.clear_contextvars()
        resp.headers["X-Request-ID"] = rid
        log.info("request", request_id=rid, status=resp.status_code,
                 latency_ms=int((time.perf_counter() - start) * 1000))
        return resp
```

## sentry.py

```python
import sentry_sdk
from app.config import settings

def init_sentry() -> None:
    if settings.SENTRY_DSN:
        sentry_sdk.init(dsn=settings.SENTRY_DSN, environment=settings.APP_ENV,
                        traces_sample_rate=0.1, send_default_pii=False)
```

## llm_trace.py (AFTER hook)

```python
import structlog
from langfuse import Langfuse
from app.config import settings

log = structlog.get_logger()
lf = Langfuse() if settings.LANGFUSE_PUBLIC_KEY else None

async def trace(ctx, result) -> None:
    meta = {"feature": ctx.feature, "prompt_version": ctx.prompt_version, "model": result.model,
            "input_tokens": result.input_tokens, "output_tokens": result.output_tokens,
            "cost_inr": result.cost_inr, "latency_ms": result.latency_ms, "cached": result.cached,
            "fallback": ctx.meta.get("fallback", False), "injection_suspected": ctx.meta.get("injection_suspected", False)}
    log.info("llm_call", user_id=str(ctx.user_id), **meta)          # no prompt text in plain logs
    if lf:
        lf.generation(name=ctx.feature, user_id=str(ctx.user_id), model=result.model,
                      input=ctx.messages, output=result.text, metadata=meta,
                      usage={"input": result.input_tokens, "output": result.output_tokens})
```

Check the Langfuse SDK version in use and adapt the call (v2 `generation()` vs v3 `start_generation()`); keep the same metadata.

## frontend/src/lib/monitoring.ts

```typescript
import * as Sentry from "@sentry/react";

export function initMonitoring(): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({ dsn, environment: import.meta.env.MODE, tracesSampleRate: 0.1, sendDefaultPii: false });
}
```

---

## docs/ALERTS.md (write this)

| Alert | Condition | Channel |
|-------|-----------|---------|
| API down | `/ready` fails 2 checks in a row (UptimeRobot / Better Stack, 1-min interval) | phone + Slack/WhatsApp |
| Error spike | Sentry: >20 events in 5 min on production | Slack |
| Slow API | p95 latency > 3s for 10 min | Slack |
| AI spend | daily `sum(cost_inr)` > budget (query on `usage_events`, run by an arq cron) | email |
| Fallback active | `fallback=true` traces > 10% for 15 min | Slack |

---

## WIRING (return to Orchestrator)

```
main.py: configure_logging(); init_sentry(); app.add_middleware(RequestIdMiddleware)  (outermost middleware)
llm/hooks.py: AFTER.insert(0, trace)
frontend/src/main.tsx: import { initMonitoring } from "./lib/monitoring"; initMonitoring();
requirements.txt: structlog, sentry-sdk[fastapi], langfuse · package.json: @sentry/react
```

---

## Definition of Done (L12)

- [ ] JSON logs with request_id on every request; `X-Request-ID` header returned
- [ ] Redaction processor active; grep shows no secrets/PII logged
- [ ] Sentry on backend + frontend (no PII), environment tagged
- [ ] Every LLM call traced with tokens, cost, latency, cache, fallback, injection flag
- [ ] Uptime check on `/ready`; alert rules in docs/ALERTS.md
- [ ] A forced test error appears in Sentry with request id
