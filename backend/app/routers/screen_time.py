"""Daily screen-time aggregate ingestion and summary endpoints (F1)."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.limits.service import enforce_rate_limit
from app.models.user import User
from app.schemas.screen_time import (
    ScreenTimeDailyPutRequest,
    ScreenTimePutResultOut,
    ScreenTimeSummaryOut,
)
from app.services import screen_time_service

router = APIRouter(prefix="/screen-time", tags=["screen-time"])


@router.put("/daily", response_model=ScreenTimePutResultOut)
async def put_daily_screen_time(
    body: ScreenTimeDailyPutRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ScreenTimePutResultOut:
    await enforce_rate_limit(
        db=db,
        bucket_key=f"screen_time_put:{user.id}",
        limit=30,
        window_seconds=60,
        settings=settings,
    )
    upserted = await screen_time_service.upsert_daily_totals(db, user.id, body.days)
    return ScreenTimePutResultOut(upserted_count=upserted)


@router.get("/summary", response_model=ScreenTimeSummaryOut)
async def read_screen_time_summary(
    range_key: Literal["7d", "30d", "90d"] = Query(default="7d", alias="range"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ScreenTimeSummaryOut:
    return await screen_time_service.get_screen_time_summary(db, user.id, range_key)
