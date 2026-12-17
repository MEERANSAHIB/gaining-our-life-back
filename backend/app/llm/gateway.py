"""Single LLM Gateway contract — all AI calls pass exclusively through here (L02, L08-L12)."""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass

from app.config import Settings, get_settings
from app.llm.hooks import run_after_hooks, run_before_hooks
from app.llm.prompts.v1.coach import PATTERN_COACH_SYSTEM, PROMPT_VERSION, URGE_CHECK_SYSTEM
from app.llm.providers.fake import generate_fake_completion
from app.llm.providers.gemini import generate_gemini_completion
from app.resilience.fallback import ProviderCallOutcome, call_with_fallback
from sqlalchemy.ext.asyncio import AsyncSession


@dataclass(frozen=True)
class LLMContext:
    user_id: uuid.UUID
    plan: str
    feature: str
    structured_summary: str
    untrusted_context: str
    max_tokens: int = 450
    prompt_version: str = PROMPT_VERSION


@dataclass(frozen=True)
class LLMResult:
    text: str
    model: str
    prompt_version: str
    input_tokens: int
    output_tokens: int
    cost_inr: float
    cached: bool
    used_fallback: bool
    injection_flagged: bool
    latency_ms: int


async def generate(
    db: AsyncSession,
    ctx: LLMContext,
    settings: Settings | None = None,
) -> LLMResult:
    """Execute full hook + gateway + fallback pipeline and return normalized LLMResult."""
    s = settings or get_settings()
    started = time.perf_counter()

    system_prompt = URGE_CHECK_SYSTEM if ctx.feature == "urge_check" else PATTERN_COACH_SYSTEM
    primary_model = s.llm_primary_model
    fallback_model = s.llm_fallback_model

    before = await run_before_hooks(
        db=db,
        settings=s,
        user_id=ctx.user_id,
        plan=ctx.plan,
        feature=ctx.feature,
        prompt_version=ctx.prompt_version,
        model=primary_model,
        untrusted_user_context=ctx.untrusted_context,
        cache_payload={
            "structured_summary": ctx.structured_summary,
            "untrusted_context": ctx.untrusted_context,
            "max_tokens": ctx.max_tokens,
        },
    )

    if before.cached_text is not None:
        latency_ms = max(1, int((time.perf_counter() - started) * 1000))
        await run_after_hooks(
            db=db,
            settings=s,
            user_id=ctx.user_id,
            feature=ctx.feature,
            model=primary_model,
            text=before.cached_text,
            input_tokens=0,
            output_tokens=0,
            cached=True,
            used_fallback=False,
            injection_flagged=before.injection.flagged,
            latency_ms=latency_ms,
            cache_key=before.cache_key,
        )
        return LLMResult(
            text=before.cached_text,
            model=primary_model,
            prompt_version=ctx.prompt_version,
            input_tokens=0,
            output_tokens=0,
            cost_inr=0.0,
            cached=True,
            used_fallback=False,
            injection_flagged=before.injection.flagged,
            latency_ms=latency_ms,
        )

    composed_prompt = (
        f"Structured behavioral summary:\n{ctx.structured_summary}\n\n"
        f"{before.injection.sanitized_text}"
    )

    async def invoke_model(model_name: str) -> tuple[str, int, int]:
        if s.llm_fake or not s.gemini_api_key.strip():
            return await generate_fake_completion(ctx.feature, model_name, composed_prompt)
        return await generate_gemini_completion(
            api_key=s.gemini_api_key.strip(),
            model=model_name,
            system_prompt=system_prompt,
            user_prompt=composed_prompt,
            max_tokens=ctx.max_tokens,
            timeout_seconds=s.llm_timeout_seconds,
        )

    outcome: ProviderCallOutcome = await call_with_fallback(
        primary_model=primary_model,
        fallback_model=fallback_model,
        call_fn=invoke_model,
    )

    latency_ms = max(1, int((time.perf_counter() - started) * 1000))
    await run_after_hooks(
        db=db,
        settings=s,
        user_id=ctx.user_id,
        feature=ctx.feature,
        model=outcome.model,
        text=outcome.text,
        input_tokens=outcome.input_tokens,
        output_tokens=outcome.output_tokens,
        cached=False,
        used_fallback=outcome.used_fallback,
        injection_flagged=before.injection.flagged,
        latency_ms=latency_ms,
        cache_key=before.cache_key,
    )

    return LLMResult(
        text=outcome.text,
        model=outcome.model,
        prompt_version=ctx.prompt_version,
        input_tokens=outcome.input_tokens,
        output_tokens=outcome.output_tokens,
        cost_inr=0.0,
        cached=False,
        used_fallback=outcome.used_fallback,
        injection_flagged=before.injection.flagged,
        latency_ms=latency_ms,
    )
