"""Push device registration and self-test endpoints (F4)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.limits.service import enforce_rate_limit
from app.models.push import PushDevice
from app.models.user import User
from app.schemas.push import PushDeviceCreateRequest, PushDeviceOut, PushTestOut
from app.services import push_service

router = APIRouter(prefix="/push", tags=["push"])


def _device_to_out(d: PushDevice) -> PushDeviceOut:
    return PushDeviceOut(
        id=d.id,
        platform=d.platform,
        enabled=d.enabled,
        last_seen_at=d.last_seen_at,
        created_at=d.created_at,
    )


@router.get("/devices", response_model=list[PushDeviceOut])
async def get_devices(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[PushDeviceOut]:
    return [_device_to_out(d) for d in await push_service.list_devices(db, user.id)]


@router.post("/devices", response_model=PushDeviceOut, status_code=status.HTTP_201_CREATED)
async def register_push_device(
    body: PushDeviceCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PushDeviceOut:
    await enforce_rate_limit(
        db=db,
        bucket_key=f"push_register:{user.id}",
        limit=20,
        window_seconds=60,
        settings=settings,
    )
    device = await push_service.register_device(db, user.id, body.platform, body.token)
    return _device_to_out(device)


@router.delete("/devices/{device_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_push_device(
    device_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await push_service.delete_device(db, user.id, device_id)


@router.post("/test", response_model=PushTestOut)
async def send_test_push(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PushTestOut:
    await enforce_rate_limit(
        db=db,
        bucket_key=f"push_test:{user.id}",
        limit=5,
        window_seconds=60,
        settings=settings,
    )
    sent, disabled = await push_service.send_to_user_devices(
        db,
        settings,
        user.id,
        title="LifeBack test push",
        body="Push notifications are connected and ready.",
        data={"action": "open"},
    )
    detail = (
        f"Sent to {sent} device(s)."
        if sent > 0
        else "No active push delivery configured yet (local milestones still work)."
    )
    return PushTestOut(sent_count=sent, disabled_count=disabled, detail=detail)
