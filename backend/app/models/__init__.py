"""Export all ORM models for Alembic metadata discovery."""

from app.database import Base
from app.models.coach import CoachConversation, CoachMemory, CoachMessage
from app.models.detox import AiCoachReport, DetoxLap, DetoxTimer, ScreenTimeDaily, UrgeEvent
from app.models.e2ee import UserKey
from app.models.journal import JournalEntry
from app.models.ops import BackgroundJob, CacheEntry, RateLimitWindow, UsageEvent
from app.models.push import PushDevice, ScheduledNotification
from app.models.risk import RiskProfile
from app.models.share import ShareLink
from app.models.squads import Squad, SquadEvent, SquadMember
from app.models.sync import Device, TimerEvent
from app.models.user import RefreshToken, User, UserSettings

__all__ = [
    "Base",
    "User",
    "UserSettings",
    "UserKey",
    "RefreshToken",
    "DetoxTimer",
    "DetoxLap",
    "UrgeEvent",
    "ScreenTimeDaily",
    "AiCoachReport",
    "UsageEvent",
    "BackgroundJob",
    "CacheEntry",
    "RateLimitWindow",
    "PushDevice",
    "ScheduledNotification",
    "Squad",
    "SquadMember",
    "SquadEvent",
    "ShareLink",
    "JournalEntry",
    "RiskProfile",
    "CoachMemory",
    "CoachConversation",
    "CoachMessage",
    "TimerEvent",
    "Device",
]
