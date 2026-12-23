"""Authentication router (register, login, refresh, logout, Google OAuth, profile) (L04)."""

from __future__ import annotations

import html
import json
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response, status
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import create_app_handoff_code
from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.exceptions import AppError
from app.limits.service import enforce_rate_limit, get_client_ip
from app.models.user import User
from app.schemas.auth import (
    AppHandoffExchangeRequest,
    AuthTokenResponse,
    LoginRequest,
    RegisterRequest,
    UpdateProfileRequest,
    UserProfileOut,
)
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


OAUTH_STATE_COOKIE = "lifeback_oauth_state"
OAUTH_APP_COOKIE = "lifeback_oauth_app"
OAUTH_COOKIE_PATH = "/api/v1/auth"
# Deep link handled by the Android app (frontend/android AndroidManifest.xml intent-filter).
APP_AUTH_RETURN_URL = "com.gainingourlifeback.app://auth/google"
# RFC 7636 S256 challenge: 32 sha256 bytes, base64url without padding.
PKCE_CHALLENGE_PATTERN = r"^[A-Za-z0-9_-]{43}$"


def _set_oauth_cookie(response: Response, key: str, value: str, settings: Settings) -> None:
    response.set_cookie(
        key=key,
        value=value,
        httponly=True,
        secure=settings.effective_cookie_secure,
        samesite="lax",
        max_age=600,
        path=OAUTH_COOKIE_PATH,
    )


def _app_return_page(deep_link: str) -> HTMLResponse:
    """Hand control back to the Android app from the Chrome Custom Tab.

    Tries the deep link immediately and keeps a button as a fallback in case the browser
    wants a user gesture before leaving for an app.
    """
    href = html.escape(deep_link, quote=True)
    js_url = json.dumps(deep_link)
    body = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Returning to Gaining Our Life Back</title>
<style>
body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:#0B0F20;color:#E6E9F4;font:16px/1.5 system-ui,sans-serif;text-align:center}}
a{{display:inline-block;margin-top:16px;padding:12px 22px;border-radius:999px;
background:#F2BE4A;color:#231800;font-weight:700;text-decoration:none}}
</style></head>
<body><main><p>Signing you in to the app&hellip;</p>
<a href="{href}">Return to the app</a></main>
<script>window.location.replace({js_url});</script>
</body></html>"""
    return HTMLResponse(content=body, headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


def _to_user_out(user: User) -> UserProfileOut:
    return UserProfileOut(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        avatar_url=user.avatar_url,
        plan=user.plan,
        role=user.role,
        theme_mode=user.theme_mode,  # type: ignore[arg-type]
        created_at=user.created_at,
    )


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
async def register(
    body: RegisterRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    ip = get_client_ip(request)
    await enforce_rate_limit(db, f"auth_register:{ip}", limit=5, window_seconds=60, settings=settings)
    user, access_token = await auth_service.register_user(
        db=db,
        email=body.email,
        password=body.password,
        display_name=body.display_name,
        response=response,
        settings=settings,
    )
    return AuthTokenResponse(
        access_token=access_token,
        expires_in_seconds=settings.access_token_expire_minutes * 60,
        user=_to_user_out(user),
    )


@router.post("/login", response_model=AuthTokenResponse)
async def login(
    body: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    ip = get_client_ip(request)
    await enforce_rate_limit(db, f"auth_login:{ip}", limit=5, window_seconds=60, settings=settings)
    user, access_token = await auth_service.login_user(
        db=db,
        email=body.email,
        password=body.password,
        response=response,
        settings=settings,
    )
    return AuthTokenResponse(
        access_token=access_token,
        expires_in_seconds=settings.access_token_expire_minutes * 60,
        user=_to_user_out(user),
    )


@router.post("/refresh", response_model=AuthTokenResponse)
async def refresh(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    ip = get_client_ip(request)
    await enforce_rate_limit(db, f"auth_refresh:{ip}", limit=20, window_seconds=60, settings=settings)
    raw_refresh = request.cookies.get(auth_service.REFRESH_COOKIE_NAME)
    user, access_token = await auth_service.refresh_session(
        db=db,
        raw_refresh_token=raw_refresh,
        response=response,
        settings=settings,
    )
    return AuthTokenResponse(
        access_token=access_token,
        expires_in_seconds=settings.access_token_expire_minutes * 60,
        user=_to_user_out(user),
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> None:
    raw_refresh = request.cookies.get(auth_service.REFRESH_COOKIE_NAME)
    await auth_service.logout_session(db, raw_refresh, response, settings)


@router.get("/google")
async def google_login(
    request: Request,
    platform: Literal["android"] | None = Query(default=None),
    challenge: str | None = Query(default=None, pattern=PKCE_CHALLENGE_PATTERN),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RedirectResponse:
    ip = get_client_ip(request)
    await enforce_rate_limit(db, f"auth_google:{ip}", limit=10, window_seconds=60, settings=settings)
    if platform == "android" and not challenge:
        raise AppError(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing PKCE challenge.")
    url, state = auth_service.build_google_authorize_url(settings)
    redirect = RedirectResponse(url=url, status_code=status.HTTP_302_FOUND)
    _set_oauth_cookie(redirect, OAUTH_STATE_COOKIE, state, settings)
    if platform == "android" and challenge:
        _set_oauth_cookie(redirect, OAUTH_APP_COOKIE, challenge, settings)
    else:
        # A browser sign-in must never pick up a stale app marker from an abandoned app attempt.
        redirect.delete_cookie(key=OAUTH_APP_COOKIE, path=OAUTH_COOKIE_PATH)
    return redirect


@router.get("/google/callback")
async def google_callback(
    request: Request,
    code: str | None = Query(default=None, min_length=4, max_length=1024),
    state: str | None = Query(default=None, min_length=4, max_length=256),
    error: str | None = Query(default=None, max_length=200),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    expected_state = request.cookies.get(OAUTH_STATE_COOKIE)
    app_challenge = request.cookies.get(OAUTH_APP_COOKIE)

    def finish(resp: Response) -> Response:
        resp.delete_cookie(key=OAUTH_STATE_COOKIE, path=OAUTH_COOKIE_PATH)
        resp.delete_cookie(key=OAUTH_APP_COOKIE, path=OAUTH_COOKIE_PATH)
        return resp

    def fail(reason: str) -> Response:
        if app_challenge:
            return finish(_app_return_page(f"{APP_AUTH_RETURN_URL}?error={reason}"))
        return finish(
            RedirectResponse(url=f"{settings.frontend_url}/?auth_error={reason}", status_code=302)
        )

    if error:
        return fail("google_cancelled")
    if not code or not state or not expected_state or not secrets.compare_digest(expected_state, state):
        return fail("oauth_state")

    try:
        if app_challenge:
            user = await auth_service.authenticate_google_user(db=db, code=code, settings=settings)
            handoff = create_app_handoff_code(user.id, app_challenge, settings)
            return finish(_app_return_page(f"{APP_AUTH_RETURN_URL}?code={handoff}"))
        redirect = RedirectResponse(url=f"{settings.frontend_url}/", status_code=status.HTTP_302_FOUND)
        await auth_service.handle_google_oauth_callback(
            db=db, code=code, response=redirect, settings=settings
        )
        return finish(redirect)
    except AppError:
        return fail("google")


@router.post("/google/app-exchange", response_model=AuthTokenResponse)
async def google_app_exchange(
    body: AppHandoffExchangeRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    """Android app: finish Google sign-in inside the WebView (sets the normal session cookies)."""
    ip = get_client_ip(request)
    await enforce_rate_limit(db, f"auth_app_exchange:{ip}", limit=10, window_seconds=60, settings=settings)
    user, access_token = await auth_service.exchange_app_handoff(
        db=db, code=body.code, verifier=body.verifier, response=response, settings=settings
    )
    return AuthTokenResponse(
        access_token=access_token,
        expires_in_seconds=settings.access_token_expire_minutes * 60,
        user=_to_user_out(user),
    )


@router.get("/me", response_model=UserProfileOut)
async def read_me(current_user: User = Depends(get_current_user)) -> UserProfileOut:
    return _to_user_out(current_user)


@router.patch("/me", response_model=UserProfileOut)
async def patch_me(
    body: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserProfileOut:
    updated = await auth_service.update_user_profile(
        db=db,
        user_id=current_user.id,
        display_name=body.display_name,
        theme_mode=body.theme_mode,
    )
    return _to_user_out(updated)
