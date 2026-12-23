"""Relapse laps & account reset router (L02, L08)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_user
from app.models.detox import DetoxLap
from app.models.user import User
from app.routers.timer import timer_to_out
from app.schemas.detox import (
    ImportBackupRequest,
    ImportResultOut,
    LapCreateRequest,
    LapOut,
    TimerStateOut,
)
from app.services import detox_service

router = APIRouter(tags=["laps"])


def _lap_to_out(lap: DetoxLap) -> LapOut:
    return LapOut(
        id=lap.id,
        client_event_id=lap.client_event_id,
        source=lap.source,
        duration_ms=lap.duration_ms,
        hours_avoided=float(lap.hours_avoided),
        started_at_ms=lap.started_at_ms,
        relapsed_at_ms=lap.relapsed_at_ms,
        time_of_day_bucket=lap.time_of_day_bucket,
        platform=lap.platform,
        triggers=list(lap.triggers or []),
        what_happened_before=lap.what_happened_before,
        feeling_before=lap.feeling_before,
        feeling_before_note=lap.feeling_before_note,
        feeling_after=lap.feeling_after,
        feeling_after_note=lap.feeling_after_note,
        relapse_duration=lap.relapse_duration,
        next_time_plan=lap.next_time_plan,
        created_at=lap.created_at,
    )


@router.get("/laps", response_model=list[LapOut])
async def list_laps(
    bucket: str = Query(default="ALL", max_length=20),
    q: str = Query(default="", max_length=120),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LapOut]:
    laps = await detox_service.list_laps(db, user.id, bucket=bucket, query_text=q)
    return [_lap_to_out(lap) for lap in laps]


@router.post("/laps", response_model=dict[str, object], status_code=status.HTTP_201_CREATED)
async def create_lap(
    body: LapCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    lap, timer = await detox_service.create_relapse_lap(db, user.id, body)
    return {
        "lap": _lap_to_out(lap),
        "timer": timer_to_out(timer),
    }


@router.delete("/laps/{lap_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_lap(
    lap_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await detox_service.delete_lap(db, user.id, lap_id)


@router.post("/laps/import", response_model=ImportResultOut)
async def import_laps(
    body: ImportBackupRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ImportResultOut:
    imported, skipped = await detox_service.import_backup(db, user.id, body)
    return ImportResultOut(imported_count=imported, skipped_duplicates=skipped)


@router.post("/laps/demo", response_model=ImportResultOut)
async def load_demo_laps(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ImportResultOut:
    imported = await detox_service.insert_demo_laps(db, user.id)
    return ImportResultOut(imported_count=imported, skipped_duplicates=0)


@router.delete("/account/data", response_model=TimerStateOut)
async def reset_all_data(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TimerStateOut:
    timer = await detox_service.reset_account_data(db, user.id)
    return timer_to_out(timer)
