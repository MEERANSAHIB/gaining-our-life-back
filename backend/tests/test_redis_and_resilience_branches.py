"""Unit tests for Redis adapters, RLS session binding, /ready failure, and coach note branches."""

from __future__ import annotations

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

from app.cache.service import build_cache_key, get_cached_response, store_cached_response
from app.config import Settings
from app.database import get_db, get_session_factory, set_rls_user_context
from app.dependencies import get_optional_user
from app.limits.service import enforce_rate_limit, get_client_ip
from app.main import create_app
from app.services.coach_service import generate_urge_check_insight
from fastapi import BackgroundTasks
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from tests.conftest import register_user


async def test_redis_cache_and_rate_limit_paths(test_settings: Settings) -> None:
    redis_settings = test_settings.model_copy(update={"redis_url": "redis://localhost:6379/0"})
    mock_redis = MagicMock()
    mock_redis.get = AsyncMock(return_value="cached-from-redis")
    mock_redis.setex = AsyncMock(return_value=True)
    mock_redis.incr = AsyncMock(return_value=1)
    mock_redis.expire = AsyncMock(return_value=True)

    factory = get_session_factory()
    async with factory() as db:
        with (
            patch("app.cache.service._get_redis", new=AsyncMock(return_value=mock_redis)),
            patch("app.limits.service._get_redis", new=AsyncMock(return_value=mock_redis)),
        ):
            key = build_cache_key(uuid.uuid4(), "pattern_coach", "v1", "m", {"a": 1})
            await store_cached_response(db, key, "value", "m", 60, redis_settings)
            val = await get_cached_response(db, key, redis_settings)
            assert val == "cached-from-redis"
            await enforce_rate_limit(db, "rl-test", limit=5, window_seconds=60, settings=redis_settings)


async def test_ready_returns_503_when_db_unreachable(test_settings: Settings) -> None:
    app = create_app(test_settings)
    broken_db = MagicMock(spec=AsyncSession)
    broken_db.execute = AsyncMock(side_effect=RuntimeError("DB offline"))

    async def _override_db():  # type: ignore[no-untyped-def]
        yield broken_db

    app.dependency_overrides[get_db] = _override_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        resp = await ac.get("/ready")
        assert resp.status_code == 503
        assert resp.json()["database"] == "unreachable"


async def test_rls_postgres_bind_coach_notes_and_ip_extraction(client: AsyncClient) -> None:
    uid = uuid.uuid4()
    pg_session = MagicMock(spec=AsyncSession)
    bind = MagicMock()
    bind.dialect.name = "postgresql"
    pg_session.get_bind.return_value = bind
    pg_session.execute = AsyncMock()
    await set_rls_user_context(pg_session, uid)
    pg_session.execute.assert_awaited_once()

    fake_req = MagicMock()
    fake_req.headers = {"X-Forwarded-For": "203.0.113.5, 10.0.0.1"}
    assert get_client_ip(fake_req) == "203.0.113.5"

    # Also cover urge-check with include_notes=True and logged laps
    user = await register_user(client, "urgenotes@example.com")
    headers = {"Authorization": f"Bearer {user['access_token']}"}
    await client.post(
        "/api/v1/laps",
        headers=headers,
        json={
            "duration_ms": 1800000,
            "started_at_ms": 1700000000000,
            "relapsed_at_ms": 1700001800000,
            "platform": "Instagram",
            "triggers": ["Boredom"],
            "feeling_before": "Bored",
            "feeling_after": "Guilty",
            "next_time_plan": "Put phone in drawer",
        },
    )
    resp = await client.post(
        "/api/v1/ai/urge-check",
        headers=headers,
        json={"current_trigger": "Boredom", "include_notes": True},
    )
    assert resp.status_code == 200
    assert "Boredom" in resp.json()["summary_md"]
    _ = generate_urge_check_insight

    # Verify get_optional_user returns None cleanly when unauthenticated
    anon_req = MagicMock()
    anon_req.cookies = {}
    factory = get_session_factory()
    async with factory() as db:
        opt = await get_optional_user(anon_req, None, db, client._transport.app.state if False else await _get_test_settings())  # noqa: E501
        assert opt is None

    # Exercise arq fallback to BackgroundTasks cleanly
    from app.workers.job_runner import create_and_enqueue_deep_audit

    arq_settings = (await _get_test_settings()).model_copy(
        update={"job_backend": "arq", "redis_url": "redis://127.0.0.1:1/0"}
    )
    bg = BackgroundTasks()
    async with factory() as db:
        job = await create_and_enqueue_deep_audit(
            db, bg, arq_settings, uuid.UUID(user["user"]["id"]), "free"  # type: ignore[index]
        )
        assert job.status == "queued"
        assert len(bg.tasks) == 1


async def _get_test_settings() -> Settings:
    from app.config import get_settings

    return get_settings()
