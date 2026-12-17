"""Versioned per-user response cache backed by Redis or Postgres (L10)."""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import UTC, datetime, timedelta

import structlog
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.limits.service import _get_redis
from app.models.ops import CacheEntry

logger = structlog.get_logger(__name__)


def build_cache_key(
    user_id: uuid.UUID,
    feature: str,
    prompt_version: str,
    model: str,
    payload: dict[str, object],
) -> str:
    """Deterministic cache key scoped strictly by user_id, prompt version, and model."""
    digest = hashlib.sha256(
        json.dumps(payload, sort_keys=True, ensure_ascii=True).encode("utf-8")
    ).hexdigest()[:24]
    return f"v1:{user_id}:{feature}:{prompt_version}:{model}:{digest}"


async def get_cached_response(
    db: AsyncSession,
    cache_key: str,
    settings: Settings | None = None,
) -> str | None:
    """Return cached response if present and unexpired, else None."""
    s = settings or get_settings()
    redis_conn = await _get_redis(s)
    if redis_conn is not None:
        try:
            val = await redis_conn.get(f"cache:{cache_key}")
            if isinstance(val, str):
                return val
        except Exception as exc:
            logger.warning("redis_cache_get_fallback", error=str(exc))

    now_dt = datetime.now(UTC)
    stmt = select(CacheEntry).where(
        CacheEntry.cache_key == cache_key,
        CacheEntry.expires_at > now_dt,
    )
    row = (await db.execute(stmt)).scalar_one_or_none()
    return row.value_text if row is not None else None


async def store_cached_response(
    db: AsyncSession,
    cache_key: str,
    value_text: str,
    model: str,
    ttl_seconds: int = 1800,
    settings: Settings | None = None,
) -> None:
    """Store response with TTL in Redis or Postgres cache_entries."""
    s = settings or get_settings()
    redis_conn = await _get_redis(s)
    if redis_conn is not None:
        try:
            await redis_conn.setex(f"cache:{cache_key}", ttl_seconds, value_text)
            return
        except Exception as exc:
            logger.warning("redis_cache_set_fallback", error=str(exc))

    now_dt = datetime.now(UTC)
    expires_at = now_dt + timedelta(seconds=ttl_seconds)

    await db.execute(delete(CacheEntry).where(CacheEntry.expires_at < now_dt))

    bind = db.get_bind()
    dialect = bind.dialect.name if bind is not None else "sqlite"
    if dialect == "postgresql":
        stmt = (
            pg_insert(CacheEntry)
            .values(
                cache_key=cache_key,
                value_text=value_text,
                model=model,
                expires_at=expires_at,
                created_at=now_dt,
            )
            .on_conflict_do_update(
                index_elements=["cache_key"],
                set_={
                    "value_text": value_text,
                    "model": model,
                    "expires_at": expires_at,
                },
            )
        )
        await db.execute(stmt)
    else:
        stmt_sq = (
            sqlite_insert(CacheEntry)
            .values(
                cache_key=cache_key,
                value_text=value_text,
                model=model,
                expires_at=expires_at,
                created_at=now_dt,
            )
            .on_conflict_do_update(
                index_elements=["cache_key"],
                set_={
                    "value_text": value_text,
                    "model": model,
                    "expires_at": expires_at,
                },
            )
        )
        await db.execute(stmt_sq)

    await db.commit()
