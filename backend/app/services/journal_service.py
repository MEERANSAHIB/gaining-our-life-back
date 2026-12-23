"""Mood journal service, pure-Python Spearman correlation, and crisis check (F7, F10-safe)."""

from __future__ import annotations

import math
import re
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from fastapi import status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import AppError
from app.models.detox import DetoxLap
from app.models.journal import JournalEntry
from app.models.user import utcnow
from app.services.settings_service import get_user_timezone

_CRISIS_PATTERNS = re.compile(
    r"\b(kill myself|end my life|suicide|suicidal|want to die|self[- ]harm|hurt myself)\b",
    re.IGNORECASE,
)


def detect_crisis_text(text: str | None) -> bool:
    if not text:
        return False
    return bool(_CRISIS_PATTERNS.search(text))


def _ranks(values: list[float]) -> list[float]:
    indexed = sorted(enumerate(values), key=lambda pair: pair[1])
    out = [0.0] * len(values)
    i = 0
    while i < len(indexed):
        j = i
        while j + 1 < len(indexed) and indexed[j + 1][1] == indexed[i][1]:
            j += 1
        avg_rank = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            out[indexed[k][0]] = avg_rank
        i = j + 1
    return out


def spearman_rho(xs: list[float], ys: list[float]) -> float | None:
    """Compute Spearman rank correlation in pure Python (returns None if variance is zero)."""
    n = len(xs)
    if n < 3 or n != len(ys):
        return None
    rx = _ranks(xs)
    ry = _ranks(ys)
    mx = sum(rx) / n
    my = sum(ry) / n
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry, strict=True))
    dx = math.sqrt(sum((a - mx) ** 2 for a in rx))
    dy = math.sqrt(sum((b - my) ** 2 for b in ry))
    if dx == 0.0 or dy == 0.0:
        return None
    return round(num / (dx * dy), 3)


def assert_not_encrypted_for_llm(entry: JournalEntry) -> None:
    """Hard privacy guard (F10): ciphertext entries must never touch any LLM or embedding call."""
    if entry.note_ciphertext is not None:
        raise ValueError("Refusing to send encrypted journal note to LLM pipeline.")


async def upsert_entry(
    db: AsyncSession,
    user_id: uuid.UUID,
    day: date,
    *,
    mood: int,
    energy: int | None,
    sleep_hours: float | None,
    tags: list[str],
    note: str | None,
    note_ciphertext: str | None,
) -> tuple[JournalEntry, bool]:
    if note is not None and note_ciphertext is not None:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Provide either plaintext note or encrypted note_ciphertext, never both.",
        )

    cleaned_tags = [t.strip()[:40] for t in tags if t.strip()][:12]
    cleaned_note = note.strip()[:2000] if note is not None and note.strip() else None
    crisis_flagged = detect_crisis_text(cleaned_note)

    existing = (
        await db.execute(
            select(JournalEntry).where(JournalEntry.user_id == user_id, JournalEntry.day == day)
        )
    ).scalar_one_or_none()
    if existing is None:
        existing = JournalEntry(
            user_id=user_id,
            day=day,
            mood=mood,
            energy=energy,
            sleep_hours=Decimal(str(round(sleep_hours, 1))) if sleep_hours is not None else None,
            tags=cleaned_tags,
            note=cleaned_note,
            note_ciphertext=note_ciphertext,
        )
        db.add(existing)
    else:
        existing.mood = mood
        existing.energy = energy
        existing.sleep_hours = (
            Decimal(str(round(sleep_hours, 1))) if sleep_hours is not None else None
        )
        existing.tags = cleaned_tags
        existing.note = cleaned_note
        existing.note_ciphertext = note_ciphertext
        existing.updated_at = utcnow()
        if note_ciphertext is not None:
            existing.sentiment = None
            existing.emotions = None
            existing.analysed_at = None

    await db.commit()
    await db.refresh(existing)
    return existing, crisis_flagged


async def list_entries(
    db: AsyncSession,
    user_id: uuid.UUID,
    from_day: date | None = None,
    to_day: date | None = None,
) -> list[JournalEntry]:
    stmt = select(JournalEntry).where(JournalEntry.user_id == user_id)
    if from_day is not None:
        stmt = stmt.where(JournalEntry.day >= from_day)
    if to_day is not None:
        stmt = stmt.where(JournalEntry.day <= to_day)
    stmt = stmt.order_by(JournalEntry.day.desc())
    return list((await db.execute(stmt)).scalars().all())


async def delete_entry(db: AsyncSession, user_id: uuid.UUID, day: date) -> None:
    row = (
        await db.execute(
            select(JournalEntry).where(JournalEntry.user_id == user_id, JournalEntry.day == day)
        )
    ).scalar_one_or_none()
    if row is None:
        raise AppError(status_code=status.HTTP_404_NOT_FOUND, detail="Journal entry not found.")
    await db.delete(row)
    await db.commit()


async def delete_user_journal(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(delete(JournalEntry).where(JournalEntry.user_id == user_id))


async def compute_insights(db: AsyncSession, user_id: uuid.UUID) -> dict[str, Any]:
    entries = await list_entries(db, user_id)
    laps = list(
        (await db.execute(select(DetoxLap).where(DetoxLap.user_id == user_id))).scalars().all()
    )
    tz = await get_user_timezone(db, user_id)

    lap_hours_by_day: dict[date, float] = {}
    for lap in laps:
        d = datetime.fromtimestamp(lap.relapsed_at_ms / 1000.0, tz=tz).date()
        lap_hours_by_day[d] = max(lap_hours_by_day.get(d, 0.0), float(lap.hours_avoided))

    factors: list[tuple[str, str, list[float], list[float]]] = [
        ("mood", "Higher mood", [], []),
        ("energy", "Higher energy", [], []),
        ("sleep_hours", "More sleep", [], []),
    ]
    for entry in entries:
        dur = lap_hours_by_day.get(entry.day)
        if dur is None:
            continue
        factors[0][2].append(float(entry.mood))
        factors[0][3].append(dur)
        if entry.energy is not None:
            factors[1][2].append(float(entry.energy))
            factors[1][3].append(dur)
        if entry.sleep_hours is not None:
            factors[2][2].append(float(entry.sleep_hours))
            factors[2][3].append(dur)

    insights: list[dict[str, Any]] = []
    for key, label, xs, ys in factors:
        if len(xs) < 14:
            continue
        rho = spearman_rho(xs, ys)
        if rho is not None and abs(rho) >= 0.3:
            direction = "longer" if rho > 0 else "shorter"
            insights.append(
                {
                    "factor": key,
                    "rho": rho,
                    "n": len(xs),
                    "summary": f"{label} tends to go with {direction} laps (based on {len(xs)} days).",
                }
            )
    return {"total_entries": len(entries), "insights": insights}
