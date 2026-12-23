"""Async SQLAlchemy engine, Neon URL normalizer, and RLS-aware DB session helpers (L03, L08, L11)."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

from app.config import Settings, get_settings


class Base(DeclarativeBase):
    """Base declarative class for all ORM models."""


def normalize_database_url(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Convert Neon/Render postgresql:// URLs to asyncpg and translate sslmode cleanly."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]

    connect_args: dict[str, Any] = {}
    if url.startswith("postgresql+asyncpg://"):
        parsed = urlparse(url)
        query = parse_qs(parsed.query, keep_blank_values=True)
        sslmode = query.pop("sslmode", [None])[0]
        query.pop("channel_binding", None)
        if sslmode in {"require", "verify-ca", "verify-full"}:
            connect_args["ssl"] = "require"
        new_query = urlencode(query, doseq=True)
        url = urlunparse(parsed._replace(query=new_query))
    elif url.startswith("sqlite+aiosqlite://"):
        connect_args["check_same_thread"] = False

    return url, connect_args


def create_engine_from_settings(settings: Settings) -> AsyncEngine:
    """Create AsyncEngine tuned for Neon -pooler or SQLite test runs."""
    url, connect_args = normalize_database_url(settings.database_url)
    kwargs: dict[str, Any] = {"echo": False, "connect_args": connect_args}
    if url.startswith("sqlite+aiosqlite://"):
        kwargs["poolclass"] = NullPool
    else:
        kwargs["pool_pre_ping"] = True
        kwargs["pool_recycle"] = settings.db_pool_recycle
        kwargs["pool_size"] = settings.db_pool_size
        kwargs["max_overflow"] = settings.db_max_overflow
    return create_async_engine(url, **kwargs)


_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


def get_engine() -> AsyncEngine:
    """Lazily initialize and return the singleton AsyncEngine."""
    global _engine, _session_factory
    if _engine is None:
        _engine = create_engine_from_settings(get_settings())
        _session_factory = async_sessionmaker(_engine, expire_on_commit=False, autoflush=False)
    return _engine


def get_session_factory() -> async_sessionmaker[AsyncSession]:
    """Return the async session maker, initializing engine if needed."""
    global _session_factory
    if _session_factory is None:
        get_engine()
    assert _session_factory is not None
    return _session_factory


def reset_engine() -> None:
    """Reset cached engine/sessionmaker (used in tests when overriding DATABASE_URL)."""
    global _engine, _session_factory
    _engine = None
    _session_factory = None


async def set_rls_user_context(session: AsyncSession, user_id: uuid.UUID | None) -> None:
    """Set Postgres session variable `app.current_user_id` for RLS policies (no-op on SQLite)."""
    bind = session.get_bind()
    if bind is None or bind.dialect.name != "postgresql":
        return
    uid_str = str(user_id) if user_id is not None else ""
    await session.execute(
        text("SELECT set_config('app.current_user_id', :uid, true)"),
        {"uid": uid_str},
    )


async def get_db() -> AsyncIterator[AsyncSession]:
    """Yield an async database session and close cleanly."""
    factory = get_session_factory()
    async with factory() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise


@asynccontextmanager
async def system_session() -> AsyncIterator[AsyncSession]:
    """Transaction-local system-task session setting `app.system_task = 'on'` (P0 §2.2b).

    Only allow-listed background jobs and audited cross-user readers may import this helper.
    """
    factory = get_session_factory()
    async with factory() as session:
        try:
            bind = session.get_bind()
            if bind is not None and bind.dialect.name == "postgresql":
                await session.execute(text("SELECT set_config('app.system_task', 'on', true)"))
            yield session
        except Exception:
            await session.rollback()
            raise
