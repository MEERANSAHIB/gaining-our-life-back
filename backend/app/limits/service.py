"""Rate limiting and per-plan daily AI quota enforcement (L09).

Uses Redis sliding window when REDIS_URL is set; otherwise uses Neon/SQLite
rate_limit_windows for 100% free stateless hosting. Fails open cleanly if
an optional cache/Redis connection blips on public limits while always
enforcing DB-backed daily AI token quotas.
"""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import structlog
from fastapi import Request, status
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.exceptions import AppError
from app.models.ops import RateLimitWindow, UsageEvent

logger = structlog.get_logger(__name__)

_redis_client: object | None = None


async def _get_redis(settings: Settings):  # type: ignore[no-untyped-def]
    global _redis_client
    if not settings.uses_redis:
        return None
    if _redis_client is None:
        import redis.asyncio as aioredis

        _redis_client = aioredis.from_url(settings.redis_url, decode_responses=True)
    return _redis_client


@dataclass(frozen=True)
class PlanLimits:
    requests_per_min: int
    daily_messages: int
    daily_tokens: int


def get_plan_limits(plan: str, settings: Settings | None = None) -> PlanLimits:
    s = settings or get_settings()
    if plan == "pro":
        return PlanLimits(
            requests_per_min=s.pro_ai_requests_per_min,
            daily_messages=s.pro_ai_daily_messages,
            daily_tokens=s.pro_ai_daily_tokens,
        )
    return PlanLimits(
        requests_per_min=s.free_ai_requests_per_min,
        daily_messages=s.free_ai_daily_messages,
        daily_tokens=s.free_ai_daily_tokens,
    )


def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
    if forwarded:
        return forwarded[:64]
    if request.client and request.client.host:
        return request.client.host[:64]
    return "unknown"


async def enforce_rate_limit(
    db: AsyncSession,
    bucket_key: str,
    limit: int,
    window_seconds: int = 60,
    settings: Settings | None = None,
) -> None:
    """Enforce a per-bucket request cap and raise 429 with Retry-After on breach."""
    s = settings or get_settings()
    now_epoch = int(time.time())
    window_start = (now_epoch // window_seconds) * window_seconds
    retry_after = max(1, (window_start + window_seconds) - now_epoch)

    redis_conn = await _get_redis(s)
    if redis_conn is not None:
        try:
            rkey = f"rl:{bucket_key}:{window_start}"
            current = await redis_conn.incr(rkey)
            if current == 1:
                await redis_conn.expire(rkey, window_seconds + 5)
            if current > limit:
                raise AppError(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Too many requests. Please wait {retry_after} seconds and try again.",
                    headers={"Retry-After": str(retry_after)},
                )
            return
        except AppError:
            raise
        except Exception as exc:
            logger.warning("redis_rate_limit_fallback_db", error=str(exc))

    now_dt = datetime.now(UTC)
    expires_at = now_dt + timedelta(seconds=window_seconds * 2)

    # Opportunistic pruning keeps Neon free storage tiny.
    await db.execute(delete(RateLimitWindow).where(RateLimitWindow.expires_at < now_dt))

    bind = db.get_bind()
    dialect = bind.dialect.name if bind is not None else "sqlite"
    if dialect == "postgresql":
        stmt = (
            pg_insert(RateLimitWindow)
            .values(
                id=uuid.uuid4(),
                bucket_key=bucket_key,
                window_start_epoch=window_start,
                count=1,
                expires_at=expires_at,
            )
            .on_conflict_do_update(
                constraint="uq_rate_limit_bucket_window",
                set_={
                    "count": RateLimitWindow.count + 1,
                    "expires_at": expires_at,
                },
            )
            .returning(RateLimitWindow.count)
        )
        current_count = int((await db.execute(stmt)).scalar_one())
    else:
        stmt_sq = (
            sqlite_insert(RateLimitWindow)
            .values(
                id=uuid.uuid4(),
                bucket_key=bucket_key,
                window_start_epoch=window_start,
                count=1,
                expires_at=expires_at,
            )
            .on_conflict_do_update(
                index_elements=["bucket_key", "window_start_epoch"],
                set_={
                    "count": RateLimitWindow.count + 1,
                    "expires_at": expires_at,
                },
            )
        )
        await db.execute(stmt_sq)
        q = select(RateLimitWindow.count).where(
            RateLimitWindow.bucket_key == bucket_key,
            RateLimitWindow.window_start_epoch == window_start,
        )
        current_count = int((await db.execute(q)).scalar_one())

    await db.commit()

    if current_count > limit:
        raise AppError(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit reached ({limit} per {window_seconds}s). Please wait {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )


async def get_today_usage_totals(db: AsyncSession, user_id: uuid.UUID) -> tuple[int, int, int]:
    """Return (ai_calls_today, tokens_today, cached_hits_today) since UTC midnight."""
    day_start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    res_total = await db.execute(
        select(
            func.count(UsageEvent.id),
            func.coalesce(func.sum(UsageEvent.input_tokens + UsageEvent.output_tokens), 0),
        ).where(UsageEvent.user_id == user_id, UsageEvent.created_at >= day_start)
    )
    calls, tokens = res_total.one()
    res_cached = await db.execute(
        select(func.count(UsageEvent.id)).where(
            UsageEvent.user_id == user_id,
            UsageEvent.created_at >= day_start,
            UsageEvent.cached.is_(True),
        )
    )
    cached_hits = int(res_cached.scalar_one() or 0)
    return int(calls or 0), int(tokens or 0), cached_hits


async def enforce_daily_ai_quota(
    db: AsyncSession,
    user_id: uuid.UUID,
    plan: str,
    settings: Settings | None = None,
) -> PlanLimits:
    """Block AI provider call before execution if daily calls or tokens exceeded."""
    limits = get_plan_limits(plan, settings)
    calls_today, tokens_today, _ = await get_today_usage_totals(db, user_id)

    now = datetime.now(UTC)
    next_midnight = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    retry_after = max(60, int((next_midnight - now).total_seconds()))

    if calls_today >= limits.daily_messages or tokens_today >= limits.daily_tokens:
        raise AppError(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Daily AI coaching limit reached for {plan} plan "
                f"({limits.daily_messages} messages / {limits.daily_tokens:,} tokens/day). "
                "Your deterministic relapse patterns & detox tools remain unlimited."
            ),
            headers={"Retry-After": str(retry_after)},
        )
    return limits


async def record_usage_event(
    db: AsyncSession,
    user_id: uuid.UUID,
    feature: str,
    model: str,
    input_tokens: int,
    output_tokens: int,
    cached: bool,
) -> None:
    """Persist token accounting row (cached responses record 0 tokens and 0 cost)."""
    event = UsageEvent(
        user_id=user_id,
        feature=feature,
        model=model,
        input_tokens=0 if cached else max(0, input_tokens),
        output_tokens=0 if cached else max(0, output_tokens),
        cost_inr=Decimal("0.0000"),  # $0 Gemini Free tier
        cached=cached,
    )
    db.add(event)
    await db.commit()
