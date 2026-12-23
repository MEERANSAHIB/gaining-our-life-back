"""Push device registration, quiet-hours checks, and delivery orchestration (F4)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from fastapi import status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.exceptions import AppError
from app.models.push import PushDevice, ScheduledNotification
from app.models.user import utcnow
from app.services.fcm_client import send_fcm_message
from app.services.settings_service import resolve_zoneinfo

DAILY_NON_MILESTONE_CAP = 3


def is_in_quiet_hours(now_utc: datetime, tz_name: str, quiet_hours: tuple[int, int]) -> bool:
    start_h, end_h = quiet_hours
    if start_h == end_h:
        return False
    local_hour = now_utc.astimezone(resolve_zoneinfo(tz_name)).hour
    if start_h < end_h:
        return start_h <= local_hour < end_h
    return local_hour >= start_h or local_hour < end_h


def next_quiet_end_utc(now_utc: datetime, tz_name: str, quiet_hours: tuple[int, int]) -> datetime:
    tz = resolve_zoneinfo(tz_name)
    local_now = now_utc.astimezone(tz)
    _, end_h = quiet_hours
    candidate = local_now.replace(hour=end_h, minute=0, second=0, microsecond=0)
    if candidate <= local_now:
        candidate = candidate + timedelta(days=1)
    return candidate.astimezone(UTC)


async def register_device(
    db: AsyncSession,
    user_id: uuid.UUID,
    platform: str,
    token: str,
) -> PushDevice:
    clean_tok = token.strip()
    existing = (
        await db.execute(
            select(PushDevice).where(
                PushDevice.user_id == user_id,
                PushDevice.token == clean_tok,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        existing.platform = platform
        existing.enabled = True
        existing.last_seen_at = utcnow()
        await db.commit()
        await db.refresh(existing)
        return existing

    device = PushDevice(
        user_id=user_id,
        platform=platform,
        token=clean_tok,
        enabled=True,
        last_seen_at=utcnow(),
    )
    db.add(device)
    await db.commit()
    await db.refresh(device)
    return device


async def list_devices(db: AsyncSession, user_id: uuid.UUID) -> list[PushDevice]:
    return list(
        (
            await db.execute(
                select(PushDevice)
                .where(PushDevice.user_id == user_id)
                .order_by(PushDevice.created_at.desc())
            )
        )
        .scalars()
        .all()
    )


async def delete_device(db: AsyncSession, user_id: uuid.UUID, device_id: uuid.UUID) -> None:
    device = (
        await db.execute(
            select(PushDevice).where(PushDevice.id == device_id, PushDevice.user_id == user_id)
        )
    ).scalar_one_or_none()
    if device is None:
        raise AppError(status_code=status.HTTP_404_NOT_FOUND, detail="Push device not found.")
    await db.delete(device)
    await db.commit()


async def delete_user_push_data(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(delete(ScheduledNotification).where(ScheduledNotification.user_id == user_id))
    await db.execute(delete(PushDevice).where(PushDevice.user_id == user_id))


async def send_to_user_devices(
    db: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    *,
    title: str,
    body: str,
    data: dict[str, str] | None = None,
    high_priority: bool = False,
    transport: httpx.AsyncBaseTransport | None = None,
) -> tuple[int, int]:
    """Send notification to all enabled devices for user; disables unregistered tokens."""
    devices = list(
        (
            await db.execute(
                select(PushDevice).where(
                    PushDevice.user_id == user_id,
                    PushDevice.enabled.is_(True),
                )
            )
        )
        .scalars()
        .all()
    )
    sent = 0
    disabled = 0
    for device in devices:
        if device.platform == "android":
            outcome = await send_fcm_message(
                settings=settings,
                token=device.token,
                title=title,
                body=body,
                data=data,
                high_priority=high_priority,
                transport=transport,
            )
            if outcome == "sent":
                sent += 1
            elif outcome == "unregistered":
                device.enabled = False
                disabled += 1
    if disabled > 0:
        await db.commit()
    return sent, disabled


async def schedule_notification(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    kind: str,
    due_at: datetime,
    payload: dict[str, Any],
) -> ScheduledNotification:
    from app.services.tick import notify_new_due_at

    row = ScheduledNotification(
        user_id=user_id,
        kind=kind[:30],
        due_at=due_at.astimezone(UTC) if due_at.tzinfo else due_at.replace(tzinfo=UTC),
        payload=payload,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    notify_new_due_at(row.due_at)
    return row
