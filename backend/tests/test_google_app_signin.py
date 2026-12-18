"""Google sign-in for the Android app: Custom Tab callback -> deep link -> PKCE-bound exchange."""

from __future__ import annotations

import base64
import hashlib
import re
import secrets
from collections.abc import Iterator
from contextlib import contextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from app.auth.security import create_app_handoff_code, pkce_challenge_from_verifier
from app.config import Settings
from app.main import create_app
from httpx import ASGITransport, AsyncClient


def _pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(32)  # 43 chars, RFC 7636 alphabet
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


@contextmanager
def _fake_google(email: str = "app-user@example.com", sub: str = "g-sub-app") -> Iterator[None]:
    tok_resp = httpx.Response(200, json={"access_token": "google-acc-tok"})
    info_resp = httpx.Response(200, json={"sub": sub, "email": email, "name": "App User"})
    fake_http = MagicMock()
    fake_http.post = AsyncMock(return_value=tok_resp)
    fake_http.get = AsyncMock(return_value=info_resp)
    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=fake_http)
    cm.__aexit__ = AsyncMock(return_value=None)
    with patch("app.services.auth_service.httpx.AsyncClient", return_value=cm):
        yield


def _oauth_app(test_settings: Settings):  # type: ignore[no-untyped-def]
    return create_app(
        test_settings.model_copy(
            update={"google_client_id": "test-client-id", "google_client_secret": "test-client-secret"}
        )
    )


def test_pkce_challenge_matches_rfc7636_example() -> None:
    # RFC 7636 Appendix B test vector.
    verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
    assert pkce_challenge_from_verifier(verifier) == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"


async def test_android_flow_hands_off_code_and_exchange_signs_in(test_settings: Settings) -> None:
    verifier, challenge = _pkce_pair()
    async with AsyncClient(
        transport=ASGITransport(app=_oauth_app(test_settings)), base_url="http://testserver"
    ) as ac:
        start = await ac.get(
            f"/api/v1/auth/google?platform=android&challenge={challenge}", follow_redirects=False
        )
        assert start.status_code == 302
        assert start.headers["location"].startswith("https://accounts.google.com/")
        state = ac.cookies.get("lifeback_oauth_state")
        assert state and ac.cookies.get("lifeback_oauth_app") == challenge

        with _fake_google():
            cb = await ac.get(f"/api/v1/auth/google/callback?code=authcode123&state={state}")
        # The app flow returns a page that deep-links back; no session cookies in the Custom Tab.
        assert cb.status_code == 200
        assert "text/html" in cb.headers["content-type"]
        assert "lifeback_refresh" not in cb.headers.get("set-cookie", "")
        match = re.search(r'com\.gainingourlifeback\.app://auth/google\?code=([A-Za-z0-9._-]+)', cb.text)
        assert match, cb.text
        handoff = match.group(1)

        wrong = await ac.post(
            "/api/v1/auth/google/app-exchange",
            json={"code": handoff, "verifier": secrets.token_urlsafe(32)},
        )
        assert wrong.status_code == 401

        ok = await ac.post(
            "/api/v1/auth/google/app-exchange", json={"code": handoff, "verifier": verifier}
        )
        assert ok.status_code == 200, ok.text
        body = ok.json()
        assert body["user"]["email"] == "app-user@example.com"
        assert body["access_token"]

        me = await ac.get(
            "/api/v1/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"}
        )
        assert me.status_code == 200
        assert me.json()["email"] == "app-user@example.com"


async def test_android_flow_errors_return_to_app_not_json(test_settings: Settings) -> None:
    _, challenge = _pkce_pair()
    async with AsyncClient(
        transport=ASGITransport(app=_oauth_app(test_settings)), base_url="http://testserver"
    ) as ac:
        await ac.get(f"/api/v1/auth/google?platform=android&challenge={challenge}", follow_redirects=False)
        cancelled = await ac.get("/api/v1/auth/google/callback?error=access_denied")
        assert cancelled.status_code == 200
        assert "com.gainingourlifeback.app://auth/google?error=google_cancelled" in cancelled.text

    async with AsyncClient(
        transport=ASGITransport(app=_oauth_app(test_settings)), base_url="http://testserver"
    ) as ac:
        missing = await ac.get("/api/v1/auth/google?platform=android", follow_redirects=False)
        assert missing.status_code == 400
        bad = await ac.get("/api/v1/auth/google?platform=android&challenge=short", follow_redirects=False)
        assert bad.status_code == 422


async def test_browser_flow_cancel_redirects_to_site(test_settings: Settings) -> None:
    async with AsyncClient(
        transport=ASGITransport(app=_oauth_app(test_settings)), base_url="http://testserver"
    ) as ac:
        await ac.get("/api/v1/auth/google", follow_redirects=False)
        assert ac.cookies.get("lifeback_oauth_app") is None
        cancelled = await ac.get(
            "/api/v1/auth/google/callback?error=access_denied", follow_redirects=False
        )
        assert cancelled.status_code == 302
        assert cancelled.headers["location"].endswith("/?auth_error=google_cancelled")


async def test_exchange_rejects_expired_or_foreign_codes(test_settings: Settings) -> None:
    import uuid

    verifier, challenge = _pkce_pair()
    async with AsyncClient(
        transport=ASGITransport(app=_oauth_app(test_settings)), base_url="http://testserver"
    ) as ac:
        unknown_user = create_app_handoff_code(uuid.uuid4(), challenge, test_settings)
        resp = await ac.post(
            "/api/v1/auth/google/app-exchange", json={"code": unknown_user, "verifier": verifier}
        )
        assert resp.status_code == 401

        forged = create_app_handoff_code(
            uuid.uuid4(),
            challenge,
            test_settings.model_copy(update={"secret_key": "another-secret-key-of-at-least-32-chars!!"}),
        )
        resp = await ac.post(
            "/api/v1/auth/google/app-exchange", json={"code": forged, "verifier": verifier}
        )
        assert resp.status_code == 401
