"""Ordered LLM lifecycle hooks following CLAUDE.md / ORCHESTRATOR.md (L08, L09, L10, L12)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass

import sentry_sdk
import structlog
from app.cache.service import build_cache_key, get_cached_response, store_cached_response
from app.config import Settings
from app.limits.service import enforce_daily_ai_quota, record_usage_event
from app.security.injection import InjectionCheckResult, screen_and_wrap_untrusted_text
from sqlalchemy.ext.asyncio import AsyncSession

logger = structlog.get_logger(__name__)


@dataclass
class HookState:
    injection: InjectionCheckResult
    cache_key: str
    cached_text: str | None = None


async def run_before_hooks(
    db: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    plan: str,
    feature: str,
    prompt_version: str,
    model: str,
    untrusted_user_context: str,
    cache_payload: dict[str, object],
) -> HookState:
    """Execute BEFORE hooks in strict order: [injection_guard, quota_check, cache_lookup]."""
    # 1. injection_guard (L08)
    injection = screen_and_wrap_untrusted_text(untrusted_user_context)
    if injection.flagged:
        logger.warning(
            "llm_prompt_injection_flagged",
            user_id=str(user_id),
            feature=feature,
            matched_rule=injection.matched_rule,
        )

    # 2. quota_check (L09)
    await enforce_daily_ai_quota(db, user_id, plan, settings)

    # 3. cache_lookup (L10)
    cache_key = build_cache_key(user_id, feature, prompt_version, model, cache_payload)
    cached_text = await get_cached_response(db, cache_key, settings)

    return HookState(injection=injection, cache_key=cache_key, cached_text=cached_text)


async def run_after_hooks(
    db: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    feature: str,
    model: str,
    text: str,
    input_tokens: int,
    output_tokens: int,
    cached: bool,
    used_fallback: bool,
    injection_flagged: bool,
    latency_ms: int,
    cache_key: str,
    ttl_seconds: int = 1800,
) -> None:
    """Execute AFTER hooks in strict order: [trace, usage_record, cache_store]."""
    # 5. trace (L12)
    logger.info(
        "llm_call_completed",
        user_id=str(user_id),
        feature=feature,
        model=model,
        input_tokens=0 if cached else input_tokens,
        output_tokens=0 if cached else output_tokens,
        cached=cached,
        used_fallback=used_fallback,
        injection_flagged=injection_flagged,
        latency_ms=latency_ms,
    )
    if settings.sentry_dsn.strip():
        sentry_sdk.add_breadcrumb(
            category="llm",
            message=f"{feature} ({model})",
            data={"cached": cached, "fallback": used_fallback, "latency_ms": latency_ms},
        )

    # 6. usage_record (L09)
    await record_usage_event(
        db=db,
        user_id=user_id,
        feature=feature,
        model=model,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        cached=cached,
    )

    # 7. cache_store (L10)
    if not cached and text:
        await store_cached_response(
            db=db,
            cache_key=cache_key,
            value_text=text,
            model=model,
            ttl_seconds=ttl_seconds,
            settings=settings,
        )
