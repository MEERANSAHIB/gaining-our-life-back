"""Detox timer, relapse lap, analytics, and import/export Pydantic v2 schemas (L02, L03)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

TimeBucket = Literal["Morning", "Afternoon", "Evening", "Late Night"]
UrgeSource = Literal["manual", "widget", "blocker", "notification"]
UrgeOutcome = Literal["defeated", "gave_in", "dismissed"]


class TimerStateOut(BaseModel):
    is_running: bool
    current_lap_start_ms: int | None
    accumulated_ms: int
    streak_initial_start_ms: int | None
    urges_defeated: int
    updated_at: datetime


class UrgeDefeatedRequest(BaseModel):
    source: UrgeSource = "manual"
    at_ms: int | None = Field(default=None, gt=0)
    client_event_id: uuid.UUID | None = None
    package: str | None = Field(default=None, max_length=120)


class UrgeEventCreateRequest(BaseModel):
    at_ms: int = Field(gt=0)
    source: UrgeSource = "manual"
    outcome: UrgeOutcome = "defeated"
    package: str | None = Field(default=None, max_length=120)
    client_event_id: uuid.UUID | None = None


class UrgeEventBatchRequest(BaseModel):
    events: list[UrgeEventCreateRequest] = Field(min_length=1, max_length=100)


class UrgeEventOut(BaseModel):
    id: uuid.UUID
    at_ms: int
    source: str
    outcome: str
    package: str | None
    client_event_id: uuid.UUID | None
    created_at: datetime


class UrgeBatchResultOut(BaseModel):
    inserted_count: int
    skipped_duplicates: int
    urges_defeated: int


class BackdateTimerRequest(BaseModel):
    start_time_ms: int = Field(gt=0)


class LapCreateRequest(BaseModel):
    duration_ms: int = Field(ge=0, le=315_360_000_000)
    started_at_ms: int = Field(gt=0)
    relapsed_at_ms: int = Field(gt=0)
    time_of_day_bucket: TimeBucket | None = None
    platform: str = Field(min_length=1, max_length=60)
    triggers: list[str] = Field(default_factory=list, max_length=12)
    what_happened_before: str = Field(default="", max_length=500)
    feeling_before: str = Field(min_length=1, max_length=40)
    feeling_before_note: str = Field(default="", max_length=500)
    feeling_after: str = Field(min_length=1, max_length=40)
    feeling_after_note: str = Field(default="", max_length=500)
    relapse_duration: str = Field(default="", max_length=20)
    next_time_plan: str = Field(default="", max_length=500)
    auto_restart_next_lap: bool = True
    client_event_id: uuid.UUID | None = None
    source: Literal["manual", "detected"] = "manual"


class LapOut(BaseModel):
    id: uuid.UUID
    client_event_id: uuid.UUID | None = None
    source: str = "manual"
    duration_ms: int
    hours_avoided: float
    started_at_ms: int
    relapsed_at_ms: int
    time_of_day_bucket: str
    platform: str
    triggers: list[str]
    what_happened_before: str
    feeling_before: str
    feeling_before_note: str
    feeling_after: str
    feeling_after_note: str
    relapse_duration: str
    next_time_plan: str
    created_at: datetime


class LegacyImportTimer(BaseModel):
    isRunning: bool = False
    currentLapStartTime: int | None = None
    accumulatedMs: int = Field(default=0, ge=0)
    streakInitialStartTime: int | None = None


class ImportBackupRequest(BaseModel):
    laps: list[dict[str, object]] = Field(default_factory=list, max_length=2000)
    currentStreakTimer: LegacyImportTimer | None = None
    urgesDefeated: int | None = Field(default=None, ge=0, le=100000)


class ImportResultOut(BaseModel):
    imported_count: int
    skipped_duplicates: int


class BucketStat(BaseModel):
    key: str
    label: str
    count: int
    pct: int


class NamedCountStat(BaseModel):
    name: str
    count: int
    pct: int


class EmotionalPairStat(BaseModel):
    before: str
    after: str
    count: int
    pct: int


class MilestoneStat(BaseModel):
    id: str
    title: str
    target_hours: int
    desc: str
    unlocked: bool
    pct: int
    hours_remaining: float


class AnalyticsSummaryOut(BaseModel):
    past_total_ms: int
    longest_past_ms: int
    average_past_ms: int
    total_relapses: int
    urges_defeated: int
    peak_bucket: BucketStat
    buckets: list[BucketStat]
    top_triggers: list[NamedCountStat]
    top_platforms: list[NamedCountStat]
    emotional_pairs: list[EmotionalPairStat]
    negative_after_pct: int
    milestones: list[MilestoneStat]
