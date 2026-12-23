"""Push notification device registration and cron tick schemas (F4)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class PushDeviceCreateRequest(BaseModel):
    platform: Literal["android", "web"]
    token: str = Field(min_length=8, max_length=4096)


class PushDeviceOut(BaseModel):
    id: uuid.UUID
    platform: str
    enabled: bool
    last_seen_at: datetime
    created_at: datetime


class PushTestOut(BaseModel):
    sent_count: int
    disabled_count: int
    detail: str


class TickResultOut(BaseModel):
    skipped_db: bool
    processed: int
    sent: int
    deferred_quiet_hours: int
    dropped_cap_or_pref: int
    disabled_tokens: int
