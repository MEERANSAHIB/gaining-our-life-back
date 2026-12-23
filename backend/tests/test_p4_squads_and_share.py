"""P4 tests: F3 Accountability squads & F11 Shareable milestone links."""

from __future__ import annotations

from pathlib import Path

from app.config import get_settings
from httpx import AsyncClient
from pytest import MonkeyPatch
from tests.conftest import register_user


async def test_squad_lifecycle_privacy_etag_nudge_and_isolation(client: AsyncClient) -> None:
    u1 = await register_user(client, "sq1@example.com", display_name="Arjun")
    h1 = {"Authorization": f"Bearer {u1['access_token']}"}
    u2 = await register_user(client, "sq2@example.com", display_name="Maya")
    h2 = {"Authorization": f"Bearer {u2['access_token']}"}
    u3 = await register_user(client, "sq3@example.com", display_name="Stranger")
    h3 = {"Authorization": f"Bearer {u3['access_token']}"}

    created = await client.post("/api/v1/squads", headers=h1, json={"name": "Morning Crew"})
    assert created.status_code == 201, created.text
    squad = created.json()
    sid = squad["id"]
    code = squad["invite_code"]
    assert len(code) == 6
    assert all(ch not in "0O1I" for ch in code)

    # Non-member gets 404 everywhere.
    assert (await client.get(f"/api/v1/squads/{sid}/status", headers=h3)).status_code == 404
    assert (await client.get(f"/api/v1/squads/{sid}/feed", headers=h3)).status_code == 404
    assert (
        await client.post(
            f"/api/v1/squads/{sid}/cheer",
            headers=h3,
            json={"to_user_id": u1["user"]["id"], "preset": "Keep going"},  # type: ignore[index]
        )
    ).status_code == 404

    # Join as u2.
    joined = await client.post("/api/v1/squads/join", headers=h2, json={"code": code})
    assert joined.status_code == 200
    assert joined.json()["member_count"] == 2

    # Default share_level is 'time': relapses_today & urges_defeated are hidden.
    st = await client.get(f"/api/v1/squads/{sid}/status", headers=h1)
    assert st.status_code == 200
    etag = st.headers["etag"]
    for member in st.json()["members"]:
        assert member["relapses_today"] is None
        assert member["urges_defeated"] is None

    # ETag 304 when unchanged.
    not_mod = await client.get(
        f"/api/v1/squads/{sid}/status",
        headers={**h1, "If-None-Match": etag},
    )
    assert not_mod.status_code == 304

    # Upgrade u2 share level to 'urges' -> reveals both fields for u2 only.
    assert (
        await client.patch(f"/api/v1/squads/{sid}/me", headers=h2, json={"share_level": "urges"})
    ).status_code == 204
    st2 = (await client.get(f"/api/v1/squads/{sid}/status", headers=h1)).json()
    by_name = {m["display_name"]: m for m in st2["members"]}
    assert by_name["Arjun"]["relapses_today"] is None
    assert by_name["Maya"]["relapses_today"] == 0
    assert by_name["Maya"]["urges_defeated"] == 0

    # Cheer preset works; invalid free text rejected.
    u2_id = str(u2["user"]["id"])  # type: ignore[index]
    assert (
        await client.post(
            f"/api/v1/squads/{sid}/cheer",
            headers=h1,
            json={"to_user_id": u2_id, "preset": "Proud of you"},
        )
    ).status_code == 204
    assert (
        await client.post(
            f"/api/v1/squads/{sid}/cheer",
            headers=h1,
            json={"to_user_id": u2_id, "preset": "random spam text"},
        )
    ).status_code == 422

    # Nudge allowed once per pair per day.
    assert (
        await client.post(f"/api/v1/squads/{sid}/nudge", headers=h1, json={"to_user_id": u2_id})
    ).status_code == 204
    assert (
        await client.post(f"/api/v1/squads/{sid}/nudge", headers=h1, json={"to_user_id": u2_id})
    ).status_code == 429

    # Rotate invite code (owner only).
    assert (await client.post(f"/api/v1/squads/{sid}/invite/rotate", headers=h2)).status_code == 403
    rot = await client.post(f"/api/v1/squads/{sid}/invite/rotate", headers=h1)
    assert rot.status_code == 200
    assert len(rot.json()["invite_code"]) == 6

    # Owner leaves -> ownership transfers to Maya, Arjun appears as Former member in feed.
    assert (await client.post(f"/api/v1/squads/{sid}/leave", headers=h1)).status_code == 204
    st_after = (await client.get(f"/api/v1/squads/{sid}/status", headers=h2)).json()
    assert len(st_after["members"]) == 1
    assert st_after["members"][0]["role"] == "owner"
    feed = (await client.get(f"/api/v1/squads/{sid}/feed", headers=h2)).json()
    assert any(ev["actor_name"] == "Former member" for ev in feed)

    # Last member leaves -> squad deleted.
    assert (await client.post(f"/api/v1/squads/{sid}/leave", headers=h2)).status_code == 204
    assert (await client.get("/api/v1/squads", headers=h2)).json() == []


async def test_share_links_snapshot_escaping_png_and_revoke(client: AsyncClient) -> None:
    await register_user(client, "share@example.com")
    lap = await client.post(
        "/api/v1/laps",
        json={
            "duration_ms": 18_000_000,
            "started_at_ms": 1_700_000_000_000,
            "relapsed_at_ms": 1_700_018_000_000,
            "platform": "Instagram",
            "triggers": ["Boredom"],
            "what_happened_before": "SUPER_SECRET_JOURNAL_NOTE",
            "feeling_before": "Bored",
            "feeling_after": "Regretful",
            "next_time_plan": "SECRET_PLAN",
        },
    )
    lap_id = lap.json()["lap"]["id"]

    created = await client.post(
        "/api/v1/share-links",
        json={"kind": "lap", "lap_id": lap_id},
    )
    assert created.status_code == 201, created.text
    token = created.json()["token"]
    assert "SUPER_SECRET_JOURNAL_NOTE" not in str(created.json()["snapshot"])
    assert "SECRET_PLAN" not in str(created.json()["snapshot"])

    page = await client.get(f"/s/{token}")
    assert page.status_code == 200
    assert "og:image" in page.text
    assert "SUPER_SECRET_JOURNAL_NOTE" not in page.text

    png = await client.get(f"/s/{token}.png")
    assert png.status_code == 200
    assert png.headers["content-type"] == "image/png"
    assert png.content.startswith(b"\x89PNG")

    # XSS escaping on custom milestone labels.
    xss = await client.post(
        "/api/v1/share-links",
        json={"kind": "milestone", "milestone_hours": 168, "label": "<script>alert(1)</script>"},
    )
    xss_page = await client.get(f"/s/{xss.json()['token']}")
    assert "<script>" not in xss_page.text
    assert "&lt;script&gt;" in xss_page.text

    # Revoke returns 410 Gone on both HTML and PNG.
    assert (await client.delete(f"/api/v1/share-links/{token}")).status_code == 204
    assert (await client.get(f"/s/{token}")).status_code == 410
    assert (await client.get(f"/s/{token}.png")).status_code == 410
    assert (await client.get("/s/nonexistent")).status_code == 404
    assert (await client.get("/s/nonexistent.png")).status_code == 404
    assert (await client.delete("/api/v1/share-links/nonexistent")).status_code == 404


async def test_squad_limits_and_owner_remove(client: AsyncClient) -> None:
    u1 = await register_user(client, "lim1@example.com", display_name="Owner")
    h1 = {"Authorization": f"Bearer {u1['access_token']}"}
    u2 = await register_user(client, "lim2@example.com", display_name="Member")
    h2 = {"Authorization": f"Bearer {u2['access_token']}"}

    s1 = (await client.post("/api/v1/squads", headers=h1, json={"name": "One"})).json()
    await client.post("/api/v1/squads", headers=h1, json={"name": "Two"})
    await client.post("/api/v1/squads", headers=h1, json={"name": "Three"})
    assert (await client.post("/api/v1/squads", headers=h1, json={"name": "Four"})).status_code == 409
    assert (
        await client.post("/api/v1/squads/join", headers=h2, json={"code": "ZZZZZZ"})
    ).status_code == 404

    sid = s1["id"]
    await client.post("/api/v1/squads/join", headers=h2, json={"code": s1["invite_code"]})
    assert (
        await client.post("/api/v1/squads/join", headers=h2, json={"code": s1["invite_code"]})
    ).status_code == 409

    u1_id = str(u1["user"]["id"])  # type: ignore[index]
    u2_id = str(u2["user"]["id"])  # type: ignore[index]
    assert (await client.delete(f"/api/v1/squads/{sid}/members/{u1_id}", headers=h2)).status_code == 403
    assert (await client.delete(f"/api/v1/squads/{sid}/members/{u1_id}", headers=h1)).status_code == 400
    assert (await client.delete(f"/api/v1/squads/{sid}/members/{u2_id}", headers=h1)).status_code == 204


async def test_squad_service_direct_and_share_png_helper(client: AsyncClient) -> None:
    import uuid

    from app.exceptions import AppError
    from app.routers import share
    from app.services import squad_service
    from pytest import raises

    assert len(squad_service.generate_invite_code()) == 6
    with raises(AppError):
        squad_service._clean_name(" ")
    assert share._render_fallback_png(16, 16).startswith(b"\x89PNG")

    s = get_settings()
    u = await register_user(client, "dir@example.com", display_name="Direct")
    uid = uuid.UUID(str(u["user"]["id"]))  # type: ignore[index]
    created = await squad_service.create_squad(uid, "Direct Squad", s)
    assert len(await squad_service.list_my_squads(uid, s)) == 1
    st, etag = await squad_service.member_status(created.id, uid, s)
    assert st.name == "Direct Squad"
    assert etag.startswith('"')
    assert len(await squad_service.list_feed(created.id, uid)) == 1
    await squad_service.update_my_membership(created.id, uid, "relapses", None)
    rot = await squad_service.rotate_invite_code(created.id, uid, s)
    assert len(rot["invite_code"]) == 6
    await squad_service.leave_squad(created.id, uid)
    assert await squad_service.list_my_squads(uid, s) == []


def test_alembic_0008_and_0009_upgrade_downgrade(tmp_path: Path, monkeypatch: MonkeyPatch) -> None:
    from alembic import command
    from alembic.config import Config

    backend_dir = Path(__file__).resolve().parents[1]
    db_path = tmp_path / "alembic_p4.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db_path.as_posix()}")
    get_settings.cache_clear()

    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path.as_posix()}")

    command.upgrade(cfg, "head")
    command.downgrade(cfg, "0007_push")
    command.upgrade(cfg, "head")
    get_settings.cache_clear()
