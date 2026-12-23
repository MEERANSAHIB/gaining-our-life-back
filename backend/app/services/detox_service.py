"""Detox timer, relapse laps, analytics, import/export, and account reset service (L02, L03, L08)."""

from __future__ import annotations

import csv
import io
import time
import uuid
from collections import Counter
from datetime import UTC, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from fastapi import status
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import AppError
from app.models.coach import CoachConversation, CoachMemory, CoachMessage
from app.models.detox import AiCoachReport, DetoxLap, DetoxTimer, ScreenTimeDaily, UrgeEvent
from app.models.e2ee import UserKey
from app.models.journal import JournalEntry
from app.models.push import PushDevice, ScheduledNotification
from app.models.risk import RiskProfile
from app.models.share import ShareLink
from app.models.sync import Device, TimerEvent
from app.models.user import UserSettings
from app.schemas.detox import (
    AnalyticsSummaryOut,
    BucketStat,
    EmotionalPairStat,
    ImportBackupRequest,
    LapCreateRequest,
    MilestoneStat,
    NamedCountStat,
    UrgeEventCreateRequest,
)
from app.services.settings_service import DEFAULT_TIMEZONE, get_user_timezone

BUCKET_META = [
    ("Morning", "Morning (6am to 12pm)"),
    ("Afternoon", "Afternoon (12pm to 5pm)"),
    ("Evening", "Evening (5pm to 10pm)"),
    ("Late Night", "Late night (10pm to 6am)"),
]
VALID_BUCKETS = {b[0] for b in BUCKET_META}

NEGATIVE_AFTER_FEELINGS = {
    "Regretful",
    "Brain-Fogged",
    "Still Bored",
    "Guilty",
    "Drained",
    "Distracted",
    "Anxious",
    "Numb",
}

MILESTONES = [
    ("m1", "Day One Hero", 24, "24 hours social-free"),
    ("m2", "Three-Day Reset", 72, "3 full days clean"),
    ("m3", "One Week Warrior", 168, "7 days freedom"),
    ("m4", "Habit Breaker", 336, "14 days mastered"),
    ("m5", "Life Reclaimed", 720, "30 days transformed"),
]


def _now_ms() -> int:
    return int(time.time() * 1000)


def infer_time_bucket(epoch_ms: int, tz: ZoneInfo | None = None) -> str:
    zone = tz or ZoneInfo(DEFAULT_TIMEZONE)
    dt = datetime.fromtimestamp(epoch_ms / 1000.0, tz=zone)
    hour = dt.hour
    if 6 <= hour < 12:
        return "Morning"
    if 12 <= hour < 17:
        return "Afternoon"
    if 17 <= hour < 22:
        return "Evening"
    return "Late Night"


async def get_or_create_timer(db: AsyncSession, user_id: uuid.UUID) -> DetoxTimer:
    timer = (
        await db.execute(select(DetoxTimer).where(DetoxTimer.user_id == user_id))
    ).scalar_one_or_none()
    if timer is None:
        timer = DetoxTimer(
            user_id=user_id,
            is_running=False,
            current_lap_start_ms=None,
            accumulated_ms=0,
            streak_initial_start_ms=None,
            urges_defeated=0,
        )
        db.add(timer)
        await db.commit()
        await db.refresh(timer)
    return timer


async def start_timer(db: AsyncSession, user_id: uuid.UUID) -> DetoxTimer:
    timer = await get_or_create_timer(db, user_id)
    if timer.is_running:
        return timer
    now = _now_ms()
    if timer.accumulated_ms == 0:
        timer.streak_initial_start_ms = now
    timer.current_lap_start_ms = now
    timer.is_running = True
    await db.commit()
    await db.refresh(timer)
    return timer


async def reset_timer(db: AsyncSession, user_id: uuid.UUID) -> DetoxTimer:
    timer = await get_or_create_timer(db, user_id)
    now = _now_ms()
    timer.is_running = True
    timer.current_lap_start_ms = now
    timer.accumulated_ms = 0
    timer.streak_initial_start_ms = now
    await db.commit()
    await db.refresh(timer)
    return timer


async def backdate_timer(db: AsyncSession, user_id: uuid.UUID, start_time_ms: int) -> DetoxTimer:
    now = _now_ms()
    if start_time_ms > now + 60_000:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Start time must be in the past.",
        )
    timer = await get_or_create_timer(db, user_id)
    timer.is_running = True
    timer.current_lap_start_ms = start_time_ms
    timer.accumulated_ms = 0
    timer.streak_initial_start_ms = start_time_ms
    await db.commit()
    await db.refresh(timer)
    return timer


async def increment_urge_defeated(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    source: str = "manual",
    at_ms: int | None = None,
    client_event_id: uuid.UUID | None = None,
    package: str | None = None,
) -> DetoxTimer:
    timer = await get_or_create_timer(db, user_id)
    if client_event_id is not None:
        existing = (
            await db.execute(
                select(UrgeEvent.id).where(UrgeEvent.client_event_id == client_event_id)
            )
        ).scalar_one_or_none()
        if existing is not None:
            return timer

    event = UrgeEvent(
        user_id=user_id,
        at_ms=at_ms if at_ms is not None else _now_ms(),
        source=source[:20],
        outcome="defeated",
        package=package.strip()[:120] if package else None,
        client_event_id=client_event_id,
    )
    db.add(event)
    timer.urges_defeated = (timer.urges_defeated or 0) + 1
    await db.commit()
    await db.refresh(timer)
    return timer


async def list_urge_events(
    db: AsyncSession,
    user_id: uuid.UUID,
    from_ms: int | None = None,
    to_ms: int | None = None,
) -> list[UrgeEvent]:
    stmt = select(UrgeEvent).where(UrgeEvent.user_id == user_id)
    if from_ms is not None:
        stmt = stmt.where(UrgeEvent.at_ms >= from_ms)
    if to_ms is not None:
        stmt = stmt.where(UrgeEvent.at_ms <= to_ms)
    stmt = stmt.order_by(UrgeEvent.at_ms.desc())
    return list((await db.execute(stmt)).scalars().all())


async def record_urge_batch(
    db: AsyncSession,
    user_id: uuid.UUID,
    events: list[UrgeEventCreateRequest],
) -> tuple[int, int, int]:
    """Idempotently ingest urge events (e.g. from the Android native outbox)."""
    candidate_ids = [ev.client_event_id for ev in events if ev.client_event_id is not None]
    existing_ids: set[uuid.UUID] = set()
    if candidate_ids:
        existing_ids = {
            cid
            for cid in (
                await db.execute(
                    select(UrgeEvent.client_event_id).where(
                        UrgeEvent.client_event_id.in_(candidate_ids)
                    )
                )
            )
            .scalars()
            .all()
            if cid is not None
        }

    inserted = 0
    skipped = 0
    defeated_added = 0
    seen_in_batch: set[uuid.UUID] = set()

    for ev in events:
        if ev.client_event_id is not None:
            if ev.client_event_id in existing_ids or ev.client_event_id in seen_in_batch:
                skipped += 1
                continue
            seen_in_batch.add(ev.client_event_id)

        db.add(
            UrgeEvent(
                user_id=user_id,
                at_ms=ev.at_ms,
                source=ev.source[:20],
                outcome=ev.outcome[:20],
                package=ev.package.strip()[:120] if ev.package else None,
                client_event_id=ev.client_event_id,
            )
        )
        inserted += 1
        if ev.outcome == "defeated":
            defeated_added += 1

    timer = await get_or_create_timer(db, user_id)
    if defeated_added > 0:
        timer.urges_defeated = (timer.urges_defeated or 0) + defeated_added

    await db.commit()
    await db.refresh(timer)
    return inserted, skipped, timer.urges_defeated


async def list_laps(
    db: AsyncSession,
    user_id: uuid.UUID,
    bucket: str = "ALL",
    query_text: str = "",
) -> list[DetoxLap]:
    stmt = select(DetoxLap).where(DetoxLap.user_id == user_id)
    if bucket and bucket != "ALL":
        stmt = stmt.where(DetoxLap.time_of_day_bucket == bucket)
    q = query_text.strip()
    if q:
        pattern = f"%{q}%"
        stmt = stmt.where(
            or_(
                DetoxLap.platform.ilike(pattern),
                DetoxLap.what_happened_before.ilike(pattern),
                DetoxLap.feeling_before.ilike(pattern),
                DetoxLap.feeling_before_note.ilike(pattern),
                DetoxLap.feeling_after.ilike(pattern),
                DetoxLap.feeling_after_note.ilike(pattern),
                DetoxLap.next_time_plan.ilike(pattern),
            )
        )
    stmt = stmt.order_by(DetoxLap.relapsed_at_ms.desc())
    laps = list((await db.execute(stmt)).scalars().all())
    if q:
        q_low = q.lower()
        # Triggers live in JSON array; refine if SQL matched other fields or check triggers cleanly.
        stmt_all = select(DetoxLap).where(DetoxLap.user_id == user_id)
        if bucket and bucket != "ALL":
            stmt_all = stmt_all.where(DetoxLap.time_of_day_bucket == bucket)
        stmt_all = stmt_all.order_by(DetoxLap.relapsed_at_ms.desc())
        all_laps = list((await db.execute(stmt_all)).scalars().all())
        laps = [
            lap
            for lap in all_laps
            if q_low
            in " ".join(
                [
                    lap.platform,
                    *(lap.triggers or []),
                    lap.what_happened_before,
                    lap.feeling_before,
                    lap.feeling_before_note,
                    lap.feeling_after,
                    lap.feeling_after_note,
                    lap.time_of_day_bucket,
                    lap.next_time_plan,
                ]
            ).lower()
        ]
    return laps


async def create_relapse_lap(
    db: AsyncSession,
    user_id: uuid.UUID,
    payload: LapCreateRequest,
) -> tuple[DetoxLap, DetoxTimer]:
    now = _now_ms()
    if payload.client_event_id is not None:
        dup = (
            await db.execute(
                select(DetoxLap).where(
                    DetoxLap.user_id == user_id,
                    DetoxLap.client_event_id == payload.client_event_id,
                )
            )
        ).scalar_one_or_none()
        if dup is not None:
            timer = await get_or_create_timer(db, user_id)
            return dup, timer

    tz = await get_user_timezone(db, user_id)
    triggers = [t.strip()[:60] for t in payload.triggers if t.strip()][:12] or ["Unspecified"]
    bucket = (
        payload.time_of_day_bucket
        if payload.time_of_day_bucket in VALID_BUCKETS
        else infer_time_bucket(payload.relapsed_at_ms, tz)
    )
    hours_avoided = Decimal(str(round(payload.duration_ms / 3_600_000.0, 2)))

    # Ensure relapsed_at_ms does not collide with an identical millisecond timestamp.
    relapsed_at_ms = payload.relapsed_at_ms
    existing = (
        await db.execute(
            select(DetoxLap.id).where(
                DetoxLap.user_id == user_id, DetoxLap.relapsed_at_ms == relapsed_at_ms
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        relapsed_at_ms = now + 1

    lap = DetoxLap(
        user_id=user_id,
        client_event_id=payload.client_event_id,
        duration_ms=payload.duration_ms,
        hours_avoided=hours_avoided,
        started_at_ms=payload.started_at_ms,
        relapsed_at_ms=relapsed_at_ms,
        time_of_day_bucket=bucket,
        platform=payload.platform.strip()[:60] or "Other",
        triggers=triggers,
        what_happened_before=payload.what_happened_before.strip()[:500],
        feeling_before=payload.feeling_before.strip()[:40],
        feeling_before_note=payload.feeling_before_note.strip()[:500],
        feeling_after=payload.feeling_after.strip()[:40],
        feeling_after_note=payload.feeling_after_note.strip()[:500],
        relapse_duration=payload.relapse_duration.strip()[:20],
        next_time_plan=payload.next_time_plan.strip()[:500],
        source=payload.source,
    )
    db.add(lap)

    timer = await get_or_create_timer(db, user_id)
    timer.is_running = payload.auto_restart_next_lap
    timer.current_lap_start_ms = now if payload.auto_restart_next_lap else None
    timer.accumulated_ms = 0
    timer.streak_initial_start_ms = now if payload.auto_restart_next_lap else None
    if payload.auto_restart_next_lap:
        # Keep the F8 timer event log aligned with relapse auto-restart so future sync folds stay accurate.
        db.add(
            TimerEvent(
                id=uuid.uuid4(),
                user_id=user_id,
                kind="reset",
                at_ms=now,
                payload={"source": "relapse"},
                device_id="server",
            )
        )

    await db.commit()
    await db.refresh(lap)
    await db.refresh(timer)
    return lap, timer


async def delete_lap(db: AsyncSession, user_id: uuid.UUID, lap_id: uuid.UUID) -> None:
    """Delete owner's lap; return 404 when missing OR owned by a different user (L08)."""
    lap = (
        await db.execute(
            select(DetoxLap).where(DetoxLap.id == lap_id, DetoxLap.user_id == user_id)
        )
    ).scalar_one_or_none()
    if lap is None:
        raise AppError(status_code=status.HTTP_404_NOT_FOUND, detail="Lap not found.")
    await db.delete(lap)
    await db.commit()


async def import_backup(
    db: AsyncSession,
    user_id: uuid.UUID,
    payload: ImportBackupRequest,
) -> tuple[int, int]:
    """Import legacy Firebase JSON or LifeBack v2 JSON exports cleanly with deduplication."""
    existing_ts = set(
        (
            await db.execute(
                select(DetoxLap.relapsed_at_ms).where(DetoxLap.user_id == user_id)
            )
        )
        .scalars()
        .all()
    )

    imported = 0
    skipped = 0
    now = _now_ms()
    tz = await get_user_timezone(db, user_id)

    for raw in payload.laps:
        relapsed_val = _coerce_int(raw.get("relapsedAtMs") or raw.get("relapsed_at_ms"), now)
        if relapsed_val in existing_ts:
            skipped += 1
            continue
        existing_ts.add(relapsed_val)

        dur = _coerce_int(raw.get("durationMs") or raw.get("duration_ms"), 0)
        started = _coerce_int(
            raw.get("startedAtMs") or raw.get("started_at_ms"), max(0, relapsed_val - dur)
        )
        raw_bucket = str(raw.get("timeOfDayBucket") or raw.get("time_of_day_bucket") or "")
        bucket = raw_bucket if raw_bucket in VALID_BUCKETS else infer_time_bucket(relapsed_val, tz)

        raw_triggers = raw.get("triggers")
        triggers = (
            [str(t).strip()[:60] for t in raw_triggers if str(t).strip()][:12]
            if isinstance(raw_triggers, list)
            else ["Unspecified"]
        ) or ["Unspecified"]

        lap = DetoxLap(
            user_id=user_id,
            duration_ms=dur,
            hours_avoided=Decimal(str(round(dur / 3_600_000.0, 2))),
            started_at_ms=started,
            relapsed_at_ms=relapsed_val,
            time_of_day_bucket=bucket,
            platform=str(raw.get("platform") or "Other").strip()[:60] or "Other",
            triggers=triggers,
            what_happened_before=str(
                raw.get("whatHappenedBefore") or raw.get("what_happened_before") or ""
            ).strip()[:500],
            feeling_before=str(
                raw.get("feelingBefore") or raw.get("feeling_before") or "Unspecified"
            ).strip()[:40]
            or "Unspecified",
            feeling_before_note=str(
                raw.get("feelingBeforeNote") or raw.get("feeling_before_note") or ""
            ).strip()[:500],
            feeling_after=str(
                raw.get("feelingAfter") or raw.get("feeling_after") or "Unspecified"
            ).strip()[:40]
            or "Unspecified",
            feeling_after_note=str(
                raw.get("feelingAfterNote") or raw.get("feeling_after_note") or ""
            ).strip()[:500],
            relapse_duration=str(
                raw.get("relapseDuration") or raw.get("relapse_duration") or ""
            ).strip()[:20],
            next_time_plan=str(
                raw.get("nextTimePlan") or raw.get("next_time_plan") or ""
            ).strip()[:500],
        )
        db.add(lap)
        imported += 1

    timer = await get_or_create_timer(db, user_id)
    if (
        payload.currentStreakTimer is not None
        and not timer.is_running
        and timer.accumulated_ms == 0
    ):
        timer.is_running = bool(payload.currentStreakTimer.isRunning)
        timer.current_lap_start_ms = payload.currentStreakTimer.currentLapStartTime
        timer.accumulated_ms = payload.currentStreakTimer.accumulatedMs
        timer.streak_initial_start_ms = payload.currentStreakTimer.streakInitialStartTime

    if payload.urgesDefeated is not None and timer.urges_defeated == 0:
        timer.urges_defeated = payload.urgesDefeated

    await db.commit()
    return imported, skipped


async def insert_demo_laps(db: AsyncSession, user_id: uuid.UUID) -> int:
    now = _now_ms()
    hr = 3_600_000
    demo_records = [
        {
            "durationMs": int(6.5 * hr),
            "startedAtMs": now - int(52 * hr),
            "relapsedAtMs": now - int(45.5 * hr),
            "timeOfDayBucket": "Late Night",
            "platform": "Instagram",
            "triggers": ["In Bed / Waking or Sleeping", "Lonely / Tired", "Muscle Memory / Phone Unlock"],
            "whatHappenedBefore": "Brought phone to bed to set alarm, thumb automatically tapped Instagram.",
            "feelingBefore": "Tired",
            "feelingBeforeNote": "Exhausted after long day, wanted 5 mins of distraction.",
            "feelingAfter": "Regretful",
            "feelingAfterNote": "Scrolled reels for 45 mins and lost sleep.",
            "relapseDuration": "30 mins",
            "nextTimePlan": "Put phone on charging desk across the bedroom.",
        },
        {
            "durationMs": int(14.2 * hr),
            "startedAtMs": now - int(44 * hr),
            "relapsedAtMs": now - int(29.8 * hr),
            "timeOfDayBucket": "Afternoon",
            "platform": "YouTube / Shorts",
            "triggers": ["Stuck on a Hard Task", "Procrastinating"],
            "whatHappenedBefore": "Hit a roadblock on a difficult task and opened a new browser tab.",
            "feelingBefore": "Stressed",
            "feelingBeforeNote": "Felt mentally blocked and wanted quick relief.",
            "feelingAfter": "Brain-Fogged",
            "feelingAfterNote": "Task was still waiting for me, plus my focus was scattered.",
            "relapseDuration": "15 mins",
            "nextTimePlan": "Take a 5-minute walk outside instead of opening new tabs.",
        },
        {
            "durationMs": int(19.75 * hr),
            "startedAtMs": now - int(29 * hr),
            "relapsedAtMs": now - int(9.25 * hr),
            "timeOfDayBucket": "Late Night",
            "platform": "Reddit",
            "triggers": ["Boredom", "Lonely / Tired"],
            "whatHappenedBefore": "Finished dinner and sat on the couch without a plan for the evening.",
            "feelingBefore": "Bored",
            "feelingBeforeNote": "Restless and under-stimulated.",
            "feelingAfter": "Still Bored",
            "feelingAfterNote": "Mindlessly refreshed threads and didn't even enjoy it.",
            "relapseDuration": "1+ hour",
            "nextTimePlan": "Pick up a physical book immediately after eating dinner.",
        },
    ]
    imported, _ = await import_backup(db, user_id, ImportBackupRequest(laps=demo_records))
    return imported


async def reset_account_data(db: AsyncSession, user_id: uuid.UUID) -> DetoxTimer:
    """Two-tap clean slate reset for laps, urge events, settings, AI reports, and idle timer."""
    await db.execute(delete(DetoxLap).where(DetoxLap.user_id == user_id))
    await db.execute(delete(UrgeEvent).where(UrgeEvent.user_id == user_id))
    await db.execute(delete(ScreenTimeDaily).where(ScreenTimeDaily.user_id == user_id))
    await db.execute(delete(ScheduledNotification).where(ScheduledNotification.user_id == user_id))
    await db.execute(delete(PushDevice).where(PushDevice.user_id == user_id))
    await db.execute(delete(ShareLink).where(ShareLink.user_id == user_id))
    await db.execute(delete(JournalEntry).where(JournalEntry.user_id == user_id))
    await db.execute(delete(RiskProfile).where(RiskProfile.user_id == user_id))
    await db.execute(delete(CoachMessage).where(CoachMessage.user_id == user_id))
    await db.execute(delete(CoachConversation).where(CoachConversation.user_id == user_id))
    await db.execute(delete(CoachMemory).where(CoachMemory.user_id == user_id))
    await db.execute(delete(UserKey).where(UserKey.user_id == user_id))
    await db.execute(delete(TimerEvent).where(TimerEvent.user_id == user_id))
    await db.execute(delete(Device).where(Device.user_id == user_id))
    await db.execute(delete(AiCoachReport).where(AiCoachReport.user_id == user_id))
    await db.execute(delete(UserSettings).where(UserSettings.user_id == user_id))
    timer = await get_or_create_timer(db, user_id)
    timer.is_running = False
    timer.current_lap_start_ms = None
    timer.accumulated_ms = 0
    timer.streak_initial_start_ms = None
    timer.urges_defeated = 0
    await db.commit()
    await db.refresh(timer)
    return timer


def compute_analytics_summary(
    timer: DetoxTimer,
    laps: list[DetoxLap],
    active_elapsed_ms: int = 0,
) -> AnalyticsSummaryOut:
    total_laps = len(laps)
    past_total_ms = sum(lap.duration_ms for lap in laps)
    longest_past_ms = max((lap.duration_ms for lap in laps), default=0)
    average_past_ms = int(past_total_ms / total_laps) if total_laps else 0

    bucket_counts = Counter(lap.time_of_day_bucket for lap in laps)
    buckets = [
        BucketStat(
            key=key,
            label=label,
            count=bucket_counts[key],
            pct=round((bucket_counts[key] / total_laps) * 100) if total_laps else 0,
        )
        for key, label in BUCKET_META
    ]
    peak_bucket = max(buckets, key=lambda b: b.count)

    trigger_counts: Counter[str] = Counter()
    platform_counts: Counter[str] = Counter()
    pair_counts: Counter[tuple[str, str]] = Counter()
    neg_after_count = 0

    for lap in laps:
        for t in lap.triggers or []:
            trigger_counts[t] += 1
        platform_counts[lap.platform] += 1
        pair_counts[(lap.feeling_before, lap.feeling_after)] += 1
        if lap.feeling_after in NEGATIVE_AFTER_FEELINGS:
            neg_after_count += 1

    top_triggers = [
        NamedCountStat(
            name=name,
            count=cnt,
            pct=round((cnt / total_laps) * 100) if total_laps else 0,
        )
        for name, cnt in trigger_counts.most_common(5)
    ]
    top_platforms = [
        NamedCountStat(
            name=name,
            count=cnt,
            pct=round((cnt / total_laps) * 100) if total_laps else 0,
        )
        for name, cnt in platform_counts.most_common()
    ]
    emotional_pairs = [
        EmotionalPairStat(
            before=before,
            after=after,
            count=cnt,
            pct=round((cnt / total_laps) * 100) if total_laps else 0,
        )
        for (before, after), cnt in pair_counts.most_common(4)
    ]

    longest_overall_hours = max(longest_past_ms, active_elapsed_ms) / 3_600_000.0
    milestones = [
        MilestoneStat(
            id=mid,
            title=title,
            target_hours=target_h,
            desc=desc,
            unlocked=longest_overall_hours >= target_h,
            pct=min(100, round((longest_overall_hours / target_h) * 100)),
            hours_remaining=round(max(0.0, target_h - longest_overall_hours), 1),
        )
        for mid, title, target_h, desc in MILESTONES
    ]

    return AnalyticsSummaryOut(
        past_total_ms=past_total_ms,
        longest_past_ms=longest_past_ms,
        average_past_ms=average_past_ms,
        total_relapses=total_laps,
        urges_defeated=timer.urges_defeated,
        peak_bucket=peak_bucket,
        buckets=buckets,
        top_triggers=top_triggers,
        top_platforms=top_platforms,
        emotional_pairs=emotional_pairs,
        negative_after_pct=round((neg_after_count / total_laps) * 100) if total_laps else 0,
        milestones=milestones,
    )


def _safe_csv_cell(val: object) -> str:
    text = str(val if val is not None else "")
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def render_csv_export(laps: list[DetoxLap]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Lap_Number",
            "Hours_Avoided",
            "Relapsed_At_ISO",
            "Time_Of_Day_Bucket",
            "Platform",
            "Triggers",
            "What_Happened_Before",
            "Feeling_Before",
            "Feeling_Before_Note",
            "Feeling_After",
            "Feeling_After_Note",
            "Relapse_Duration",
            "Next_Time_Plan",
        ]
    )
    total = len(laps)
    for idx, lap in enumerate(laps):
        iso = datetime.fromtimestamp(lap.relapsed_at_ms / 1000.0, tz=UTC).isoformat()
        writer.writerow(
            [
                total - idx,
                float(lap.hours_avoided),
                _safe_csv_cell(iso),
                _safe_csv_cell(lap.time_of_day_bucket),
                _safe_csv_cell(lap.platform),
                _safe_csv_cell("; ".join(lap.triggers or [])),
                _safe_csv_cell(lap.what_happened_before),
                _safe_csv_cell(lap.feeling_before),
                _safe_csv_cell(lap.feeling_before_note),
                _safe_csv_cell(lap.feeling_after),
                _safe_csv_cell(lap.feeling_after_note),
                _safe_csv_cell(lap.relapse_duration),
                _safe_csv_cell(lap.next_time_plan),
            ]
        )
    return buf.getvalue()


def _coerce_int(val: object, fallback: int) -> int:
    try:
        num = int(float(str(val)))
        return num if num >= 0 else fallback
    except (TypeError, ValueError):
        return fallback
