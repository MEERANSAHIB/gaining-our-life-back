"""Idempotent offline-first push/pull sync endpoints for timer events (F8)."""

from __future__ import annotations

import time
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_user
from app.models.detox import DetoxLap, UrgeEvent
from app.models.sync import TimerEvent
from app.models.user import User
from app.services import detox_service
from app.services.timer_reducer import fold_timer_events

router = APIRouter(prefix="/sync", tags=["sync"])


class TimerEventPushItem(BaseModel):
    id: uuid.UUID
    kind: Literal["start", "pause", "reset", "backdate"]
    at_ms: int = Field(gt=0)
    payload: dict[str, Any] = Field(default_factory=dict)
    device_id: str | None = Field(default=None, max_length=64)


class SyncPushRequest(BaseModel):
    timer_events: list[TimerEventPushItem] = Field(default_factory=list, max_length=200)


@router.post("/push")
async def sync_push(
    body: SyncPushRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    ids = [ev.id for ev in body.timer_events]
    existing_ids: set[uuid.UUID] = set()
    if ids:
        existing_ids = set(
            (
                await db.execute(
                    select(TimerEvent.id).where(TimerEvent.id.in_(ids))
                )
            )
            .scalars()
            .all()
        )

    inserted = 0
    skipped = 0
    seen: set[uuid.UUID] = set()
    for ev in body.timer_events:
        if ev.id in existing_ids or ev.id in seen:
            skipped += 1
            continue
        seen.add(ev.id)
        db.add(
            TimerEvent(
                id=ev.id,
                user_id=user.id,
                kind=ev.kind,
                at_ms=ev.at_ms,
                payload=ev.payload,
                device_id=ev.device_id,
            )
        )
        inserted += 1

    await db.flush()
    all_events = list(
        (
            await db.execute(
                select(TimerEvent).where(TimerEvent.user_id == user.id)
            )
        )
        .scalars()
        .all()
    )
    folded = fold_timer_events(
        [
            {"id": str(e.id), "kind": e.kind, "at_ms": e.at_ms, "payload": e.payload}
            for e in all_events
        ]
    )
    timer = await detox_service.get_or_create_timer(db, user.id)
    if all_events:
        timer.is_running = folded.is_running
        timer.current_lap_start_ms = folded.current_lap_start_ms
        timer.accumulated_ms = folded.accumulated_ms
        timer.streak_initial_start_ms = folded.streak_initial_start_ms
    await db.commit()

    return {
        "inserted_count": inserted,
        "skipped_duplicates": skipped,
        "timer": folded.to_dict(),
        "server_time_ms": int(time.time() * 1000),
    }


@router.get("/pull")
async def sync_pull(
    since_ms: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    timer_events = list(
        (
            await db.execute(
                select(TimerEvent).where(
                    TimerEvent.user_id == user.id,
                    TimerEvent.at_ms >= since_ms,
                )
            )
        )
        .scalars()
        .all()
    )
    laps = list(
        (
            await db.execute(
                select(DetoxLap).where(
                    DetoxLap.user_id == user.id,
                    DetoxLap.relapsed_at_ms >= since_ms,
                )
            )
        )
        .scalars()
        .all()
    )
    urges = list(
        (
            await db.execute(
                select(UrgeEvent).where(
                    UrgeEvent.user_id == user.id,
                    UrgeEvent.at_ms >= since_ms,
                )
            )
        )
        .scalars()
        .all()
    )
    return {
        "server_time_ms": int(time.time() * 1000),
        "timer_events": [
            {
                "id": str(e.id),
                "kind": e.kind,
                "at_ms": e.at_ms,
                "payload": e.payload,
                "device_id": e.device_id,
            }
            for e in timer_events
        ],
        "laps": [
            {"id": str(lap.id), "relapsed_at_ms": lap.relapsed_at_ms, "platform": lap.platform}
            for lap in laps
        ],
        "urges": [
            {"id": str(u.id), "at_ms": u.at_ms, "source": u.source, "outcome": u.outcome}
            for u in urges
        ],
    }
