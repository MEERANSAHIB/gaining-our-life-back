"""F4 Push & tick tests: device CRUD, quiet hours, daily cap, dead-token disable, Neon guard, migration."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import httpx
from app.config import Settings, get_settings
from app.database import system_session
from app.main import create_app
from app.services import fcm_client, push_service, tick
from httpx import ASGITransport, AsyncClient
from pytest import MonkeyPatch
from tests.conftest import register_user


def test_quiet_hours_wrap_and_next_end() -> None:
    # 20:00 UTC == 01:30 IST (inside 23:00..07:00 quiet hours)
    now = datetime(2026, 6, 15, 20, 0, tzinfo=UTC)
    assert push_service.is_in_quiet_hours(now, "Asia/Kolkata", (23, 7)) is True
    assert push_service.is_in_quiet_hours(now, "UTC", (23, 7)) is False
    assert push_service.is_in_quiet_hours(now, "UTC", (10, 10)) is False
    assert push_service.is_in_quiet_hours(now, "UTC", (18, 22)) is True

    end_utc = push_service.next_quiet_end_utc(now, "Asia/Kolkata", (23, 7))
    # 07:00 IST == 01:30 UTC on 2026-06-16
    assert end_utc == datetime(2026, 6, 16, 1, 30, tzinfo=UTC)


async def test_push_device_crud_and_unregistered_cleanup(test_settings: Settings) -> None:
    fcm_client.clear_token_cache()
    fake_sa = json.dumps(
        {
            "project_id": "demo-proj",
            "client_email": "demo@demo-proj.iam.gserviceaccount.com",
            "private_key": "fake-key",
        }
    )
    fcm_settings = test_settings.model_copy(update={"fcm_service_account_json": fake_sa})
    app = create_app(fcm_settings)

    def handler(request: httpx.Request) -> httpx.Response:
        if "oauth2.googleapis.com" in str(request.url):
            return httpx.Response(200, json={"access_token": "tok-123"})
        body = json.loads(request.content.decode())
        tok = body["message"]["token"]
        if "dead" in tok:
            return httpx.Response(404, json={"error": {"status": "NOT_FOUND", "message": "UNREGISTERED"}})
        return httpx.Response(200, json={"name": "projects/demo-proj/messages/1"})

    transport = httpx.MockTransport(handler)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        u1 = await register_user(ac, "push1@example.com")
        h1 = {"Authorization": f"Bearer {u1['access_token']}"}
        u2 = await register_user(ac, "push2@example.com")
        h2 = {"Authorization": f"Bearer {u2['access_token']}"}

        d1 = await ac.post(
            "/api/v1/push/devices",
            headers=h1,
            json={"platform": "android", "token": "live-fcm-token-123"},
        )
        assert d1.status_code == 201
        d1_id = d1.json()["id"]
        # Re-registering same token updates in place.
        d1_again = await ac.post(
            "/api/v1/push/devices",
            headers=h1,
            json={"platform": "android", "token": "live-fcm-token-123"},
        )
        assert d1_again.json()["id"] == d1_id

        d2 = await ac.post(
            "/api/v1/push/devices",
            headers=h1,
            json={"platform": "android", "token": "dead-fcm-token-456"},
        )
        assert d2.status_code == 201

        # Cross-user delete returns 404.
        assert (await ac.delete(f"/api/v1/push/devices/{d1_id}", headers=h2)).status_code == 404

        with patch("app.services.fcm_client.jwt.encode", return_value="fake-jwt"):
            async with system_session() as db:
                sent, disabled = await push_service.send_to_user_devices(
                    db,
                    fcm_settings,
                    uuid.UUID(str(u1["user"]["id"])),  # type: ignore[index]
                    title="Hello",
                    body="World",
                    transport=transport,
                )
        assert sent == 1
        assert disabled == 1

        # Delete live device works cleanly.
        assert (await ac.delete(f"/api/v1/push/devices/{d1_id}", headers=h1)).status_code == 204
        assert len((await ac.get("/api/v1/push/devices", headers=h1)).json()) == 1


async def test_internal_tick_secret_neon_guard_quiet_hours_and_cap(test_settings: Settings) -> None:
    tick.reset_next_due_cache()
    cron_settings = test_settings.model_copy(update={"cron_secret": "super-secret-cron-value"})
    app = create_app(cron_settings)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        assert (await ac.post("/api/v1/internal/tick")).status_code == 401
        assert (await ac.post("/api/v1/internal/tick", headers={"X-Cron-Secret": "wrong"})).status_code == 401

        # First tick initializes cache (no rows -> 200 processed=0).
        first = await ac.post("/api/v1/internal/tick", headers={"X-Cron-Secret": "super-secret-cron-value"})
        assert first.status_code == 200
        assert first.json()["skipped_db"] is False

        # Second tick skips Neon completely via in-memory next_due_at guard -> 204!
        second = await ac.post("/api/v1/internal/tick", headers={"X-Cron-Secret": "super-secret-cron-value"})
        assert second.status_code == 204

        u = await register_user(ac, "tick@example.com")
        uid = uuid.UUID(str(u["user"]["id"]))  # type: ignore[index]
        # Set quiet hours so 10:00 UTC (15:30 IST) is NOT quiet, then schedule 4 risk_window items.
        await ac.patch(
            "/api/v1/settings",
            headers={"Authorization": f"Bearer {u['access_token']}"},
            json={"timezone": "UTC", "quiet_hours": [0, 1], "notif_risk_windows": True},
        )
        now = datetime(2026, 6, 15, 10, 0, tzinfo=UTC)
        async with system_session() as db:
            for _ in range(4):
                await push_service.schedule_notification(
                    db,
                    user_id=uid,
                    kind="risk_window",
                    due_at=now - timedelta(minutes=1),
                    payload={"title": "Check-in", "body": "Hard hour coming up."},
                )
            # Also schedule one inside quiet hours (deferred).
            await push_service.schedule_notification(
                db,
                user_id=uid,
                kind="squad_nudge",
                due_at=now + timedelta(minutes=5),
                payload={"title": "Nudge", "body": "Thinking of you."},
            )

        res = await tick.process_due_notifications(cron_settings, now_utc=now)
        assert res.processed == 4
        assert res.dropped_cap_or_pref == 1  # 4th hits DAILY_NON_MILESTONE_CAP == 3

        # Trigger quiet-hour deferral path explicitly.
        quiet_now = datetime(2026, 6, 15, 0, 30, tzinfo=UTC)
        async with system_session() as db:
            await push_service.schedule_notification(
                db,
                user_id=uid,
                kind="risk_window",
                due_at=quiet_now - timedelta(minutes=1),
                payload={"title": "Quiet test", "body": "Should defer."},
            )
        quiet_res = await tick.process_due_notifications(cron_settings, now_utc=quiet_now)
        assert quiet_res.deferred_quiet_hours >= 1


def test_alembic_0007_upgrade_downgrade(tmp_path: Path, monkeypatch: MonkeyPatch) -> None:
    from alembic import command
    from alembic.config import Config

    backend_dir = Path(__file__).resolve().parents[1]
    db_path = tmp_path / "alembic_f4.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db_path.as_posix()}")
    get_settings.cache_clear()

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path.as_posix()}")

    command.upgrade(cfg, "head")
    command.downgrade(cfg, "0005_screen_time")
    command.upgrade(cfg, "head")
    get_settings.cache_clear()
