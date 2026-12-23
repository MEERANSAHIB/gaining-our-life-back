"""Accountability squad schemas with strict preset cheer messages (no free text) (F3)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

ShareLevel = Literal["time", "relapses", "urges"]
CheerPreset = Literal["Proud of you", "Keep going", "You've got this", "One more hour"]


class SquadCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=40)


class SquadJoinRequest(BaseModel):
    code: str = Field(min_length=6, max_length=6)


class SquadMemberPatchRequest(BaseModel):
    share_level: ShareLevel | None = None
    muted_until: datetime | None = None


class CheerRequest(BaseModel):
    to_user_id: uuid.UUID
    preset: CheerPreset


class NudgeRequest(BaseModel):
    to_user_id: uuid.UUID


class SquadSummaryOut(BaseModel):
    id: uuid.UUID
    name: str
    invite_code: str
    invite_url: str
    role: str
    share_level: str
    member_count: int
    streak_days: int
    created_at: datetime


class SquadMemberStatusOut(BaseModel):
    user_id: uuid.UUID
    display_name: str
    avatar_url: str | None
    role: str
    share_level: str
    is_running: bool
    current_lap_start_ms: int | None
    accumulated_ms: int
    relapses_today: int | None = None
    urges_defeated: int | None = None


class SquadStatusOut(BaseModel):
    id: uuid.UUID
    name: str
    invite_code: str
    invite_url: str
    streak_days: int
    members: list[SquadMemberStatusOut]


class SquadEventOut(BaseModel):
    id: uuid.UUID
    kind: str
    actor_name: str
    target_name: str | None
    payload: dict[str, Any]
    created_at: datetime
