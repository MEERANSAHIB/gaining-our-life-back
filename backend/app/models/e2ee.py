"""E2EE journal wrapped key metadata ORM model (F10, server never sees plaintext keys)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, String, Text, Uuid, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.user import utcnow

JSONType = JSON().with_variant(JSONB(), "postgresql")


class UserKey(Base):
    """Per-user wrapped DEK, salt, KDF params, recovery wrapping, and passphrase check blob."""

    __tablename__ = "user_keys"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    wrapped_dek: Mapped[str] = mapped_column(Text, nullable=False)
    salt: Mapped[str] = mapped_column(String(128), nullable=False)
    kdf: Mapped[str] = mapped_column(String(32), nullable=False, default="PBKDF2-SHA256")
    kdf_params: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    recovery_wrapped_dek: Mapped[str] = mapped_column(Text, nullable=False)
    check_blob: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
    rotated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
