"""P5 tests: F7 Mood journal + Spearman, F5 Weekly risk hazard, F6 Coach memory + SSE streaming."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from app.config import get_settings
from app.models.journal import JournalEntry
from app.services import journal_service, memory_service, risk_service
from httpx import AsyncClient
from pytest import MonkeyPatch, raises
from tests.conftest import register_user


def test_spearman_and_crisis_and_risk_hazard_pure() -> None:
    assert journal_service.spearman_rho([1, 2, 3, 4, 5], [10, 20, 30, 40, 50]) == 1.0
    assert journal_service.spearman_rho([1, 2, 3, 4, 5], [50, 40, 30, 20, 10]) == -1.0
    assert journal_service.spearman_rho([1, 1, 1], [2, 3, 4]) is None
    assert journal_service.detect_crisis_text("I want to hurt myself tonight") is True
    assert journal_service.detect_crisis_text("Just bored after dinner") is False

    # Encrypted journal guard.
    enc_entry = JournalEntry(
        user_id=uuid.uuid4(),
        day=date.today(),
        mood=3,
        note_ciphertext="v1.iv.ct",
    )
    with raises(ValueError, match="encrypted"):
        journal_service.assert_not_encrypted_for_llm(enc_entry)

    # Cold start under 5 laps.
    _, _, cold_metrics = risk_service.compute_weekly_hazard(
        laps=[(1_000, 10_000)], urges_ms=[], tz_name="UTC"
    )
    assert cold_metrics["cold_start"] is True

    # Synthetic user always relapsing Sunday 21:00 UTC -> Sunday 21:00-22:00 ranked #1.
    # 2026-06-14 is a Sunday (weekday=6).
    sun_21 = datetime(2026, 6, 14, 21, 0, tzinfo=UTC)
    laps = []
    for week in range(6):
        end_dt = sun_21 - timedelta(days=7 * week)
        start_dt = end_dt - timedelta(hours=12)
        laps.append((int(start_dt.timestamp() * 1000), int(end_dt.timestamp() * 1000)))
    _, top_windows, metrics = risk_service.compute_weekly_hazard(
        laps=laps, urges_ms=[], tz_name="UTC"
    )
    assert metrics["cold_start"] is False
    assert "Sun 21:00" in str(top_windows[0]["label"])


async def test_journal_crud_xor_insights_and_risk_endpoint(client: AsyncClient) -> None:
    await register_user(client, "p5j@example.com")
    today = date.today()

    # Reject note AND note_ciphertext together.
    bad = await client.put(
        f"/api/v1/journal/{today.isoformat()}",
        json={"mood": 3, "note": "plain", "note_ciphertext": "v1.a.b"},
    )
    assert bad.status_code == 422

    # Valid plaintext check-in.
    ok = await client.put(
        f"/api/v1/journal/{today.isoformat()}",
        json={"mood": 4, "energy": 3, "sleep_hours": 7.5, "tags": ["work"], "note": "Felt calm."},
    )
    assert ok.status_code == 200
    assert ok.json()["mood"] == 4
    assert ok.json()["crisis_detected"] is False

    # Under n=14 -> no correlation insights returned.
    insights = await client.get("/api/v1/journal/insights")
    assert insights.status_code == 200
    assert insights.json()["insights"] == []

    # List and delete entry.
    listed = (await client.get("/api/v1/journal")).json()
    assert len(listed) == 1
    assert (await client.delete(f"/api/v1/journal/{today.isoformat()}")).status_code == 204
    assert (await client.delete(f"/api/v1/journal/{today.isoformat()}")).status_code == 404

    # Risk endpoint returns cold-start cleanly.
    risk = await client.get("/api/v1/insights/risk")
    assert risk.status_code == 200
    assert risk.json()["metrics"]["cold_start"] is True


async def test_coach_memory_ranking_sse_chat_and_crisis(client: AsyncClient) -> None:
    u = await register_user(client, "p5coach@example.com")
    uid = uuid.UUID(str(u["user"]["id"]))  # type: ignore[index]

    from app.database import get_session_factory

    factory = get_session_factory()
    async with factory() as db:
        m_walk = await memory_service.add_memory(
            db,
            user_id=uid,
            source_type="lap",
            text="Taking a short walk outside after dinner stopped the evening scrolling urge.",
        )
        await memory_service.add_memory(
            db,
            user_id=uid,
            source_type="journal",
            text="Slept 8 hours and worked on a Python backend project.",
        )
        ranked = await memory_service.search_memories(
            db, uid, "evening dinner walk scrolling urge", top_k=2
        )
        assert ranked[0].id == m_walk.id

    # SSE chat returns delta + done events.
    chat = await client.post("/api/v1/coach/chat", json={"message": "How do I beat dinner urges?"})
    assert chat.status_code == 200
    assert "text/event-stream" in chat.headers["content-type"]
    assert "event: delta" in chat.text
    assert "event: done" in chat.text

    convs = (await client.get("/api/v1/coach/conversations")).json()
    assert len(convs) == 1
    conv_id = convs[0]["id"]
    detail = await client.get(f"/api/v1/coach/conversations/{conv_id}")
    assert detail.status_code == 200
    assert len(detail.json()["messages"]) == 2

    # Crisis message short-circuits LLM and surfaces Tele-MANAS 14416.
    crisis = await client.post("/api/v1/coach/chat", json={"message": "I want to end my life"})
    assert crisis.status_code == 200
    assert "14416" in crisis.text

    # Memory list / delete single / clear all.
    mems = (await client.get("/api/v1/coach/memories")).json()
    assert len(mems) == 2
    assert (await client.delete(f"/api/v1/coach/memories/{mems[0]['id']}")).status_code == 204
    assert (await client.delete("/api/v1/coach/memories")).status_code == 204
    assert (await client.get("/api/v1/coach/memories")).json() == []
    assert (await client.delete(f"/api/v1/coach/conversations/{conv_id}")).status_code == 204


def test_alembic_0010_to_0012_upgrade_downgrade(tmp_path: Path, monkeypatch: MonkeyPatch) -> None:
    from alembic import command
    from alembic.config import Config

    backend_dir = Path(__file__).resolve().parents[1]
    db_path = tmp_path / "alembic_p5.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db_path.as_posix()}")
    get_settings.cache_clear()

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path.as_posix()}")

    command.upgrade(cfg, "head")
    command.downgrade(cfg, "0009_share_links")
    command.upgrade(cfg, "head")
    get_settings.cache_clear()
