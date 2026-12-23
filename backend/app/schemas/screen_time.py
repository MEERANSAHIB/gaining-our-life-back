"""Daily screen-time aggregate and summary schemas (F1)."""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class ScreenTimeDayItem(BaseModel):
    day: date
    package: str = Field(min_length=1, max_length=120)
    foreground_ms: int = Field(ge=0, le=86_400_000)
    opens: int = Field(default=0, ge=0, le=10_000)

    @field_validator("package")
    @classmethod
    def _clean_pkg(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Package name cannot be empty.")
        return cleaned


class ScreenTimeDailyPutRequest(BaseModel):
    days: list[ScreenTimeDayItem] = Field(min_length=1, max_length=500)


class ScreenTimePutResultOut(BaseModel):
    upserted_count: int


class ScreenTimeAppTotal(BaseModel):
    package: str
    foreground_ms: int
    opens: int


class ScreenTimeDayPoint(BaseModel):
    day: date
    foreground_ms: int
    opens: int


class ScreenTimeSummaryOut(BaseModel):
    range: Literal["7d", "30d", "90d"]
    total_ms: int
    avg_daily_ms: int
    baseline_daily_ms: int | None
    tracked_days: int
    per_app: list[ScreenTimeAppTotal]
    series: list[ScreenTimeDayPoint]
