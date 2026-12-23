"""P6 tests: F10 E2EE key endpoints, F8 shared timer reducer vectors, sync push/pull, migrations."""

from __future__ import annotations

import json
import uuid
from pathlib import Path

from app.config import get_settings
from app.services.timer_reducer import fold_timer_events
from httpx import AsyncClient
from pytest import MonkeyPatch
from tests.conftest import register_user


def test_shared_timer_vectors_match_python_reducer() -> None:
    vectors_path = Path(__file__).resolve().parents[2] / "shared" / "timer_vectors.json"
    data = json.loads(vectors_path.read_text(encoding="utf-8"))
    for vec in data["vectors"]:
        got = fold_timer_events(vec["events"]).to_dict()
        assert got == vec["expected"], f"Vector failed: {vec['name']} -> {got}"


async def test_e2ee_journal_keys_put_get_rotate_and_isolation(client: AsyncClient) -> None:
    u1 = await register_user(client, "k1@example.com")
    h1 = {"Authorization": f"Bearer {u1['access_token']}"}
    u2 = await register_user(client, "k2@example.com")
    h2 = {"Authorization": f"Bearer {u2['access_token']}"}

    assert (await client.get("/api/v1/keys/journal", headers=h1)).status_code == 404

    payload = {
        "wrapped_dek": "v1.iv1234567890.ct1234567890",
        "salt": "salt12345678901234",
        "kdf": "PBKDF2-SHA256",
        "kdf_params": {"iterations": 600000},
        "recovery_wrapped_dek": "v1.riv123456789.rct123456789",
        "check_blob": "v1.civ123456789.cct123456789",
    }
    created = await client.put("/api/v1/keys/journal", headers=h1, json=payload)
    assert created.status_code == 200
    assert created.json()["rotated_at"] is None

    # Rotation sets rotated_at while keeping salt/key under owner only.
    rotated = await client.put(
        "/api/v1/keys/journal",
        headers=h1,
        json={**payload, "wrapped_dek": "v1.newiv1234567.newct1234567"},
    )
    assert rotated.status_code == 200
    assert rotated.json()["rotated_at"] is not None
    assert rotated.json()["wrapped_dek"] == "v1.newiv1234567.newct1234567"

    # Cross-user isolation.
    assert (await client.get("/api/v1/keys/journal", headers=h2)).status_code == 404


async def test_sync_push_idempotency_and_pull(client: AsyncClient) -> None:
    await register_user(client, "sync@example.com")
    e1 = str(uuid.uuid4())
    e2 = str(uuid.uuid4())
    e3 = str(uuid.uuid4())

    batch = {
        "timer_events": [
            {"id": e1, "kind": "start", "at_ms": 1_700_000_000_000, "device_id": "phone"},
            {"id": e2, "kind": "pause", "at_ms": 1_700_000_010_000, "device_id": "phone"},
            {"id": e3, "kind": "start", "at_ms": 1_700_000_020_000, "device_id": "web"},
        ]
    }
    first = await client.post("/api/v1/sync/push", json=batch)
    assert first.status_code == 200, first.text
    assert first.json()["inserted_count"] == 3
    assert first.json()["skipped_duplicates"] == 0
    assert first.json()["timer"] == {
        "is_running": True,
        "current_lap_start_ms": 1_700_000_020_000,
        "accumulated_ms": 10_000,
        "streak_initial_start_ms": 1_700_000_000_000,
    }

    # Replay is completely idempotent.
    second = await client.post("/api/v1/sync/push", json=batch)
    assert second.status_code == 200
    assert second.json()["inserted_count"] == 0
    assert second.json()["skipped_duplicates"] == 3

    pulled = await client.get("/api/v1/sync/pull?since_ms=1700000005000")
    assert pulled.status_code == 200
    assert len(pulled.json()["timer_events"]) == 2
    assert pulled.json()["server_time_ms"] > 0


def test_alembic_0013_and_0014_upgrade_downgrade(tmp_path: Path, monkeypatch: MonkeyPatch) -> None:
    from alembic import command
    from alembic.config import Config

    backend_dir = Path(__file__).resolve().parents[1]
    db_path = tmp_path / "alembic_p6.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db_path.as_posix()}")
    get_settings.cache_clear()

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path.as_posix()}")

    command.upgrade(cfg, "head")
    command.downgrade(cfg, "0012_coach_memory")
    command.upgrade(cfg, "head")
    get_settings.cache_clear()
