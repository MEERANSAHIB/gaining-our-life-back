"""Public Android app version endpoint for in-app update notices (P0 §2.4)."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.config import Settings, get_settings
from app.schemas.settings import AppVersionOut

router = APIRouter(prefix="/app", tags=["app"])


@router.get("/version", response_model=AppVersionOut)
async def get_app_version(settings: Settings = Depends(get_settings)) -> AppVersionOut:
    return AppVersionOut(
        latest_version_code=settings.app_latest_version_code,
        min_supported_version_code=settings.app_min_supported_version_code,
        download_url=settings.app_download_url,
    )
