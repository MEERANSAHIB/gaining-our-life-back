"""Shared pytest fixtures for async FastAPI + SQLite/Postgres tests (L07)."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

os.environ["APP_ENV"] = "test"
os.environ["LLM_FAKE"] = "true"
os.environ["SECRET_KEY"] = "test-suite-secret-key-at-least-32-characters-long"
os.environ["COOKIE_SECURE"] = "false"
os.environ["MAINTENANCE_MODE"] = "normal"

from app.config import Settings, get_settings  # noqa: E402
from app.database import get_engine, reset_engine  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import Base  # noqa: E402


@pytest.fixture()
async def test_settings(tmp_path: Path) -> AsyncIterator[Settings]:
    db_file = tmp_path / "test_lifeback.db"
    os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{db_file.as_posix()}"
    get_settings.cache_clear()
    reset_engine()
    settings = get_settings()

    engine = get_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    yield settings

    await engine.dispose()
    reset_engine()
    get_settings.cache_clear()


@pytest.fixture()
async def client(test_settings: Settings) -> AsyncIterator[AsyncClient]:
    app = create_app(test_settings)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac


async def register_user(
    client: AsyncClient,
    email: str,
    password: str = "StrongPass123!",
    display_name: str = "Tester",
) -> dict[str, object]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "display_name": display_name},
    )
    assert resp.status_code == 201, resp.text
    return dict(resp.json())
