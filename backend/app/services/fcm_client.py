"""Firebase Cloud Messaging (FCM) HTTP v1 sender with 55-minute OAuth token cache (F4)."""

from __future__ import annotations

import json
import time
from typing import Any, Literal

import httpx
import jwt
import structlog

from app.config import Settings

logger = structlog.get_logger(__name__)

SendStatus = Literal["sent", "unregistered", "error", "skipped"]

_token_cache: dict[str, tuple[str, float]] = {}


def clear_token_cache() -> None:
    _token_cache.clear()


async def _get_access_token(
    sa: dict[str, Any],
    http_client: httpx.AsyncClient,
) -> str:
    client_email = str(sa["client_email"])
    now = time.time()
    cached = _token_cache.get(client_email)
    if cached is not None and cached[1] > now:
        return cached[0]

    assertion = jwt.encode(
        {
            "iss": client_email,
            "scope": "https://www.googleapis.com/auth/firebase.messaging",
            "aud": "https://oauth2.googleapis.com/token",
            "iat": int(now),
            "exp": int(now) + 3600,
        },
        str(sa["private_key"]),
        algorithm="RS256",
    )
    resp = await http_client.post(
        "https://oauth2.googleapis.com/token",
        data={
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": assertion,
        },
    )
    resp.raise_for_status()
    access_token = str(resp.json()["access_token"])
    _token_cache[client_email] = (access_token, now + 55 * 60)
    return access_token


async def send_fcm_message(
    *,
    settings: Settings,
    token: str,
    title: str,
    body: str,
    data: dict[str, str] | None = None,
    high_priority: bool = False,
    transport: httpx.AsyncBaseTransport | None = None,
) -> SendStatus:
    """Send one FCM HTTP v1 notification; returns 'unregistered' for dead tokens (404 / UNREGISTERED)."""
    raw_sa = settings.fcm_service_account_json.strip()
    if not raw_sa:
        return "skipped"

    try:
        sa: dict[str, Any] = json.loads(raw_sa)
        project_id = str(sa["project_id"])
    except (ValueError, KeyError) as exc:
        logger.warning("fcm_service_account_invalid", error=str(exc))
        return "error"

    url = f"https://fcm.googleapis.com/v1/projects/{project_id}/messages:send"
    message_payload: dict[str, Any] = {
        "message": {
            "token": token,
            "notification": {"title": title, "body": body},
            "data": data or {},
            "android": {"priority": "HIGH" if high_priority else "NORMAL"},
        }
    }

    try:
        async with httpx.AsyncClient(timeout=10.0, transport=transport) as http_client:
            access_token = await _get_access_token(sa, http_client)
            resp = await http_client.post(
                url,
                json=message_payload,
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if resp.status_code == 200:
                return "sent"
            if resp.status_code == 404 or "UNREGISTERED" in resp.text:
                return "unregistered"
            logger.warning("fcm_send_failed", status=resp.status_code)
            return "error"
    except Exception as exc:
        logger.warning("fcm_send_exception", error=str(exc))
        return "error"
