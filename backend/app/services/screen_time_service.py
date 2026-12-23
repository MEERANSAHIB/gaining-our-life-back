"""Daily screen-time aggregate upsert and summary analytics service (F1)."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Literal

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.detox import ScreenTimeDaily
from app.schemas.screen_time import (
    ScreenTimeAppTotal,
    ScreenTimeDayItem,
    ScreenTimeDayPoint,
    ScreenTimeSummaryOut,
)
from app.services.settings_service import get_user_timezone

RANGE_DAYS: dict[Literal["7d", "30d", "90d"], int] = {
    "7d": 7,
    "30d": 30,
    "90d": 90,
}


async def upsert_daily_totals(
    db: AsyncSession,
    user_id: uuid.UUID,
    items: list[ScreenTimeDayItem],
) -> int:
    """Upsert daily per-package aggregates (last write wins)."""
    deduped: dict[tuple[date, str], ScreenTimeDayItem] = {}
    for item in items:
        deduped[(item.day, item.package)] = item

    if not deduped:
        return 0

    days_set = {k[0] for k in deduped}
    existing_rows = list(
        (
            await db.execute(
                select(ScreenTimeDaily).where(
                    ScreenTimeDaily.user_id == user_id,
                    ScreenTimeDaily.day.in_(days_set),
                )
            )
        )
        .scalars()
        .all()
    )
    existing_map = {(r.day, r.package): r for r in existing_rows}

    for key, item in deduped.items():
        row = existing_map.get(key)
        if row is None:
            db.add(
                ScreenTimeDaily(
                    user_id=user_id,
                    day=item.day,
                    package=item.package,
                    foreground_ms=item.foreground_ms,
                    opens=item.opens,
                )
            )
        else:
            row.foreground_ms = item.foreground_ms
            row.opens = item.opens

    await db.commit()
    return len(deduped)


async def list_user_screen_time(db: AsyncSession, user_id: uuid.UUID) -> list[ScreenTimeDaily]:
    stmt = (
        select(ScreenTimeDaily)
        .where(ScreenTimeDaily.user_id == user_id)
        .order_by(ScreenTimeDaily.day.desc(), ScreenTimeDaily.package.asc())
    )
    return list((await db.execute(stmt)).scalars().all())


async def delete_user_screen_time(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(delete(ScreenTimeDaily).where(ScreenTimeDaily.user_id == user_id))


async def get_screen_time_summary(
    db: AsyncSession,
    user_id: uuid.UUID,
    range_key: Literal["7d", "30d", "90d"] = "7d",
) -> ScreenTimeSummaryOut:
    num_days = RANGE_DAYS[range_key]
    tz = await get_user_timezone(db, user_id)
    today = datetime.now(tz=tz).date()
    start_day = today - timedelta(days=num_days - 1)

    all_rows = list(
        (
            await db.execute(
                select(ScreenTimeDaily)
                .where(ScreenTimeDaily.user_id == user_id)
                .order_by(ScreenTimeDaily.day.asc())
            )
        )
        .scalars()
        .all()
    )

    by_day_all: dict[date, int] = defaultdict(int)
    by_day_fg: dict[date, int] = defaultdict(int)
    by_day_opens: dict[date, int] = defaultdict(int)
    by_app_fg: dict[str, int] = defaultdict(int)
    by_app_opens: dict[str, int] = defaultdict(int)

    for row in all_rows:
        by_day_all[row.day] += row.foreground_ms
        if start_day <= row.day <= today:
            by_day_fg[row.day] += row.foreground_ms
            by_day_opens[row.day] += row.opens
            by_app_fg[row.package] += row.foreground_ms
            by_app_opens[row.package] += row.opens

    sorted_days_all = sorted(by_day_all.keys())
    baseline_daily_ms: int | None = None
    if sorted_days_all:
        first_seven = sorted_days_all[:7]
        baseline_daily_ms = round(sum(by_day_all[d] for d in first_seven) / len(first_seven))

    series = [
        ScreenTimeDayPoint(
            day=(start_day + timedelta(days=offset)),
            foreground_ms=by_day_fg.get(start_day + timedelta(days=offset), 0),
            opens=by_day_opens.get(start_day + timedelta(days=offset), 0),
        )
        for offset in range(num_days)
    ]

    total_ms = sum(pt.foreground_ms for pt in series)
    tracked_days = sum(1 for pt in series if pt.foreground_ms > 0 or pt.opens > 0)
    avg_daily_ms = round(total_ms / tracked_days) if tracked_days > 0 else 0

    per_app = sorted(
        [
            ScreenTimeAppTotal(
                package=pkg,
                foreground_ms=fg,
                opens=by_app_opens[pkg],
            )
            for pkg, fg in by_app_fg.items()
        ],
        key=lambda item: item.foreground_ms,
        reverse=True,
    )

    return ScreenTimeSummaryOut(
        range=range_key,
        total_ms=total_ms,
        avg_daily_ms=avg_daily_ms,
        baseline_daily_ms=baseline_daily_ms,
        tracked_days=tracked_days,
        per_app=per_app,
        series=series,
    )
