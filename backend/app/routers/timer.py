"""Detox stopwatch router (L02)."""

from __future__ import annotations

from fastapi import APIRouter, Body, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_user
from app.models.detox import DetoxTimer
from app.models.user import User
from app.schemas.detox import BackdateTimerRequest, TimerStateOut, UrgeDefeatedRequest
from app.services import detox_service

router = APIRouter(prefix="/timer", tags=["timer"])


def timer_to_out(t: DetoxTimer) -> TimerStateOut:
    return TimerStateOut(
        is_running=t.is_running,
        current_lap_start_ms=t.current_lap_start_ms,
        accumulated_ms=t.accumulated_ms,
        streak_initial_start_ms=t.streak_initial_start_ms,
        urges_defeated=t.urges_defeated,
        updated_at=t.updated_at,
    )


@router.get("", response_model=TimerStateOut)
async def read_timer(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TimerStateOut:
    return timer_to_out(await detox_service.get_or_create_timer(db, user.id))


@router.post("/start", response_model=TimerStateOut)
async def start_timer(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TimerStateOut:
    return timer_to_out(await detox_service.start_timer(db, user.id))


@router.post("/reset", response_model=TimerStateOut)
async def reset_timer(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TimerStateOut:
    return timer_to_out(await detox_service.reset_timer(db, user.id))


@router.post("/backdate", response_model=TimerStateOut)
async def backdate_timer(
    body: BackdateTimerRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TimerStateOut:
    return timer_to_out(await detox_service.backdate_timer(db, user.id, body.start_time_ms))


@router.post("/urge-defeated", response_model=TimerStateOut)
async def urge_defeated(
    body: UrgeDefeatedRequest | None = Body(default=None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TimerStateOut:
    if body is None:
        return timer_to_out(await detox_service.increment_urge_defeated(db, user.id))
    return timer_to_out(
        await detox_service.increment_urge_defeated(
            db,
            user.id,
            source=body.source,
            at_ms=body.at_ms,
            client_event_id=body.client_event_id,
            package=body.package,
        )
    )
