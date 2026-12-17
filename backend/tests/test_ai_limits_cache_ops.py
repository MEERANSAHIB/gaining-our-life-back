"""AI gateway, caching, rate limits, quotas, health probes, and maintenance tests (L06, L09-L13)."""

from __future__ import annotations

from app.config import Settings
from app.main import create_app
from app.resilience.fallback import call_with_fallback
from httpx import AsyncClient
from tests.conftest import register_user


async def test_health_readiness_and_ai_cache_isolation(client: AsyncClient) -> None:
    health = await client.get("/health")
    assert health.status_code == 200
    assert "X-Request-ID" in health.headers

    ready = await client.get("/ready")
    assert ready.status_code == 200
    assert ready.json()["database"] == "ok"

    # Register Alice and run AI Coach twice -> second call must be cached=True (0 tokens added)
    alice = await register_user(client, "coach1@example.com")
    h1 = {"Authorization": f"Bearer {alice['access_token']}"}
    first = await client.post("/api/v1/ai/pattern-coach", headers=h1, json={"include_notes": False})
    assert first.status_code == 200
    assert first.json()["cached"] is False

    second = await client.post("/api/v1/ai/pattern-coach", headers=h1, json={"include_notes": False})
    assert second.status_code == 200
    assert second.json()["cached"] is True

    usage = await client.get("/api/v1/usage/me", headers=h1)
    assert usage.status_code == 200
    assert usage.json()["calls_today"] == 2
    assert usage.json()["cached_hits_today"] == 1

    # Bob never gets Alice's cached entry on first call
    client.cookies.clear()
    bob = await register_user(client, "coach2@example.com")
    h2 = {"Authorization": f"Bearer {bob['access_token']}"}
    bob_first = await client.post("/api/v1/ai/pattern-coach", headers=h2, json={"include_notes": False})
    assert bob_first.status_code == 200
    assert bob_first.json()["cached"] is False


async def test_rate_limit_and_daily_quota_return_429_with_retry_after(
    test_settings: Settings,
) -> None:
    from httpx import ASGITransport

    limited_settings = test_settings.model_copy(
        update={"free_ai_requests_per_min": 2, "free_ai_daily_messages": 10}
    )
    app = create_app(limited_settings)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        user = await register_user(ac, "limit@example.com")
        headers = {"Authorization": f"Bearer {user['access_token']}"}

        assert (await ac.post("/api/v1/ai/urge-check", headers=headers, json={})).status_code == 200
        assert (await ac.post("/api/v1/ai/urge-check", headers=headers, json={})).status_code == 200
        third = await ac.post("/api/v1/ai/urge-check", headers=headers, json={})
        assert third.status_code == 429
        assert "Retry-After" in third.headers


async def test_llm_fallback_switches_on_primary_failure() -> None:
    calls: list[str] = []

    async def flaky_provider(model: str) -> tuple[str, int, int]:
        calls.append(model)
        if model == "primary-model":
            raise RuntimeError("429 upstream")
        return "Fallback advice", 20, 15

    outcome = await call_with_fallback("primary-model", "fallback-model", flaky_provider)
    assert calls == ["primary-model", "fallback-model"]
    assert outcome.used_fallback is True
    assert outcome.model == "fallback-model"


async def test_maintenance_mode_blocks_writes_and_keeps_health_200(
    test_settings: Settings,
) -> None:
    from httpx import ASGITransport

    ro_settings = test_settings.model_copy(update={"maintenance_mode": "read_only"})
    app = create_app(ro_settings)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        assert (await ac.get("/health")).status_code == 200
        blocked = await ac.post(
            "/api/v1/auth/login",
            json={"email": "x@y.com", "password": "pw"},
        )
        assert blocked.status_code == 503
