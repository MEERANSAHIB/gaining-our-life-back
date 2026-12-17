"""AI Pattern Coach and 90s Urge Companion endpoints (L02, L08-L12)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.limits.service import enforce_rate_limit, get_plan_limits
from app.models.user import User
from app.schemas.ai import AiCoachResponseOut, PatternCoachRequest, UrgeCheckRequest
from app.services import coach_service

router = APIRouter(prefix="/ai", tags=["ai"])


@router.post("/pattern-coach", response_model=AiCoachResponseOut)
async def pattern_coach(
    body: PatternCoachRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AiCoachResponseOut:
    limits = get_plan_limits(user.plan, settings)
    await enforce_rate_limit(
        db=db,
        bucket_key=f"ai_user:{user.id}",
        limit=limits.requests_per_min,
        window_seconds=60,
        settings=settings,
    )
    result = await coach_service.generate_pattern_coach_insight(
        db=db,
        settings=settings,
        user_id=user.id,
        plan=user.plan,
        include_notes=body.include_notes,
        focus_question=body.focus_question,
    )
    return AiCoachResponseOut(
        summary_md=result.text,
        model=result.model,
        prompt_version=result.prompt_version,
        cached=result.cached,
        used_fallback=result.used_fallback,
        injection_flagged=result.injection_flagged,
        latency_ms=result.latency_ms,
    )


@router.post("/urge-check", response_model=AiCoachResponseOut)
async def urge_check(
    body: UrgeCheckRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AiCoachResponseOut:
    limits = get_plan_limits(user.plan, settings)
    await enforce_rate_limit(
        db=db,
        bucket_key=f"ai_user:{user.id}",
        limit=limits.requests_per_min,
        window_seconds=60,
        settings=settings,
    )
    result = await coach_service.generate_urge_check_insight(
        db=db,
        settings=settings,
        user_id=user.id,
        plan=user.plan,
        current_trigger=body.current_trigger,
        include_notes=body.include_notes,
    )
    return AiCoachResponseOut(
        summary_md=result.text,
        model=result.model,
        prompt_version=result.prompt_version,
        cached=result.cached,
        used_fallback=result.used_fallback,
        injection_flagged=result.injection_flagged,
        latency_ms=result.latency_ms,
    )
