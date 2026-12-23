"""Mood journal check-in and correlation insights router (F7)."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_user
from app.models.journal import JournalEntry
from app.models.user import User
from app.services import journal_service

router = APIRouter(prefix="/journal", tags=["journal"])


class JournalUpsertRequest(BaseModel):
    mood: int = Field(ge=1, le=5)
    energy: int | None = Field(default=None, ge=1, le=5)
    sleep_hours: float | None = Field(default=None, ge=0, le=24)
    tags: list[str] = Field(default_factory=list, max_length=12)
    note: str | None = Field(default=None, max_length=2000)
    note_ciphertext: str | None = Field(default=None, max_length=8000)


def _entry_out(e: JournalEntry, crisis_detected: bool = False) -> dict[str, object]:
    return {
        "id": str(e.id),
        "day": e.day.isoformat(),
        "mood": e.mood,
        "energy": e.energy,
        "sleep_hours": float(e.sleep_hours) if e.sleep_hours is not None else None,
        "tags": list(e.tags or []),
        "note": e.note,
        "note_ciphertext": e.note_ciphertext,
        "sentiment": float(e.sentiment) if e.sentiment is not None else None,
        "emotions": e.emotions,
        "crisis_detected": crisis_detected,
    }


@router.put("/{day}")
async def put_journal_entry(
    day: date,
    body: JournalUpsertRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    entry, crisis = await journal_service.upsert_entry(
        db,
        user.id,
        day,
        mood=body.mood,
        energy=body.energy,
        sleep_hours=body.sleep_hours,
        tags=body.tags,
        note=body.note,
        note_ciphertext=body.note_ciphertext,
    )
    return _entry_out(entry, crisis_detected=crisis)


@router.get("")
async def get_journal_entries(
    from_day: date | None = Query(default=None, alias="from"),
    to_day: date | None = Query(default=None, alias="to"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    return [_entry_out(e) for e in await journal_service.list_entries(db, user.id, from_day, to_day)]


@router.delete("/{day}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_journal_entry(
    day: date,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await journal_service.delete_entry(db, user.id, day)


@router.get("/insights")
async def read_journal_insights(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    return await journal_service.compute_insights(db, user.id)
