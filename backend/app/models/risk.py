"""Cached 7x24 relapse-risk profile ORM model (F5, RLS owner + system policy)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, String, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.user import utcnow

JSONType = JSON().with_variant(JSONB(), "postgresql")


class RiskProfile(Base):
    """Per-user smoothed 168-hour weekly relapse hazard map."""

    __tablename__ = "risk_profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    model_version: Mapped[str] = mapped_column(String(10), nullable=False, default="v1")
    heatmap: Mapped[list[float]] = mapped_column(JSONType, nullable=False, default=list)
    top_windows: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, nullable=False, default=list)
    metrics: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    computed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
