"""User settings API router (P0 §2.1)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.limits.service import enforce_rate_limit
from app.models.user import User
from app.schemas.settings import SettingsOut, SettingsPatchRequest
from app.services import settings_service

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("", response_model=SettingsOut)
async def read_settings(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SettingsOut:
    u, row = await settings_service.get_or_create_settings(db, user.id)
    return settings_service.to_settings_out(u, row)


@router.patch("", response_model=SettingsOut)
async def patch_settings(
    body: SettingsPatchRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SettingsOut:
    await enforce_rate_limit(
        db=db,
        bucket_key=f"settings_patch:{user.id}",
        limit=30,
        window_seconds=60,
        settings=settings,
    )
    return await settings_service.update_settings(db, user.id, body)
