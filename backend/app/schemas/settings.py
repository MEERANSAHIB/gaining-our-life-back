"""User settings, preferences, and app version schemas (P0)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, field_validator

DEFAULT_SOCIAL_PACKAGES: list[str] = [
    "com.instagram.android",
    "com.google.android.youtube",
    "com.facebook.katana",
    "com.twitter.android",
    "com.snapchat.android",
    "com.reddit.frontpage",
    "in.mohalla.sharechat",
    "in.mohalla.video",
    "com.instagram.barcelona",
]


def validate_iana_timezone(value: str) -> str:
    cleaned = value.strip()
    if not cleaned or len(cleaned) > 64:
        raise ValueError("Timezone must be a valid IANA name (max 64 chars).")
    try:
        ZoneInfo(cleaned)
    except (ZoneInfoNotFoundError, KeyError, ValueError) as exc:
        raise ValueError(f"Unknown IANA timezone: {cleaned}") from exc
    return cleaned


class UserPrefs(BaseModel):
    tracked_packages: list[str] = Field(
        default_factory=lambda: list(DEFAULT_SOCIAL_PACKAGES),
        max_length=100,
    )
    auto_relapse: Literal["off", "ask", "auto"] = "ask"
    relapse_grace_minutes: int = Field(default=3, ge=0, le=30)
    blocker_enabled: bool = False
    blocked_packages: list[str] = Field(default_factory=list, max_length=100)
    blocker_pause_seconds: int = Field(default=60, ge=10, le=300)
    blocker_unlock_minutes: int = Field(default=10, ge=1, le=60)
    strict_hours: tuple[int, int] | None = None
    notif_milestones: bool = True
    notif_risk_windows: bool = True
    notif_squad: bool = True
    quiet_hours: tuple[int, int] = (23, 7)
    lock_screen_timer: bool = False

    @field_validator("tracked_packages", "blocked_packages")
    @classmethod
    def _clean_packages(cls, values: list[str]) -> list[str]:
        seen: set[str] = set()
        out: list[str] = []
        for raw in values:
            pkg = raw.strip()[:120]
            if pkg and pkg not in seen:
                seen.add(pkg)
                out.append(pkg)
        return out

    @field_validator("quiet_hours")
    @classmethod
    def _validate_quiet_hours(cls, pair: tuple[int, int]) -> tuple[int, int]:
        start, end = pair
        if not (0 <= start <= 23 and 0 <= end <= 23):
            raise ValueError("Quiet hours must be local hours between 0 and 23.")
        return (start, end)

    @field_validator("strict_hours")
    @classmethod
    def _validate_strict_hours(cls, pair: tuple[int, int] | None) -> tuple[int, int] | None:
        if pair is None:
            return None
        start, end = pair
        if not (0 <= start <= 23 and 0 <= end <= 23):
            raise ValueError("Strict hours must be local hours between 0 and 23.")
        return (start, end)


class SettingsOut(UserPrefs):
    timezone: str
    updated_at: datetime | None = None


class SettingsPatchRequest(BaseModel):
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    tracked_packages: list[str] | None = Field(default=None, max_length=100)
    auto_relapse: Literal["off", "ask", "auto"] | None = None
    relapse_grace_minutes: int | None = Field(default=None, ge=0, le=30)
    blocker_enabled: bool | None = None
    blocked_packages: list[str] | None = Field(default=None, max_length=100)
    blocker_pause_seconds: int | None = Field(default=None, ge=10, le=300)
    blocker_unlock_minutes: int | None = Field(default=None, ge=1, le=60)
    strict_hours: tuple[int, int] | None = None
    notif_milestones: bool | None = None
    notif_risk_windows: bool | None = None
    notif_squad: bool | None = None
    quiet_hours: tuple[int, int] | None = None
    lock_screen_timer: bool | None = None

    @field_validator("timezone")
    @classmethod
    def _validate_tz(cls, val: str | None) -> str | None:
        if val is None:
            return None
        return validate_iana_timezone(val)

    @field_validator("quiet_hours", "strict_hours")
    @classmethod
    def _validate_quiet_hours(cls, pair: tuple[int, int] | None) -> tuple[int, int] | None:
        if pair is None:
            return None
        start, end = pair
        if not (0 <= start <= 23 and 0 <= end <= 23):
            raise ValueError("Hours must be local hours between 0 and 23.")
        return (start, end)


class AppVersionOut(BaseModel):
    latest_version_code: int
    min_supported_version_code: int
    download_url: str
