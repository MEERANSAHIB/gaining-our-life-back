"""Relapse-risk prediction v1: smoothed 7x24 exposure-adjusted hazard map (F5)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.detox import DetoxLap, UrgeEvent
from app.models.risk import RiskProfile
from app.models.user import utcnow
from app.services.settings_service import get_user_timezone

DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
PRIOR_STRENGTH = 5.0
COLD_START_MIN_LAPS = 5


def compute_weekly_hazard(
    *,
    laps: list[tuple[int, int]],
    urges_ms: list[int],
    tz_name: str,
    global_prior: list[float] | None = None,
) -> tuple[list[float], list[dict[str, object]], dict[str, object]]:
    """Pure hazard estimator over 168 hour-of-week bins (Mon 00:00 .. Sun 23:00)."""
    from app.services.settings_service import resolve_zoneinfo

    if len(laps) < COLD_START_MIN_LAPS:
        return (
            [0.0] * 168,
            [],
            {"cold_start": True, "n_laps": len(laps), "min_laps_required": COLD_START_MIN_LAPS},
        )

    tz = resolve_zoneinfo(tz_name)
    exposure = [0.0] * 168
    events = [0.0] * 168

    for start_ms, end_ms in laps:
        if end_ms <= start_ms:
            continue
        # Step in 1-hour increments, capped at 30 days per lap to keep computation instant.
        clamped_start = max(start_ms, end_ms - 30 * 24 * 3_600_000)
        cursor_ms = clamped_start
        while cursor_ms < end_ms:
            step_end = min(end_ms, cursor_ms + 3_600_000)
            dt = datetime.fromtimestamp(cursor_ms / 1000.0, tz=tz)
            idx = dt.weekday() * 24 + dt.hour
            exposure[idx] += (step_end - cursor_ms) / 3_600_000.0
            cursor_ms = step_end

        end_dt = datetime.fromtimestamp(end_ms / 1000.0, tz=tz)
        events[end_dt.weekday() * 24 + end_dt.hour] += 1.0

    for u_ms in urges_ms:
        u_dt = datetime.fromtimestamp(u_ms / 1000.0, tz=tz)
        events[u_dt.weekday() * 24 + u_dt.hour] += 0.5

    total_exp = sum(exposure)
    total_ev = sum(events)
    fallback_rate = (total_ev / total_exp) if total_exp > 0 else 0.0
    prior = (
        global_prior
        if global_prior is not None and len(global_prior) == 168
        else [fallback_rate] * 168
    )

    raw = [
        (events[i] + PRIOR_STRENGTH * prior[i]) / (exposure[i] + PRIOR_STRENGTH)
        for i in range(168)
    ]
    smoothed = [
        round(0.25 * raw[(i - 1) % 168] + 0.5 * raw[i] + 0.25 * raw[(i + 1) % 168], 4)
        for i in range(168)
    ]

    ranked = sorted(range(168), key=lambda idx: smoothed[idx], reverse=True)[:3]
    top_windows: list[dict[str, object]] = []
    for idx in ranked:
        day_name = DAY_NAMES[idx // 24]
        hour = idx % 24
        end_hour = (hour + 1) % 24
        top_windows.append(
            {
                "bin": idx,
                "label": f"{day_name} {hour:02d}:00-{end_hour:02d}:00",
                "score": smoothed[idx],
            }
        )

    metrics: dict[str, object] = {
        "cold_start": False,
        "n_laps": len(laps),
        "n_urges": len(urges_ms),
    }
    return smoothed, top_windows, metrics


async def get_or_compute_risk_profile(db: AsyncSession, user_id: uuid.UUID) -> RiskProfile:
    tz = await get_user_timezone(db, user_id)
    laps = list(
        (await db.execute(select(DetoxLap).where(DetoxLap.user_id == user_id))).scalars().all()
    )
    urges = list(
        (await db.execute(select(UrgeEvent).where(UrgeEvent.user_id == user_id))).scalars().all()
    )
    heatmap, top_windows, metrics = compute_weekly_hazard(
        laps=[(lap.started_at_ms, lap.relapsed_at_ms) for lap in laps],
        urges_ms=[u.at_ms for u in urges],
        tz_name=str(tz),
    )

    existing = (
        await db.execute(select(RiskProfile).where(RiskProfile.user_id == user_id))
    ).scalar_one_or_none()
    if existing is None:
        existing = RiskProfile(
            user_id=user_id,
            model_version="v1",
            heatmap=heatmap,
            top_windows=top_windows,
            metrics=metrics,
            computed_at=utcnow(),
        )
        db.add(existing)
    else:
        existing.model_version = "v1"
        existing.heatmap = heatmap
        existing.top_windows = top_windows
        existing.metrics = metrics
        existing.computed_at = datetime.now(UTC)

    await db.commit()
    await db.refresh(existing)
    return existing
