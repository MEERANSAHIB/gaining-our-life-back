"""Analytics summary and CSV/JSON portability export router (L02)."""

from __future__ import annotations

import time
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_user
from app.models.user import User
from app.routers.laps import _lap_to_out
from app.routers.timer import timer_to_out
from app.routers.urges import _urge_to_out
from app.schemas.detox import AnalyticsSummaryOut
from app.services import detox_service, push_service, screen_time_service, settings_service

router = APIRouter(tags=["analytics"])


@router.get("/analytics/summary", response_model=AnalyticsSummaryOut)
async def analytics_summary(
    active_elapsed_ms: int = Query(default=0, ge=0, le=315_360_000_000),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AnalyticsSummaryOut:
    timer = await detox_service.get_or_create_timer(db, user.id)
    if active_elapsed_ms == 0 and timer.is_running and timer.current_lap_start_ms:
        active_elapsed_ms = max(
            0, timer.accumulated_ms + (int(time.time() * 1000) - timer.current_lap_start_ms)
        )
    laps = await detox_service.list_laps(db, user.id)
    return detox_service.compute_analytics_summary(timer, laps, active_elapsed_ms)


@router.get("/export/csv")
async def export_csv(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    laps = await detox_service.list_laps(db, user.id)
    csv_body = detox_service.render_csv_export(laps)
    filename = f"lifeback-laps-{datetime.now(UTC).strftime('%Y-%m-%d')}.csv"
    return Response(
        content=csv_body,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/json")
async def export_json(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> JSONResponse:
    timer = await detox_service.get_or_create_timer(db, user.id)
    laps = await detox_service.list_laps(db, user.id)
    urges = await detox_service.list_urge_events(db, user.id)
    screen_time_rows = await screen_time_service.list_user_screen_time(db, user.id)
    push_devices = await push_service.list_devices(db, user.id)
    settings_user, settings_row = await settings_service.get_or_create_settings(db, user.id)
    payload = {
        "exportedAt": datetime.now(UTC).isoformat(),
        "currentStreakTimer": {
            "isRunning": timer.is_running,
            "currentLapStartTime": timer.current_lap_start_ms,
            "accumulatedMs": timer.accumulated_ms,
            "streakInitialStartTime": timer.streak_initial_start_ms,
        },
        "urgesDefeated": timer.urges_defeated,
        "laps": [
            {
                "id": str(lap.id),
                "durationMs": lap.duration_ms,
                "hoursAvoided": float(lap.hours_avoided),
                "startedAtMs": lap.started_at_ms,
                "relapsedAtMs": lap.relapsed_at_ms,
                "timeOfDayBucket": lap.time_of_day_bucket,
                "platform": lap.platform,
                "triggers": lap.triggers,
                "whatHappenedBefore": lap.what_happened_before,
                "feelingBefore": lap.feeling_before,
                "feelingBeforeNote": lap.feeling_before_note,
                "feelingAfter": lap.feeling_after,
                "feelingAfterNote": lap.feeling_after_note,
                "relapseDuration": lap.relapse_duration,
                "nextTimePlan": lap.next_time_plan,
            }
            for lap in laps
        ],
        "timer": timer_to_out(timer).model_dump(mode="json"),
        "laps_v2": [_lap_to_out(lap).model_dump(mode="json") for lap in laps],
        "urge_events": [_urge_to_out(ev).model_dump(mode="json") for ev in urges],
        "screen_time_daily": [
            {
                "day": row.day.isoformat(),
                "package": row.package,
                "foreground_ms": row.foreground_ms,
                "opens": row.opens,
            }
            for row in screen_time_rows
        ],
        "push_devices": [
            {"id": str(d.id), "platform": d.platform, "enabled": d.enabled}
            for d in push_devices
        ],
        "settings": settings_service.to_settings_out(settings_user, settings_row).model_dump(
            mode="json"
        ),
    }
    return JSONResponse(content=payload)
