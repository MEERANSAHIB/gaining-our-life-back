# L02 API & Backend Skill

> FastAPI + Pydantic v2 + the LLM gateway. The only trusted place for secrets, prompts and decisions.

---

## Rules

- Routers are thin: validate → call service → return schema. Business logic lives in `services/`.
- Every endpoint on user data takes `user: User = Depends(get_current_user)` and passes `user.id` down.
- Correct status codes: 400 bad input, 401 no session, 403 not allowed, 404 not found (also for "not yours"), 409 conflict, 422 validation, 429 limit, 502/503 provider down.
- Every LLM call goes through `app/llm/gateway.py` with `max_tokens` set.
- System prompts live in `app/llm/prompts/<feature>.py` with a `PROMPT_VERSION`, a `build(...) -> LLMContext` function, and a plain-text copy in `prompts/exported/<feature>.txt` (with `{{input}}` placeholder) for L07 evals.
- Users never see stack traces.

---

## Structure

```
backend/app/
├── main.py            # app factory, middleware, routers (Orchestrator wires layers here)
├── config.py          # pydantic-settings
├── dependencies.py    # get_db, get_current_user (implemented by L04)
├── exceptions.py      # AppError family + handlers
├── routers/  schemas/  services/
└── llm/
    ├── gateway.py     # generate(), stream(), hook runner
    ├── hooks.py       # ordered hook registry (filled during WIRING)
    ├── types.py       # LLMContext, LLMResult
    ├── providers/anthropic.py, providers/openai.py, providers/fake.py (used when LLM_FAKE=1)
    └── prompts/<feature>.py + prompts/exported/<feature>.txt (plain text copy for promptfoo evals)
```

---

## main.py

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.exceptions import register_exception_handlers

def create_app() -> FastAPI:
    app = FastAPI(title=settings.APP_NAME, version="1.0.0",
                  docs_url="/docs" if settings.APP_ENV != "production" else None)
    app.add_middleware(CORSMiddleware, allow_origins=[settings.FRONTEND_URL],
                       allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
    register_exception_handlers(app)
    # Phase 2: auth (L04) + module routers are included here, all under prefix="/api/v1"
    # Phase 4 WIRING: layer middlewares + routers (usage, jobs, ready) added by the Orchestrator
    return app

app = create_app()

@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
```

---

## config.py

```python
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    APP_NAME: str = "AI App"
    APP_ENV: str = "development"
    FRONTEND_URL: str = "http://localhost:5173"
    DATABASE_URL: str
    REDIS_URL: str = "redis://localhost:6379/0"
    SECRET_KEY: str
    ANTHROPIC_API_KEY: str = ""
    OPENAI_API_KEY: str = ""
    LLM_PRIMARY_MODEL: str = "claude-sonnet-5-5"
    LLM_FALLBACK_MODEL: str = ""
    LLM_DEFAULT_MAX_TOKENS: int = 800
    LLM_TIMEOUT_SECONDS: int = 45
    LLM_FAKE: bool = False            # true in tests/load tests: no real provider calls
    STORAGE_ENDPOINT: str = ""
    STORAGE_BUCKET: str = "app-files"
    SENTRY_DSN: str = ""
    LANGFUSE_PUBLIC_KEY: str = ""
    LANGFUSE_SECRET_KEY: str = ""

settings = Settings()
```

---

## exceptions.py

```python
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
import structlog

log = structlog.get_logger()

class AppError(Exception):
    status_code = 400
    code = "bad_request"
    def __init__(self, message: str = "Request failed", headers: dict[str, str] | None = None):
        self.message = message
        self.headers = headers or {}   # e.g. Retry-After for 429

class NotFoundError(AppError): status_code, code = 404, "not_found"
class ForbiddenError(AppError): status_code, code = 403, "forbidden"
class ConflictError(AppError): status_code, code = 409, "conflict"
class LimitError(AppError): status_code, code = 429, "limit_reached"
class ProviderError(AppError): status_code, code = 503, "ai_unavailable"

def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse({"error": exc.code, "message": exc.message},
                            status_code=exc.status_code, headers=exc.headers)

    @app.exception_handler(Exception)
    async def unhandled(request: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled_error", path=request.url.path)
        return JSONResponse({"error": "server_error", "message": "Something went wrong"}, status_code=500)
```

---

## LLM Gateway (contract every layer plugs into)

```python
# llm/types.py
from dataclasses import dataclass, field
from uuid import UUID

@dataclass
class LLMContext:
    user_id: UUID
    plan: str
    feature: str
    prompt_version: str
    system: str
    messages: list[dict]
    max_tokens: int = 800
    model: str | None = None
    meta: dict = field(default_factory=dict)   # hooks share data here

@dataclass
class LLMResult:
    text: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    cost_inr: float = 0.0
    cached: bool = False
    latency_ms: int = 0
```

```python
# llm/hooks.py  - filled in the WIRING step, order matters
from typing import Awaitable, Callable
from app.llm.types import LLMContext, LLMResult

BeforeHook = Callable[[LLMContext], Awaitable[LLMResult | None]]   # return a result to short-circuit (cache hit)
AfterHook = Callable[[LLMContext, LLMResult], Awaitable[None]]

BEFORE: list[BeforeHook] = []   # L08 injection_guard, L09 quota_check, L10 cache_lookup
AFTER: list[AfterHook] = []     # L12 trace, L09 usage_record, L10 cache_store
CALL: Callable[[LLMContext], Awaitable[LLMResult]] | None = None   # L11 sets a call-with-fallback
```

```python
# llm/gateway.py
import time
from app.config import settings
from app.llm import hooks
from app.llm.providers import anthropic as primary, fake
from app.llm.types import LLMContext, LLMResult

async def generate(ctx: LLMContext) -> LLMResult:
    for before in hooks.BEFORE:
        short = await before(ctx)
        if short is not None:
            return short
    start = time.perf_counter()
    call = hooks.CALL or (fake.generate if settings.LLM_FAKE else primary.generate)
    result = await call(ctx)
    result.latency_ms = int((time.perf_counter() - start) * 1000)
    for after in hooks.AFTER:
        await after(ctx, result)
    return result
```

`stream()` follows the same pattern: run BEFORE hooks, yield chunks from the provider, build an `LLMResult` from the final usage, run AFTER hooks.

```python
# llm/providers/anthropic.py
from anthropic import AsyncAnthropic
from app.config import settings
from app.llm.types import LLMContext, LLMResult

client = AsyncAnthropic(api_key=settings.ANTHROPIC_API_KEY, timeout=settings.LLM_TIMEOUT_SECONDS)

async def generate(ctx: LLMContext) -> LLMResult:
    model = ctx.model or settings.LLM_PRIMARY_MODEL
    msg = await client.messages.create(model=model, max_tokens=ctx.max_tokens,
                                       system=ctx.system, messages=ctx.messages)
    return LLMResult(text=msg.content[0].text, model=model,
                     input_tokens=msg.usage.input_tokens, output_tokens=msg.usage.output_tokens)
```

---

## Streaming AI Endpoint

```python
# routers/<module>.py
from fastapi.responses import StreamingResponse

class RunAI(BaseModel):
    input: str = Field(min_length=1, max_length=4000)

@router.post("/{item_id}/ai")
async def run_ai(item_id: UUID, body: RunAI, user: User = Depends(get_current_user),
                 db: AsyncSession = Depends(get_db)):
    item = await item_service.get_owned(db, item_id, user.id)        # 404 if not owner
    ctx = prompts.resume_rewrite.build(user=user, item=item, text=body.input)
    return StreamingResponse(gateway.stream(ctx), media_type="text/plain")
```

---

## Webhooks (payments)

Verify the provider signature with the shared secret, confirm the payment via the provider API, and make the handler idempotent (store the event id; ignore repeats).

---

## Definition of Done (L02)

- [ ] All routers thin; logic in services; Pydantic schemas on every request + response
- [ ] Input length caps on every free-text field
- [ ] `LLM_FAKE=1` switches the gateway to `providers/fake.py`
- [ ] All LLM calls via `llm/gateway.py`; `max_tokens` always set; prompts versioned in `llm/prompts/`
- [ ] Correct status codes; generic messages to users; details only in logs
- [ ] `/health` returns 200; `/docs` disabled in production
- [ ] Webhooks verify signatures and are idempotent
- [ ] `ruff check` + `mypy` clean
