"""Urge event query and idempotent batch ingestion endpoints (P0 §2.2)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.limits.service import enforce_rate_limit
from app.models.detox import UrgeEvent
from app.models.user import User
from app.schemas.detox import UrgeBatchResultOut, UrgeEventBatchRequest, UrgeEventOut
from app.services import detox_service

router = APIRouter(prefix="/urges", tags=["urges"])


def _urge_to_out(event: UrgeEvent) -> UrgeEventOut:
    return UrgeEventOut(
        id=event.id,
        at_ms=event.at_ms,
        source=event.source,
        outcome=event.outcome,
        package=event.package,
        client_event_id=event.client_event_id,
        created_at=event.created_at,
    )


@router.get("", response_model=list[UrgeEventOut])
async def list_urges(
    from_ms: int | None = Query(default=None, ge=0),
    to_ms: int | None = Query(default=None, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[UrgeEventOut]:
    events = await detox_service.list_urge_events(db, user.id, from_ms=from_ms, to_ms=to_ms)
    return [_urge_to_out(ev) for ev in events]


@router.post("/batch", response_model=UrgeBatchResultOut)
async def ingest_urge_batch(
    body: UrgeEventBatchRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> UrgeBatchResultOut:
    await enforce_rate_limit(
        db=db,
        bucket_key=f"urges_batch:{user.id}",
        limit=30,
        window_seconds=60,
        settings=settings,
    )
    inserted, skipped, urges_defeated = await detox_service.record_urge_batch(
        db, user.id, body.events
    )
    return UrgeBatchResultOut(
        inserted_count=inserted,
        skipped_duplicates=skipped,
        urges_defeated=urges_defeated,
    )
