"""Per-user AI usage & plan quota router (L09)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.limits.service import get_plan_limits, get_today_usage_totals
from app.models.user import User
from app.schemas.ai import UsageSummaryOut

router = APIRouter(prefix="/usage", tags=["usage"])


@router.get("/me", response_model=UsageSummaryOut)
async def read_my_usage(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> UsageSummaryOut:
    limits = get_plan_limits(user.plan, settings)
    calls_today, tokens_today, cached_hits = await get_today_usage_totals(db, user.id)
    return UsageSummaryOut(
        plan=user.plan,
        calls_today=calls_today,
        daily_message_limit=limits.daily_messages,
        tokens_today=tokens_today,
        daily_token_limit=limits.daily_tokens,
        cached_hits_today=cached_hits,
        requests_per_min_limit=limits.requests_per_min,
    )
