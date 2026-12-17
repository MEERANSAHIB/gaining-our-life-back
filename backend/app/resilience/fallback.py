"""Resilient primary -> fallback LLM invocation helper (L11)."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass

import structlog
from fastapi import status

from app.exceptions import AppError

logger = structlog.get_logger(__name__)


@dataclass(frozen=True)
class ProviderCallOutcome:
    text: str
    model: str
    input_tokens: int
    output_tokens: int
    used_fallback: bool


async def call_with_fallback(
    primary_model: str,
    fallback_model: str,
    call_fn: Callable[[str], Awaitable[tuple[str, int, int]]],
) -> ProviderCallOutcome:
    """Try primary model, fall back on transient failure, or raise 503 if both fail."""
    try:
        text, in_tok, out_tok = await call_fn(primary_model)
        return ProviderCallOutcome(
            text=text,
            model=primary_model,
            input_tokens=in_tok,
            output_tokens=out_tok,
            used_fallback=False,
        )
    except Exception as primary_exc:
        logger.warning(
            "llm_primary_failed_switching_fallback",
            primary_model=primary_model,
            fallback_model=fallback_model,
            error=str(primary_exc),
        )

    try:
        text, in_tok, out_tok = await call_fn(fallback_model)
        return ProviderCallOutcome(
            text=text,
            model=fallback_model,
            input_tokens=in_tok,
            output_tokens=out_tok,
            used_fallback=True,
        )
    except Exception as fallback_exc:
        logger.error(
            "llm_primary_and_fallback_failed",
            fallback_model=fallback_model,
            error=str(fallback_exc),
        )
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI Coach is temporarily unavailable right now. Your detox stats and journal remain fully online.",
            headers={"Retry-After": "30"},
        ) from fallback_exc
