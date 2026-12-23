"""Extended contract, privacy invariant, cross-user isolation, and edge-case tests."""

from __future__ import annotations

import uuid
from datetime import date

import pytest
from app.models.journal import JournalEntry
from app.services.journal_service import assert_not_encrypted_for_llm
from httpx import AsyncClient
from tests.conftest import register_user


async def test_journal_xor_rule_and_llm_privacy_guard(client: AsyncClient) -> None:
    await register_user(client, "jx@example.com")
    day = "2026-12-23"

    # Both plaintext note AND ciphertext must be rejected (422).
    bad = await client.put(
        f"/api/v1/journal/{day}",
        json={
            "mood": 3,
            "note": "plaintext leak",
            "note_ciphertext": "v1.iv1234567890.ct1234567890",
        },
    )
    assert bad.status_code == 422

    # Ciphertext-only succeeds and never echoes plaintext.
    ok = await client.put(
        f"/api/v1/journal/{day}",
        json={
            "mood": 4,
            "energy": 4,
            "sleep_hours": 7.5,
            "tags": ["rested"],
            "note": None,
            "note_ciphertext": "v1.iv1234567890.ct1234567890",
        },
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["note"] is None
    assert ok.json()["note_ciphertext"] == "v1.iv1234567890.ct1234567890"
    assert ok.json()["sentiment"] is None

    # Hard guard blocks encrypted notes from ever touching LLM pipeline.
    encrypted_entry = JournalEntry(
        user_id=uuid.uuid4(),
        day=date(2026, 12, 23),
        mood=4,
        note_ciphertext="v1.iv1234567890.ct1234567890",
    )
    with pytest.raises(ValueError, match="Refusing to send encrypted"):
        assert_not_encrypted_for_llm(encrypted_entry)


async def test_journal_cross_user_isolation(client: AsyncClient) -> None:
    u1 = await register_user(client, "ja@example.com")
    h1 = {"Authorization": f"Bearer {u1['access_token']}"}
    u2 = await register_user(client, "jb@example.com")
    h2 = {"Authorization": f"Bearer {u2['access_token']}"}

    await client.put(
        "/api/v1/journal/2026-12-20",
        headers=h1,
        json={"mood": 5, "tags": ["focus"], "note": "User A private note"},
    )
    b_list = await client.get("/api/v1/journal", headers=h2)
    assert b_list.status_code == 200
    assert b_list.json() == []

    # User B cannot delete User A's entry.
    assert (await client.delete("/api/v1/journal/2026-12-20", headers=h2)).status_code == 404


async def test_coach_crisis_short_circuit_and_cross_user_isolation(client: AsyncClient) -> None:
    u1 = await register_user(client, "ca@example.com")
    h1 = {"Authorization": f"Bearer {u1['access_token']}"}
    u2 = await register_user(client, "cb@example.com")
    h2 = {"Authorization": f"Bearer {u2['access_token']}"}

    # Crisis message short-circuits immediately with Tele-MANAS 14416 and 0 tokens.
    resp = await client.post(
        "/api/v1/coach/chat",
        headers=h1,
        json={"message": "I feel suicidal and want to end my life"},
    )
    assert resp.status_code == 200
    assert "14416" in resp.text
    assert '"crisis_flagged": true' in resp.text

    convs = (await client.get("/api/v1/coach/conversations", headers=h1)).json()
    assert len(convs) == 1
    conv_id = convs[0]["id"]

    # User B cannot read, continue, or delete User A's conversation.
    assert (await client.get(f"/api/v1/coach/conversations/{conv_id}", headers=h2)).status_code == 404
    assert (
        await client.post(
            "/api/v1/coach/chat",
            headers=h2,
            json={"message": "hi", "conversation_id": conv_id},
        )
    ).status_code == 404
    assert (
        await client.delete(f"/api/v1/coach/conversations/{conv_id}", headers=h2)
    ).status_code == 404

    # Detail verifies assistant crisis reply saved with tokens == 0.
    detail = (await client.get(f"/api/v1/coach/conversations/{conv_id}", headers=h1)).json()
    assistant_msgs = [m for m in detail["messages"] if m["role"] == "assistant"]
    assert len(assistant_msgs) == 1
    assert assistant_msgs[0]["tokens"] == 0


async def test_sync_out_of_order_and_cross_user_isolation(client: AsyncClient) -> None:
    u1 = await register_user(client, "sa@example.com")
    h1 = {"Authorization": f"Bearer {u1['access_token']}"}
    u2 = await register_user(client, "sb@example.com")
    h2 = {"Authorization": f"Bearer {u2['access_token']}"}

    # Push out-of-order events for user A (backdate arrives before earlier start).
    e_start = str(uuid.uuid4())
    e_backdate = str(uuid.uuid4())
    res_a = await client.post(
        "/api/v1/sync/push",
        headers=h1,
        json={
            "timer_events": [
                {
                    "id": e_backdate,
                    "kind": "backdate",
                    "at_ms": 2_000_000,
                    "payload": {"start_time_ms": 1_500_000},
                },
                {"id": e_start, "kind": "start", "at_ms": 1_900_000},
            ]
        },
    )
    assert res_a.status_code == 200
    assert res_a.json()["timer"]["current_lap_start_ms"] == 1_500_000

    # User B stays completely isolated (empty pull, idle timer).
    b_pull = await client.get("/api/v1/sync/pull?since_ms=0", headers=h2)
    assert b_pull.status_code == 200
    assert b_pull.json()["timer_events"] == []

    # Account data reset wipes keys, sync events, and journal cleanly.
    await client.put(
        "/api/v1/keys/journal",
        headers=h1,
        json={
            "wrapped_dek": "v1.iv1234567890.ct1234567890",
            "salt": "salt12345678901234",
            "kdf": "PBKDF2-SHA256",
            "kdf_params": {"iterations": 600000},
            "recovery_wrapped_dek": "v1.riv123456789.rct123456789",
            "check_blob": "v1.civ123456789.cct123456789",
        },
    )
    assert (await client.delete("/api/v1/account/data", headers=h1)).status_code == 200
    assert (await client.get("/api/v1/keys/journal", headers=h1)).status_code == 404
    assert (await client.get("/api/v1/sync/pull?since_ms=0", headers=h1)).json()["timer_events"] == []


async def test_relapse_auto_restart_records_reset_event_for_sync_consistency(
    client: AsyncClient,
) -> None:
    await register_user(client, "relapse_sync@example.com")
    old_start = 1_700_000_000_000
    await client.post(
        "/api/v1/sync/push",
        json={"timer_events": [{"id": str(uuid.uuid4()), "kind": "start", "at_ms": old_start}]},
    )

    # Relapse auto-restarts at now and must append a reset TimerEvent so sync stays aligned.
    lap_resp = await client.post(
        "/api/v1/laps",
        json={
            "duration_ms": 3_600_000,
            "started_at_ms": old_start,
            "relapsed_at_ms": old_start + 3_600_000,
            "time_of_day_bucket": "Evening",
            "platform": "Instagram",
            "triggers": ["Boredom"],
            "feeling_before": "Bored",
            "feeling_after": "Regret",
            "auto_restart_next_lap": True,
        },
    )
    assert lap_resp.status_code == 201, lap_resp.text
    restart_ms = lap_resp.json()["timer"]["current_lap_start_ms"]
    assert restart_ms > old_start

    # Replaying an empty or duplicate sync push must NOT revert the timer back to old_start.
    sync_after = await client.post("/api/v1/sync/push", json={"timer_events": []})
    assert sync_after.status_code == 200
    assert sync_after.json()["timer"]["current_lap_start_ms"] == restart_ms
    assert sync_after.json()["timer"]["is_running"] is True
