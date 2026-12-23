"""Cron tick processor with Neon-safe in-memory next_due_at guard (F4, allow-listed system_session)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import func, select

from app.config import Settings
from app.database import system_session
from app.models.push import ScheduledNotification
from app.models.user import User, UserSettings
from app.schemas.push import TickResultOut
from app.schemas.settings import UserPrefs
from app.services.push_service import (
    DAILY_NON_MILESTONE_CAP,
    is_in_quiet_hours,
    next_quiet_end_utc,
    send_to_user_devices,
)

# Single-worker (WEB_CONCURRENCY=1) in-process cache preventing idle ticks from waking Neon Free.
_initialized: bool = False
_next_due_at: datetime | None = None


def reset_next_due_cache() -> None:
    global _initialized, _next_due_at
    _initialized = False
    _next_due_at = None


def notify_new_due_at(due_at: datetime) -> None:
    global _initialized, _next_due_at
    utc_due = due_at.astimezone(UTC) if due_at.tzinfo else due_at.replace(tzinfo=UTC)
    if not _initialized or _next_due_at is None or utc_due < _next_due_at:
        _next_due_at = utc_due
        _initialized = True


def _pref_allows_kind(prefs: UserPrefs, kind: str) -> bool:
    if kind == "milestone":
        return prefs.notif_milestones
    if kind == "risk_window":
        return prefs.notif_risk_windows
    if kind.startswith("squad_"):
        return prefs.notif_squad
    return True


async def process_due_notifications(
    settings: Settings,
    *,
    now_utc: datetime | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> TickResultOut:
    global _initialized, _next_due_at

    now = now_utc or datetime.now(UTC)
    if _initialized and (_next_due_at is None or now < _next_due_at):
        return TickResultOut(
            skipped_db=True,
            processed=0,
            sent=0,
            deferred_quiet_hours=0,
            dropped_cap_or_pref=0,
            disabled_tokens=0,
        )

    processed = 0
    sent_total = 0
    deferred = 0
    dropped = 0
    disabled_total = 0

    async with system_session() as db:
        stmt = (
            select(ScheduledNotification)
            .where(
                ScheduledNotification.sent_at.is_(None),
                ScheduledNotification.due_at <= now,
            )
            .order_by(ScheduledNotification.due_at.asc())
            .limit(200)
        )
        bind = db.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            stmt = stmt.with_for_update(skip_locked=True)

        due_rows = list((await db.execute(stmt)).scalars().all())
        day_ago = now - timedelta(hours=24)
        sent_in_batch: dict[str, int] = {}

        for row in due_rows:
            processed += 1
            user = (
                await db.execute(select(User).where(User.id == row.user_id))
            ).scalar_one_or_none()
            if user is None:
                row.sent_at = now
                row.error = "user_missing"
                dropped += 1
                continue

            settings_row = (
                await db.execute(select(UserSettings).where(UserSettings.user_id == row.user_id))
            ).scalar_one_or_none()
            prefs = UserPrefs.model_validate(
                {**UserPrefs().model_dump(), **((settings_row.prefs if settings_row else None) or {})}
            )

            if not _pref_allows_kind(prefs, row.kind):
                row.sent_at = now
                row.error = "disabled_by_pref"
                dropped += 1
                continue

            if row.kind != "milestone" and is_in_quiet_hours(now, user.timezone, prefs.quiet_hours):
                row.due_at = next_quiet_end_utc(now, user.timezone, prefs.quiet_hours)
                deferred += 1
                continue

            if row.kind != "milestone":
                recent_db_count = int(
                    (
                        await db.execute(
                            select(func.count(ScheduledNotification.id)).where(
                                ScheduledNotification.user_id == row.user_id,
                                ScheduledNotification.sent_at.is_not(None),
                                ScheduledNotification.sent_at >= day_ago,
                                ScheduledNotification.kind != "milestone",
                                ScheduledNotification.error.is_(None),
                            )
                        )
                    ).scalar_one()
                    or 0
                )
                uid_key = str(row.user_id)
                if recent_db_count + sent_in_batch.get(uid_key, 0) >= DAILY_NON_MILESTONE_CAP:
                    row.sent_at = now
                    row.error = "daily_cap"
                    dropped += 1
                    continue

            payload = row.payload or {}
            title = str(payload.get("title") or "LifeBack")
            body = str(payload.get("body") or "Take a breath and check in with your lap.")
            raw_data = payload.get("data")
            data = (
                {str(k): str(v) for k, v in raw_data.items()}
                if isinstance(raw_data, dict)
                else {}
            )
            sent_n, disabled_n = await send_to_user_devices(
                db,
                settings,
                row.user_id,
                title=title,
                body=body,
                data=data,
                high_priority=row.kind in {"risk_window", "squad_nudge"},
                transport=transport,
            )
            row.sent_at = now
            if row.kind != "milestone":
                uid_key = str(row.user_id)
                sent_in_batch[uid_key] = sent_in_batch.get(uid_key, 0) + 1
            sent_total += sent_n
            disabled_total += disabled_n

        await db.commit()

        next_row = (
            await db.execute(
                select(func.min(ScheduledNotification.due_at)).where(
                    ScheduledNotification.sent_at.is_(None)
                )
            )
        ).scalar_one_or_none()
        if next_row is not None and next_row.tzinfo is None:
            next_row = next_row.replace(tzinfo=UTC)
        _next_due_at = next_row
        _initialized = True

    return TickResultOut(
        skipped_db=False,
        processed=processed,
        sent=sent_total,
        deferred_quiet_hours=deferred,
        dropped_cap_or_pref=dropped,
        disabled_tokens=disabled_total,
    )
