"""F1 Screen-time tracking tests: upsert idempotency, isolation, summary baseline, cap, and migration."""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

from app.config import get_settings
from httpx import AsyncClient
from pytest import MonkeyPatch
from tests.conftest import register_user


async def test_screen_time_upsert_isolation_summary_export_and_reset(
    client: AsyncClient,
) -> None:
    user_a = await register_user(client, "sta@example.com")
    headers_a = {"Authorization": f"Bearer {user_a['access_token']}"}
    user_b = await register_user(client, "stb@example.com")
    headers_b = {"Authorization": f"Bearer {user_b['access_token']}"}

    today = date.today()
    d_old = (today - timedelta(days=2)).isoformat()
    d_today = today.isoformat()

    put_res = await client.put(
        "/api/v1/screen-time/daily",
        headers=headers_a,
        json={
            "days": [
                {
                    "day": d_old,
                    "package": "com.instagram.android",
                    "foreground_ms": 3_600_000,
                    "opens": 5,
                },
                {
                    "day": d_today,
                    "package": "com.instagram.android",
                    "foreground_ms": 1_200_000,
                    "opens": 2,
                },
                {
                    "day": d_today,
                    "package": "com.google.android.youtube",
                    "foreground_ms": 600_000,
                    "opens": 1,
                },
            ]
        },
    )
    assert put_res.status_code == 200, put_res.text
    assert put_res.json()["upserted_count"] == 3

    # Last write wins upsert for same (user_id, day, package).
    overwrite = await client.put(
        "/api/v1/screen-time/daily",
        headers=headers_a,
        json={
            "days": [
                {
                    "day": d_today,
                    "package": "com.instagram.android",
                    "foreground_ms": 1_800_000,
                    "opens": 3,
                }
            ]
        },
    )
    assert overwrite.status_code == 200

    summary_a = await client.get("/api/v1/screen-time/summary?range=7d", headers=headers_a)
    assert summary_a.status_code == 200
    body_a = summary_a.json()
    assert body_a["total_ms"] == 6_000_000
    assert body_a["tracked_days"] == 2
    assert body_a["avg_daily_ms"] == 3_000_000
    assert body_a["baseline_daily_ms"] == 3_000_000
    assert body_a["per_app"][0]["package"] == "com.instagram.android"
    assert body_a["per_app"][0]["foreground_ms"] == 5_400_000

    # Isolation: user B sees zero rows from user A.
    summary_b = await client.get("/api/v1/screen-time/summary?range=7d", headers=headers_b)
    assert summary_b.status_code == 200
    assert summary_b.json()["total_ms"] == 0
    assert summary_b.json()["tracked_days"] == 0

    # Export includes screen_time_daily.
    exported = (await client.get("/api/v1/export/json", headers=headers_a)).json()
    assert len(exported["screen_time_daily"]) == 3

    # Account reset wipes screen_time_daily.
    assert (await client.delete("/api/v1/account/data", headers=headers_a)).status_code == 200
    after_reset = (await client.get("/api/v1/screen-time/summary?range=7d", headers=headers_a)).json()
    assert after_reset["total_ms"] == 0


async def test_screen_time_cap_and_detected_lap_source(client: AsyncClient) -> None:
    await register_user(client, "stcap@example.com")
    too_many = [
        {"day": date.today().isoformat(), "package": f"com.app.{i}", "foreground_ms": 1000}
        for i in range(501)
    ]
    res = await client.put("/api/v1/screen-time/daily", json={"days": too_many})
    assert res.status_code == 422

    lap = await client.post(
        "/api/v1/laps",
        json={
            "duration_ms": 7_200_000,
            "started_at_ms": 1_700_000_000_000,
            "relapsed_at_ms": 1_700_007_200_000,
            "platform": "Instagram",
            "triggers": ["Boredom"],
            "feeling_before": "Bored",
            "feeling_after": "Regretful",
            "source": "detected",
        },
    )
    assert lap.status_code == 201, lap.text
    assert lap.json()["lap"]["source"] == "detected"


def test_alembic_0005_upgrade_downgrade(tmp_path: Path, monkeypatch: MonkeyPatch) -> None:
    from alembic import command
    from alembic.config import Config

    backend_dir = Path(__file__).resolve().parents[1]
    db_path = tmp_path / "alembic_f1.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db_path.as_posix()}")
    get_settings.cache_clear()

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path.as_posix()}")

    command.upgrade(cfg, "head")
    command.downgrade(cfg, "0004_urge_events")
    command.upgrade(cfg, "head")
    get_settings.cache_clear()
