"""Additional tests covering profile updates, Neon URL normalization, Gemini REST client, OAuth, and jobs."""

from __future__ import annotations

from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock, patch
from zoneinfo import ZoneInfo

import httpx
import pytest
from app.config import Settings
from app.database import normalize_database_url
from app.dependencies import require_plan
from app.exceptions import AppError
from app.limits.service import get_plan_limits
from app.llm.providers.gemini import generate_gemini_completion
from app.main import create_app
from app.observability.logging import redact_sensitive_fields
from app.resilience.fallback import call_with_fallback
from app.services.detox_service import infer_time_bucket
from fastapi import Depends
from httpx import ASGITransport, AsyncClient
from tests.conftest import register_user


async def test_profile_logout_duplicate_register_and_timer_reset(client: AsyncClient) -> None:
    reg = await register_user(client, "me@example.com", display_name="Initial")
    headers = {"Authorization": f"Bearer {reg['access_token']}"}

    dup = await client.post(
        "/api/v1/auth/register",
        json={"email": "me@example.com", "password": "StrongPass123!", "display_name": "Dup"},
    )
    assert dup.status_code == 409

    me = await client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["theme_mode"] == "auto"

    patched = await client.patch(
        "/api/v1/auth/me",
        headers=headers,
        json={"display_name": "Updated Name", "theme_mode": "night"},
    )
    assert patched.status_code == 200
    assert patched.json()["display_name"] == "Updated Name"
    assert patched.json()["theme_mode"] == "night"

    reset_resp = await client.post("/api/v1/timer/reset", headers=headers)
    assert reset_resp.status_code == 200
    assert reset_resp.json()["is_running"] is True
    # Starting an already running timer stays idempotent
    start_again = await client.post("/api/v1/timer/start", headers=headers)
    assert start_again.status_code == 200
    assert start_again.json()["is_running"] is True

    lap_resp = await client.post(
        "/api/v1/laps",
        headers=headers,
        json={
            "duration_ms": 1000,
            "started_at_ms": 1700000000000,
            "relapsed_at_ms": 1700000001000,
            "platform": "TikTok / Reels",
            "triggers": ["Notification"],
            "what_happened_before": "Saw push notification",
            "feeling_before": "Curious",
            "feeling_after": "Distracted",
            "next_time_plan": "Mute notifications",
        },
    )
    assert lap_resp.status_code == 201
    lap_id = lap_resp.json()["lap"]["id"]

    invalid_lap = await client.post("/api/v1/laps", headers=headers, json={"duration_ms": -5})
    assert invalid_lap.status_code == 422

    coach = await client.post(
        "/api/v1/ai/pattern-coach",
        headers=headers,
        json={"include_notes": True, "focus_question": "How do I avoid notifications?"},
    )
    assert coach.status_code == 200
    assert "Notification" in coach.json()["summary_md"] or "TikTok" in coach.json()["summary_md"]

    del_resp = await client.delete(f"/api/v1/laps/{lap_id}", headers=headers)
    assert del_resp.status_code == 204

    google_resp = await client.get("/api/v1/auth/google")
    assert google_resp.status_code == 503

    logout_resp = await client.post("/api/v1/auth/logout")
    assert logout_resp.status_code == 204

    # Re-login with valid credentials & test duplicate relapsed_at_ms collision handling
    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": "me@example.com", "password": "StrongPass123!"},
    )
    assert login_resp.status_code == 200
    login_headers = {"Authorization": f"Bearer {login_resp.json()['access_token']}"}
    ts = 1700009999000
    for _ in range(2):
        r = await client.post(
            "/api/v1/laps",
            headers=login_headers,
            json={
                "duration_ms": 5000,
                "started_at_ms": ts - 5000,
                "relapsed_at_ms": ts,
                "platform": "Other",
                "triggers": ["Boredom"],
                "feeling_before": "Bored",
                "feeling_after": "Guilty",
            },
        )
        assert r.status_code == 201
    summary = await client.get("/api/v1/analytics/summary?active_elapsed_ms=3600000", headers=login_headers)
    assert summary.status_code == 200
    assert summary.json()["total_relapses"] == 2


async def test_deep_audit_job_completes(client: AsyncClient) -> None:
    user = await register_user(client, "jobs@example.com")
    headers = {"Authorization": f"Bearer {user['access_token']}"}
    job = await client.post("/api/v1/jobs/deep-audit", headers=headers)
    assert job.status_code == 202
    job_id = job.json()["id"]

    status_resp = await client.get(f"/api/v1/jobs/{job_id}", headers=headers)
    assert status_resp.status_code == 200
    assert status_resp.json()["status"] == "done"
    assert "summary_md" in (status_resp.json()["result_json"] or {})


async def test_google_oauth_flow_and_daily_quota_and_maintenance_down(
    test_settings: Settings,
) -> None:
    oauth_settings = test_settings.model_copy(
        update={
            "google_client_id": "test-client-id",
            "google_client_secret": "test-client-secret",
            "free_ai_daily_messages": 1,
            "free_ai_requests_per_min": 10,
        }
    )
    app = create_app(oauth_settings)

    @app.get("/api/v1/pro-only")
    async def _pro_route(user=Depends(require_plan("pro"))):  # type: ignore[no-untyped-def]
        return {"ok": True, "id": str(user.id)}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        redir = await ac.get("/api/v1/auth/google", follow_redirects=False)
        assert redir.status_code == 302
        state = ac.cookies.get("lifeback_oauth_state")
        assert state

        bad_cb = await ac.get(
            "/api/v1/auth/google/callback?code=fake-code&state=wrong-state",
            follow_redirects=False,
        )
        assert bad_cb.status_code == 302
        assert "oauth_state" in bad_cb.headers["location"]

        tok_resp = httpx.Response(200, json={"access_token": "google-acc-tok"})
        info_resp = httpx.Response(
            200,
            json={"sub": "g-sub-123", "email": "oauth@example.com", "name": "OAuth User"},
        )
        fake_http = MagicMock()
        fake_http.post = AsyncMock(return_value=tok_resp)
        fake_http.get = AsyncMock(return_value=info_resp)
        cm = MagicMock()
        cm.__aenter__ = AsyncMock(return_value=fake_http)
        cm.__aexit__ = AsyncMock(return_value=None)

        with patch("app.services.auth_service.httpx.AsyncClient", return_value=cm):
            ac.cookies.set("lifeback_oauth_state", state)
            good_cb = await ac.get(
                f"/api/v1/auth/google/callback?code=authcode123&state={state}",
                follow_redirects=False,
            )
            assert good_cb.status_code == 302

        u = await register_user(ac, "quota@example.com")
        headers = {"Authorization": f"Bearer {u['access_token']}"}
        assert (await ac.get("/api/v1/pro-only", headers=headers)).status_code == 403
        assert (await ac.post("/api/v1/ai/urge-check", headers=headers, json={})).status_code == 200
        assert (await ac.post("/api/v1/ai/urge-check", headers=headers, json={})).status_code == 429

    down_settings = test_settings.model_copy(update={"maintenance_mode": "down"})
    down_app = create_app(down_settings)
    async with AsyncClient(transport=ASGITransport(app=down_app), base_url="http://testserver") as dac:
        assert (await dac.get("/health")).status_code == 200
        assert (await dac.get("/api/v1/timer")).status_code == 503


def test_helpers_neon_url_buckets_and_plans() -> None:
    raw = "postgresql://neondb_owner:secret@ep-demo-pooler.neon.tech/neondb?sslmode=require&channel_binding=require"
    url, connect_args = normalize_database_url(raw)
    assert url.startswith("postgresql+asyncpg://")
    assert "sslmode" not in url
    assert "channel_binding" not in url
    assert connect_args["ssl"] == "require"

    assert get_plan_limits("pro").daily_messages == 500
    utc = ZoneInfo("UTC")
    ist = ZoneInfo("Asia/Kolkata")
    assert infer_time_bucket(int(datetime(2026, 1, 1, 8, 0, tzinfo=UTC).timestamp() * 1000), utc) == "Morning"
    assert infer_time_bucket(int(datetime(2026, 1, 1, 14, 0, tzinfo=UTC).timestamp() * 1000), utc) == "Afternoon"
    assert infer_time_bucket(int(datetime(2026, 1, 1, 19, 0, tzinfo=UTC).timestamp() * 1000), utc) == "Evening"
    assert infer_time_bucket(int(datetime(2026, 1, 1, 2, 0, tzinfo=UTC).timestamp() * 1000), utc) == "Late Night"
    # Default timezone is Asia/Kolkata: 15:30 UTC == 21:00 IST (Evening).
    assert infer_time_bucket(int(datetime(2026, 1, 1, 15, 30, tzinfo=UTC).timestamp() * 1000)) == "Evening"
    assert infer_time_bucket(int(datetime(2026, 1, 1, 15, 30, tzinfo=UTC).timestamp() * 1000), ist) == "Evening"

    redacted = redact_sensitive_fields(
        None,
        "info",
        {
            "password": "secret-pw",
            "nested": {"authorization": "Bearer abc1234567890", "note": "key AIzaSyDemo1234567890123"},
        },
    )
    assert redacted["password"] == "[REDACTED]"
    assert "[REDACTED]" in str(redacted["nested"])


async def test_gemini_client_parses_response_and_handles_both_fail() -> None:
    mock_resp = httpx.Response(
        200,
        json={
            "candidates": [{"content": {"parts": [{"text": "Take 3 deep breaths."}]}}],
            "usageMetadata": {"promptTokenCount": 42, "candidatesTokenCount": 12},
        },
    )
    fake_http = MagicMock()
    fake_http.post = AsyncMock(return_value=mock_resp)
    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=fake_http)
    cm.__aexit__ = AsyncMock(return_value=None)

    with patch("app.llm.providers.gemini.httpx.AsyncClient", return_value=cm):
        text, in_tok, out_tok = await generate_gemini_completion(
            api_key="fake-test-val",
            model="gemini-2.5-flash",
            system_prompt="Be brief.",
            user_prompt="Hello",
            max_tokens=100,
        )
    assert text == "Take 3 deep breaths."
    assert in_tok == 42
    assert out_tok == 12

    async def always_fail(_model: str) -> tuple[str, int, int]:
        raise RuntimeError("Upstream down")

    with pytest.raises(AppError) as exc_info:
        await call_with_fallback("m1", "m2", always_fail)
    assert exc_info.value.status_code == 503
