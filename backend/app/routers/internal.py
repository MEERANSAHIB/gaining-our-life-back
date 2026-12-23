"""Hidden internal cron tick endpoint guarded by X-Cron-Secret (F4)."""

from __future__ import annotations

import secrets

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status

from app.config import Settings, get_settings
from app.schemas.push import TickResultOut
from app.services import tick

router = APIRouter(prefix="/internal", tags=["internal"], include_in_schema=False)


@router.post("/tick", response_model=TickResultOut)
async def run_internal_tick(
    response: Response,
    x_cron_secret: str | None = Header(default=None, alias="X-Cron-Secret"),
    settings: Settings = Depends(get_settings),
) -> TickResultOut | Response:
    configured = settings.cron_secret.strip()
    if not configured or not x_cron_secret or not secrets.compare_digest(configured, x_cron_secret):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized.")

    result = await tick.process_due_notifications(settings)
    if result.skipped_db:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    response.status_code = status.HTTP_200_OK
    return result
