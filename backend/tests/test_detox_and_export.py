"""Detox timer, relapse logging, analytics, CSV formula safety, JSON import, and reset tests."""

from __future__ import annotations

import time

from httpx import AsyncClient
from tests.conftest import register_user


async def test_timer_lifecycle_relapse_and_analytics(client: AsyncClient) -> None:
    user = await register_user(client, "timer@example.com")
    headers = {"Authorization": f"Bearer {user['access_token']}"}

    # Start lap
    start = await client.post("/api/v1/timer/start", headers=headers)
    assert start.status_code == 200
    assert start.json()["is_running"] is True

    # Reject future backdate
    future_ms = int(time.time() * 1000) + 3_600_000
    bad_backdate = await client.post(
        "/api/v1/timer/backdate", headers=headers, json={"start_time_ms": future_ms}
    )
    assert bad_backdate.status_code == 422

    # Valid past backdate
    past_ms = int(time.time() * 1000) - 7_200_000
    good_backdate = await client.post(
        "/api/v1/timer/backdate", headers=headers, json={"start_time_ms": past_ms}
    )
    assert good_backdate.status_code == 200
    assert good_backdate.json()["streak_initial_start_ms"] == past_ms

    # Urge defeated increments counter
    urge = await client.post("/api/v1/timer/urge-defeated", headers=headers)
    assert urge.status_code == 200
    assert urge.json()["urges_defeated"] == 1

    # Log relapse without auto-restart
    now_ms = int(time.time() * 1000)
    lap_resp = await client.post(
        "/api/v1/laps",
        headers=headers,
        json={
            "duration_ms": 7_200_000,
            "started_at_ms": past_ms,
            "relapsed_at_ms": now_ms,
            "time_of_day_bucket": "Late Night",
            "platform": "Instagram",
            "triggers": ["Boredom"],
            "what_happened_before": "=CMD|'/C calc'!A0 formula test",
            "feeling_before": "Bored",
            "feeling_after": "Regretful",
            "next_time_plan": "Leave phone outside bedroom",
            "auto_restart_next_lap": False,
        },
    )
    assert lap_resp.status_code == 201
    assert lap_resp.json()["timer"]["is_running"] is False

    # Analytics summary
    summary = await client.get("/api/v1/analytics/summary", headers=headers)
    assert summary.status_code == 200
    body = summary.json()
    assert body["total_relapses"] == 1
    assert body["urges_defeated"] == 1
    assert body["negative_after_pct"] == 100
    assert body["peak_bucket"]["key"] == "Late Night"

    # CSV export neutralizes formula injection prefix
    csv_resp = await client.get("/api/v1/export/csv", headers=headers)
    assert csv_resp.status_code == 200
    assert "'=CMD" in csv_resp.text


async def test_legacy_firebase_import_dedup_demo_and_account_reset(client: AsyncClient) -> None:
    user = await register_user(client, "import@example.com")
    headers = {"Authorization": f"Bearer {user['access_token']}"}

    # Demo loader adds 3 laps
    demo = await client.post("/api/v1/laps/demo", headers=headers)
    assert demo.status_code == 200
    assert demo.json()["imported_count"] == 3

    # Legacy backup JSON import deduplicates matching timestamps
    imp = await client.post(
        "/api/v1/laps/import",
        headers=headers,
        json={
            "laps": [
                {
                    "durationMs": 5_000_000,
                    "startedAtMs": 1700000000000,
                    "relapsedAtMs": 1700005000000,
                    "timeOfDayBucket": "Evening",
                    "platform": "Reddit",
                    "triggers": ["Stress / Overwhelmed"],
                    "feelingBefore": "Stressed",
                    "feelingAfter": "Drained",
                }
            ],
            "urgesDefeated": 4,
        },
    )
    assert imp.status_code == 200
    assert imp.json()["imported_count"] == 1

    imp_dup = await client.post(
        "/api/v1/laps/import",
        headers=headers,
        json={"laps": [{"relapsedAtMs": 1700005000000, "durationMs": 5_000_000}]},
    )
    assert imp_dup.status_code == 200
    assert imp_dup.json()["imported_count"] == 0
    assert imp_dup.json()["skipped_duplicates"] == 1

    # Search filter
    filtered = await client.get("/api/v1/laps?q=Reddit&bucket=Evening", headers=headers)
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1

    # Export JSON
    exp_json = await client.get("/api/v1/export/json", headers=headers)
    assert exp_json.status_code == 200
    assert len(exp_json.json()["laps"]) == 4

    # Reset all data clears everything cleanly
    reset = await client.delete("/api/v1/account/data", headers=headers)
    assert reset.status_code == 200
    assert reset.json()["is_running"] is False
    assert reset.json()["urges_defeated"] == 0
    assert (await client.get("/api/v1/laps", headers=headers)).json() == []
