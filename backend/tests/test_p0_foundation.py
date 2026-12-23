"""P0 Foundation tests: settings, timezone bucketing, urge events, idempotency, app version, system_session."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from pathlib import Path

from app.config import get_settings
from app.database import system_session
from app.exceptions import AppError
from app.schemas.settings import SettingsPatchRequest, UserPrefs, validate_iana_timezone
from app.services import settings_service
from app.services.detox_service import infer_time_bucket
from app.services.settings_service import resolve_zoneinfo
from httpx import AsyncClient
from pytest import MonkeyPatch, raises
from sqlalchemy import create_engine, text
from tests.conftest import register_user


async def test_settings_get_patch_and_validation(client: AsyncClient) -> None:
    await register_user(client, "p0settings@example.com")

    res = await client.get("/api/v1/settings")
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["timezone"] == "Asia/Kolkata"
    assert data["auto_relapse"] == "ask"
    assert data["relapse_grace_minutes"] == 3
    assert data["quiet_hours"] == [23, 7]
    assert "com.instagram.android" in data["tracked_packages"]

    patch_res = await client.patch(
        "/api/v1/settings",
        json={
            "timezone": "America/New_York",
            "auto_relapse": "off",
            "relapse_grace_minutes": 10,
            "quiet_hours": [22, 6],
            "tracked_packages": [" com.instagram.android ", "com.instagram.android", "com.reddit.frontpage"],
        },
    )
    assert patch_res.status_code == 200, patch_res.text
    patched = patch_res.json()
    assert patched["timezone"] == "America/New_York"
    assert patched["auto_relapse"] == "off"
    assert patched["relapse_grace_minutes"] == 10
    assert patched["quiet_hours"] == [22, 6]
    assert patched["tracked_packages"] == ["com.instagram.android", "com.reddit.frontpage"]

    bad_tz = await client.patch("/api/v1/settings", json={"timezone": "Not/A_Real_Zone"})
    assert bad_tz.status_code == 422

    bad_hours = await client.patch("/api/v1/settings", json={"quiet_hours": [25, 6]})
    assert bad_hours.status_code == 422

    strict_ok = await client.patch("/api/v1/settings", json={"strict_hours": [22, 7]})
    assert strict_ok.status_code == 200
    assert strict_ok.json()["strict_hours"] == [22, 7]

    strict_bad = await client.patch("/api/v1/settings", json={"strict_hours": [24, 7]})
    assert strict_bad.status_code == 422


async def test_timezone_aware_bucket_inference_and_lap_idempotency(client: AsyncClient) -> None:
    # 15:30 UTC == 21:00 IST (Evening) == 10:30 EST/11:30 EDT (Morning)
    ts_ms = int(datetime(2026, 6, 15, 15, 30, tzinfo=UTC).timestamp() * 1000)
    assert infer_time_bucket(ts_ms, resolve_zoneinfo("Asia/Kolkata")) == "Evening"
    assert infer_time_bucket(ts_ms, resolve_zoneinfo("America/New_York")) == "Morning"

    await register_user(client, "p0tz@example.com")
    await client.patch("/api/v1/settings", json={"timezone": "Asia/Kolkata"})

    event_id = str(uuid.uuid4())
    lap_payload = {
        "duration_ms": 3_600_000,
        "started_at_ms": ts_ms - 3_600_000,
        "relapsed_at_ms": ts_ms,
        "platform": "Instagram",
        "triggers": ["Boredom"],
        "feeling_before": "Bored",
        "feeling_after": "Regretful",
        "client_event_id": event_id,
    }
    first = await client.post("/api/v1/laps", json=lap_payload)
    assert first.status_code == 201, first.text
    assert first.json()["lap"]["time_of_day_bucket"] == "Evening"
    assert first.json()["lap"]["client_event_id"] == event_id

    # Replaying the exact client_event_id returns the original lap without creating a duplicate.
    second = await client.post("/api/v1/laps", json=lap_payload)
    assert second.status_code == 201, second.text
    assert second.json()["lap"]["id"] == first.json()["lap"]["id"]

    laps = (await client.get("/api/v1/laps")).json()
    assert len(laps) == 1


async def test_urge_events_single_batch_idempotency_export_and_reset(client: AsyncClient) -> None:
    await register_user(client, "p0urge@example.com")

    # Legacy empty POST still works and inserts an urge_events row.
    r1 = await client.post("/api/v1/timer/urge-defeated")
    assert r1.status_code == 200
    assert r1.json()["urges_defeated"] == 1

    # Payload with client_event_id is idempotent.
    cid = str(uuid.uuid4())
    r2 = await client.post(
        "/api/v1/timer/urge-defeated",
        json={"source": "widget", "at_ms": 1_700_000_000_000, "client_event_id": cid},
    )
    assert r2.status_code == 200
    assert r2.json()["urges_defeated"] == 2

    r2_dup = await client.post(
        "/api/v1/timer/urge-defeated",
        json={"source": "widget", "at_ms": 1_700_000_000_000, "client_event_id": cid},
    )
    assert r2_dup.status_code == 200
    assert r2_dup.json()["urges_defeated"] == 2

    # Batch ingestion skips duplicates and only increments urges_defeated for outcome == 'defeated'.
    b_cid_1 = str(uuid.uuid4())
    b_cid_2 = str(uuid.uuid4())
    batch = await client.post(
        "/api/v1/urges/batch",
        json={
            "events": [
                {
                    "at_ms": 1_700_000_100_000,
                    "source": "blocker",
                    "outcome": "defeated",
                    "package": "com.instagram.android",
                    "client_event_id": b_cid_1,
                },
                {
                    "at_ms": 1_700_000_200_000,
                    "source": "blocker",
                    "outcome": "gave_in",
                    "package": "com.instagram.android",
                    "client_event_id": b_cid_2,
                },
                {
                    "at_ms": 1_700_000_100_000,
                    "source": "blocker",
                    "outcome": "defeated",
                    "package": "com.instagram.android",
                    "client_event_id": b_cid_1,
                },
            ]
        },
    )
    assert batch.status_code == 200, batch.text
    assert batch.json() == {
        "inserted_count": 2,
        "skipped_duplicates": 1,
        "urges_defeated": 3,
    }

    urges = await client.get("/api/v1/urges?from_ms=1700000000000&to_ms=1700000150000")
    assert urges.status_code == 200
    assert len(urges.json()) == 2

    export = await client.get("/api/v1/export/json")
    assert export.status_code == 200
    exported = export.json()
    assert len(exported["urge_events"]) == 4
    assert "timezone" in exported["settings"]

    # Account reset wipes urge_events and resets settings cleanly.
    reset = await client.delete("/api/v1/account/data")
    assert reset.status_code == 200
    assert reset.json()["urges_defeated"] == 0
    assert (await client.get("/api/v1/urges")).json() == []


async def test_app_version_endpoint(client: AsyncClient) -> None:
    res = await client.get("/api/v1/app/version")
    assert res.status_code == 200
    body = res.json()
    assert body["latest_version_code"] >= 1
    assert body["min_supported_version_code"] >= 1
    assert body["download_url"].startswith("https://")


def test_system_session_allowlist() -> None:
    # Guard rail from §2.2b: system_session must only be referenced by allow-listed modules.
    allow_list = {
        "database.py",
        "tick.py",
        "squad_service.py",
        "risk_service.py",
        "share.py",
    }
    app_root = Path(__file__).resolve().parents[1] / "app"
    offenders: list[str] = []
    for py_file in app_root.rglob("*.py"):
        if "system_session" in py_file.read_text(encoding="utf-8"):
            if py_file.name not in allow_list:
                offenders.append(str(py_file.relative_to(app_root)))
    assert not offenders, f"Unexpected system_session imports: {offenders}"


def test_alembic_0003_and_0004_upgrade_downgrade_roundtrip(
    tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    from alembic import command
    from alembic.config import Config

    backend_dir = Path(__file__).resolve().parents[1]
    db_path = tmp_path / "alembic_p0.db"
    db_url = f"sqlite:///{db_path.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db_path.as_posix()}")
    get_settings.cache_clear()

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    # Migrate to 0002, insert a UTC-bucketed lap at 15:30 UTC (21:00 IST), upgrade to head.
    command.upgrade(cfg, "0002_security_rls")
    engine = create_engine(db_url)
    ts_ms = int(datetime(2026, 6, 15, 15, 30, tzinfo=UTC).timestamp() * 1000)
    uid = uuid.uuid4().hex
    lid = uuid.uuid4().hex
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO users (id, email, display_name, plan, role, theme_mode) "
                "VALUES (:id, 'mig@example.com', 'Mig', 'free', 'user', 'auto')"
            ),
            {"id": uid},
        )
        conn.execute(
            text(
                "INSERT INTO detox_laps (id, user_id, duration_ms, hours_avoided, started_at_ms, "
                "relapsed_at_ms, time_of_day_bucket, platform, triggers, what_happened_before, "
                "feeling_before, feeling_before_note, feeling_after, feeling_after_note, "
                "relapse_duration, next_time_plan) "
                "VALUES (:id, :uid, 3600000, 1.0, :s, :r, 'Afternoon', 'Instagram', '[]', '', "
                "'Bored', '', 'Regretful', '', '', '')"
            ),
            {"id": lid, "uid": uid, "s": ts_ms - 3_600_000, "r": ts_ms},
        )

    command.upgrade(cfg, "head")
    with engine.connect() as conn:
        bucket = conn.execute(
            text("SELECT time_of_day_bucket FROM detox_laps WHERE id = :id"), {"id": lid}
        ).scalar_one()
        tz = conn.execute(
            text("SELECT timezone FROM users WHERE id = :id"), {"id": uid}
        ).scalar_one()
    assert bucket == "Evening"
    assert tz == "Asia/Kolkata"

    command.downgrade(cfg, "0002_security_rls")
    engine.dispose()
    get_settings.cache_clear()

    # Exercise resolve_zoneinfo fallbacks as well.
    assert str(resolve_zoneinfo(None)) == "Asia/Kolkata"
    assert str(resolve_zoneinfo("Invalid/Zone")) == "Asia/Kolkata"


async def test_settings_service_and_system_session_edges(client: AsyncClient) -> None:
    _ = client  # ensure fresh DB initialized via fixture
    assert validate_iana_timezone("  UTC ") == "UTC"
    with raises(ValueError):
        validate_iana_timezone(" ")
    with raises(ValueError):
        UserPrefs(quiet_hours=(24, 6))

    async with system_session() as db:
        tz = await settings_service.get_user_timezone(db, uuid.uuid4())
        assert str(tz) == "Asia/Kolkata"
        with raises(AppError) as exc_info:
            await settings_service.get_or_create_settings(db, uuid.uuid4())
        assert exc_info.value.status_code == 404

    with raises(RuntimeError, match="boom"):
        async with system_session():
            raise RuntimeError("boom")

    reg = await register_user(client, "p0edges@example.com")
    user_id = uuid.UUID(str(reg["user"]["id"]))  # type: ignore[index]
    async with system_session() as db:
        patched = await settings_service.update_settings(
            db, user_id, SettingsPatchRequest(quiet_hours=(21, 5), timezone="UTC")
        )
        assert patched.timezone == "UTC"
        assert patched.quiet_hours == (21, 5)
        tz_after = await settings_service.get_user_timezone(db, user_id)
        assert str(tz_after) == "UTC"
