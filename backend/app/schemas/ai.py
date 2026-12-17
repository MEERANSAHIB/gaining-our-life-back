"""AI Coach, usage quota, and async job Pydantic v2 schemas (L02, L06, L09)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class PatternCoachRequest(BaseModel):
    include_notes: bool = False
    focus_question: str = Field(default="", max_length=300)


class UrgeCheckRequest(BaseModel):
    current_trigger: str = Field(default="", max_length=80)
    include_notes: bool = False


class AiCoachResponseOut(BaseModel):
    summary_md: str
    model: str
    prompt_version: str
    cached: bool
    used_fallback: bool
    injection_flagged: bool
    latency_ms: int


class UsageSummaryOut(BaseModel):
    plan: str
    calls_today: int
    daily_message_limit: int
    tokens_today: int
    daily_token_limit: int
    cached_hits_today: int
    requests_per_min_limit: int


class JobStatusOut(BaseModel):
    id: uuid.UUID
    job_type: str
    status: str
    result_json: dict[str, Any] | None
    error_message: str | None
    created_at: datetime
    updated_at: datetime
