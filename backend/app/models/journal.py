"""Daily mood journal entry ORM model (F7, F10-ready note_ciphertext, RLS owner policy)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Numeric,
    SmallInteger,
    Text,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.user import utcnow

JSONType = JSON().with_variant(JSONB(), "postgresql")


class JournalEntry(Base):
    """One daily check-in per user supporting optional plaintext OR E2EE ciphertext note."""

    __tablename__ = "journal_entries"
    __table_args__ = (
        UniqueConstraint("user_id", "day", name="uq_journal_entries_user_day"),
        CheckConstraint("mood >= 1 AND mood <= 5", name="ck_journal_mood_range"),
        CheckConstraint("energy IS NULL OR (energy >= 1 AND energy <= 5)", name="ck_journal_energy_range"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    day: Mapped[date] = mapped_column(Date, nullable=False)
    mood: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    energy: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    sleep_hours: Mapped[Decimal | None] = mapped_column(Numeric(3, 1), nullable=True)
    tags: Mapped[list[str]] = mapped_column(JSONType, nullable=False, default=list)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    note_ciphertext: Mapped[str | None] = mapped_column(Text, nullable=True)
    sentiment: Mapped[Decimal | None] = mapped_column(Numeric(3, 2), nullable=True)
    emotions: Mapped[list[str] | None] = mapped_column(JSONType, nullable=True)
    analysed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
        server_default=func.now(),
    )
