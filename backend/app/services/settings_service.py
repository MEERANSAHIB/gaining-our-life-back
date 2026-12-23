"""User settings and timezone service (P0 §2.1)."""

from __future__ import annotations

import uuid
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import AppError
from app.models.user import User, UserSettings
from app.schemas.settings import SettingsOut, SettingsPatchRequest, UserPrefs

DEFAULT_TIMEZONE = "Asia/Kolkata"


def resolve_zoneinfo(tz_name: str | None) -> ZoneInfo:
    if not tz_name:
        return ZoneInfo(DEFAULT_TIMEZONE)
    try:
        return ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        return ZoneInfo(DEFAULT_TIMEZONE)


async def get_user_timezone(db: AsyncSession, user_id: uuid.UUID) -> ZoneInfo:
    tz_name = (
        await db.execute(select(User.timezone).where(User.id == user_id))
    ).scalar_one_or_none()
    return resolve_zoneinfo(tz_name)


async def get_or_create_settings(db: AsyncSession, user_id: uuid.UUID) -> tuple[User, UserSettings]:
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        raise AppError(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    row = (
        await db.execute(select(UserSettings).where(UserSettings.user_id == user_id))
    ).scalar_one_or_none()
    if row is None:
        defaults = UserPrefs().model_dump(mode="json")
        row = UserSettings(user_id=user_id, prefs=defaults)
        db.add(row)
        await db.commit()
        await db.refresh(row)
    return user, row


def to_settings_out(user: User, row: UserSettings) -> SettingsOut:
    merged = UserPrefs.model_validate({**UserPrefs().model_dump(), **(row.prefs or {})})
    return SettingsOut(
        **merged.model_dump(),
        timezone=user.timezone or DEFAULT_TIMEZONE,
        updated_at=row.updated_at,
    )


async def update_settings(
    db: AsyncSession,
    user_id: uuid.UUID,
    patch: SettingsPatchRequest,
) -> SettingsOut:
    user, row = await get_or_create_settings(db, user_id)
    data = patch.model_dump(exclude_unset=True)

    tz = data.pop("timezone", None)
    if tz is not None:
        user.timezone = tz

    if data:
        current = UserPrefs.model_validate({**UserPrefs().model_dump(), **(row.prefs or {})})
        updated_dict = {**current.model_dump(), **data}
        validated = UserPrefs.model_validate(updated_dict)
        row.prefs = validated.model_dump(mode="json")

    await db.commit()
    await db.refresh(user)
    await db.refresh(row)
    return to_settings_out(user, row)
