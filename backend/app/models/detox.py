"""Core detox stopwatch, relapse lap, urge event, and AI coach report ORM models (L03, L08, P0)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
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


class DetoxTimer(Base):
    """Active detox streak timer state per user (idle by default for new accounts)."""

    __tablename__ = "detox_timers"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    is_running: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    current_lap_start_ms: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    accumulated_ms: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    streak_initial_start_ms: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    urges_defeated: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
        server_default=func.now(),
    )


class DetoxLap(Base):
    """Logged relapse lap preserving full emotional/trigger reflection fields."""

    __tablename__ = "detox_laps"
    __table_args__ = (
        CheckConstraint("duration_ms >= 0", name="ck_detox_laps_duration_nonneg"),
        CheckConstraint("hours_avoided >= 0", name="ck_detox_laps_hours_nonneg"),
        Index("ix_detox_laps_user_relapsed", "user_id", "relapsed_at_ms"),
        Index("ix_detox_laps_user_bucket", "user_id", "time_of_day_bucket"),
        UniqueConstraint("user_id", "relapsed_at_ms", name="uq_detox_laps_user_relapsed_ms"),
        UniqueConstraint("user_id", "client_event_id", name="uq_detox_laps_user_client_event_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    client_event_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    duration_ms: Mapped[int] = mapped_column(BigInteger, nullable=False)
    hours_avoided: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    started_at_ms: Mapped[int] = mapped_column(BigInteger, nullable=False)
    relapsed_at_ms: Mapped[int] = mapped_column(BigInteger, nullable=False)
    time_of_day_bucket: Mapped[str] = mapped_column(String(20), nullable=False)
    platform: Mapped[str] = mapped_column(String(60), nullable=False)
    triggers: Mapped[list[str]] = mapped_column(JSONType, nullable=False, default=list)
    what_happened_before: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    feeling_before: Mapped[str] = mapped_column(String(40), nullable=False)
    feeling_before_note: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    feeling_after: Mapped[str] = mapped_column(String(40), nullable=False)
    feeling_after_note: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    relapse_duration: Mapped[str] = mapped_column(String(20), nullable=False, default="")
    next_time_plan: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    source: Mapped[str] = mapped_column(String(20), nullable=False, default="manual")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class UrgeEvent(Base):
    """Timestamped urge event supporting analytics, blocker telemetry, and idempotent sync (P0)."""

    __tablename__ = "urge_events"
    __table_args__ = (
        Index("ix_urge_events_user_at_ms", "user_id", "at_ms"),
        UniqueConstraint("client_event_id", name="uq_urge_events_client_event_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    at_ms: Mapped[int] = mapped_column(BigInteger, nullable=False)
    source: Mapped[str] = mapped_column(String(20), nullable=False, default="manual")
    outcome: Mapped[str] = mapped_column(String(20), nullable=False, default="defeated")
    package: Mapped[str | None] = mapped_column(String(120), nullable=True)
    client_event_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class AiCoachReport(Base):
    """Persisted AI coach pattern / urge intervention outputs per user."""

    __tablename__ = "ai_coach_reports"
    __table_args__ = (Index("ix_ai_coach_reports_user_created", "user_id", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    feature: Mapped[str] = mapped_column(String(40), nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(20), nullable=False)
    model: Mapped[str] = mapped_column(String(60), nullable=False)
    summary_md: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class ScreenTimeDaily(Base):
    """Aggregated daily foreground usage per tracked Android app package (F1, RLS owner policy)."""

    __tablename__ = "screen_time_daily"
    __table_args__ = (
        CheckConstraint("foreground_ms >= 0", name="ck_screen_time_daily_fg_nonneg"),
        CheckConstraint("opens >= 0", name="ck_screen_time_daily_opens_nonneg"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    package: Mapped[str] = mapped_column(String(120), primary_key=True)
    foreground_ms: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    opens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
        server_default=func.now(),
    )
