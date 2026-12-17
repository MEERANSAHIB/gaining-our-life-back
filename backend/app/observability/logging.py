"""Structured JSON logging, PII redaction, X-Request-ID middleware, and optional Sentry (L12)."""

from __future__ import annotations

import logging
import re
import uuid
from collections.abc import Awaitable, Callable, MutableMapping
from contextvars import ContextVar
from typing import Any

import sentry_sdk
import structlog
from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

from app.config import Settings

request_id_ctx: ContextVar[str] = ContextVar("request_id", default="")

SECRET_KEYS = {
    "password",
    "password_hash",
    "token",
    "access_token",
    "refresh_token",
    "authorization",
    "cookie",
    "secret_key",
    "gemini_api_key",
    "api_key",
    "google_client_secret",
    "database_url",
}
REDACT_PATTERN = re.compile(r"(Bearer\s+[A-Za-z0-9\-_\.]+|AIza[0-9A-Za-z\-_]{10,}|sk-[A-Za-z0-9]{10,})")


def _redact_value(val: Any) -> Any:
    if isinstance(val, str):
        return REDACT_PATTERN.sub("[REDACTED]", val)
    if isinstance(val, dict):
        return {
            k: ("[REDACTED]" if str(k).lower() in SECRET_KEYS else _redact_value(v))
            for k, v in val.items()
        }
    if isinstance(val, list):
        return [_redact_value(v) for v in val]
    return val


def redact_sensitive_fields(
    logger: Any, method_name: str, event_dict: MutableMapping[str, Any]
) -> MutableMapping[str, Any]:
    """Structlog processor that masks secrets, tokens, and API keys."""
    for key in list(event_dict.keys()):
        if key.lower() in SECRET_KEYS:
            event_dict[key] = "[REDACTED]"
        else:
            event_dict[key] = _redact_value(event_dict[key])
    rid = request_id_ctx.get("")
    if rid and "request_id" not in event_dict:
        event_dict["request_id"] = rid
    return event_dict


def configure_logging(settings: Settings) -> None:
    """Configure structlog JSON output with request-id context and redaction."""
    level = getattr(logging, settings.log_level.upper(), logging.INFO)
    logging.basicConfig(level=level, format="%(message)s")

    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.stdlib.add_log_level,
            redact_sensitive_fields,
            structlog.processors.format_exc_info,
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(level),
        cache_logger_on_first_use=True,
    )


def init_sentry(settings: Settings) -> None:
    """Initialize Sentry cleanly when SENTRY_DSN is set (PII stripped by default)."""
    if not settings.sentry_dsn.strip():
        return
    sentry_sdk.init(
        dsn=settings.sentry_dsn.strip(),
        environment=settings.app_env,
        send_default_pii=False,
        traces_sample_rate=0.05 if settings.is_production else 0.2,
    )


class RequestIdMiddleware(BaseHTTPMiddleware):
    """Attach a correlation X-Request-ID to every request/response and structured log context."""

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        token = request_id_ctx.set(req_id)
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(request_id=req_id)
        try:
            response = await call_next(request)
            response.headers["X-Request-ID"] = req_id
            return response
        finally:
            request_id_ctx.reset(token)
            structlog.contextvars.clear_contextvars()
