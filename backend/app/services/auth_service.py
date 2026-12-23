"""Authentication and session rotation service (L04)."""

from __future__ import annotations

import secrets
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

import httpx
import jwt
import structlog
from fastapi import Response, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_app_handoff_code,
    verify_password,
)
from app.config import Settings
from app.exceptions import AppError
from app.models.detox import DetoxTimer
from app.models.user import RefreshToken, User

logger = structlog.get_logger(__name__)

REFRESH_COOKIE_NAME = "lifeback_refresh"
ACCESS_COOKIE_NAME = "lifeback_access"


def _set_auth_cookies(
    response: Response,
    access_token: str,
    refresh_token: str,
    settings: Settings,
) -> None:
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=settings.effective_cookie_secure,
        samesite=settings.effective_cookie_samesite,
        max_age=settings.access_token_expire_minutes * 60,
        path="/",
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=settings.effective_cookie_secure,
        samesite=settings.effective_cookie_samesite,
        max_age=settings.refresh_token_expire_days * 86400,
        path="/",
    )


def clear_auth_cookies(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=ACCESS_COOKIE_NAME,
        path="/",
        secure=settings.effective_cookie_secure,
        samesite=settings.effective_cookie_samesite,
    )
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path="/",
        secure=settings.effective_cookie_secure,
        samesite=settings.effective_cookie_samesite,
    )


async def _issue_session_tokens(
    db: AsyncSession,
    user: User,
    response: Response,
    settings: Settings,
) -> str:
    access_token = create_access_token(
        user_id=user.id,
        email=user.email,
        role=user.role,
        plan=user.plan,
        settings=settings,
    )
    raw_refresh = generate_refresh_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hash_refresh_token(raw_refresh),
            expires_at=datetime.now(UTC) + timedelta(days=settings.refresh_token_expire_days),
        )
    )
    await db.commit()
    _set_auth_cookies(response, access_token, raw_refresh, settings)
    return access_token


async def register_user(
    db: AsyncSession,
    email: str,
    password: str,
    display_name: str,
    response: Response,
    settings: Settings,
) -> tuple[User, str]:
    normalized_email = email.strip().lower()
    existing = (
        await db.execute(select(User).where(User.email == normalized_email))
    ).scalar_one_or_none()
    if existing is not None:
        raise AppError(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with that email already exists.",
        )

    user = User(
        email=normalized_email,
        password_hash=hash_password(password),
        display_name=display_name.strip()[:120],
        plan="free",
        role="user",
        theme_mode="auto",
    )
    db.add(user)
    await db.flush()

    # Every new account starts with an idle detox timer (never auto-started).
    db.add(DetoxTimer(user_id=user.id, is_running=False, accumulated_ms=0, urges_defeated=0))
    access_token = await _issue_session_tokens(db, user, response, settings)
    return user, access_token


async def login_user(
    db: AsyncSession,
    email: str,
    password: str,
    response: Response,
    settings: Settings,
) -> tuple[User, str]:
    normalized_email = email.strip().lower()
    user = (
        await db.execute(select(User).where(User.email == normalized_email))
    ).scalar_one_or_none()

    if user is None or not user.password_hash or not verify_password(password, user.password_hash):
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    access_token = await _issue_session_tokens(db, user, response, settings)
    return user, access_token


async def refresh_session(
    db: AsyncSession,
    raw_refresh_token: str | None,
    response: Response,
    settings: Settings,
) -> tuple[User, str]:
    if not raw_refresh_token:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please sign in again.",
        )

    token_hash = hash_refresh_token(raw_refresh_token)
    now = datetime.now(UTC)
    rt = (
        await db.execute(select(RefreshToken).where(RefreshToken.token_hash == token_hash))
    ).scalar_one_or_none()

    expires_at = (
        rt.expires_at.replace(tzinfo=UTC)
        if rt and rt.expires_at.tzinfo is None
        else (rt.expires_at if rt else None)
    )
    if rt is None or rt.revoked_at is not None or (expires_at is not None and expires_at <= now):
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please sign in again.",
        )

    # Rotate refresh token (revoke old token immediately).
    rt.revoked_at = now
    user = (await db.execute(select(User).where(User.id == rt.user_id))).scalar_one_or_none()
    if user is None:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please sign in again.",
        )

    access_token = await _issue_session_tokens(db, user, response, settings)
    return user, access_token


async def logout_session(
    db: AsyncSession,
    raw_refresh_token: str | None,
    response: Response,
    settings: Settings,
) -> None:
    if raw_refresh_token:
        token_hash = hash_refresh_token(raw_refresh_token)
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.token_hash == token_hash, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=datetime.now(UTC))
        )
        await db.commit()
    clear_auth_cookies(response, settings)


def build_google_authorize_url(settings: Settings) -> tuple[str, str]:
    if not settings.google_client_id.strip() or not settings.google_client_secret.strip():
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OAuth is not configured on this server yet. Use email & password sign-in.",
        )
    state = secrets.token_urlsafe(24)
    params = {
        "client_id": settings.google_client_id.strip(),
        "redirect_uri": settings.google_redirect_uri.strip(),
        "response_type": "code",
        "scope": "openid email profile",
        "access_type": "offline",
        "prompt": "select_account",
        "state": state,
    }
    return f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}", state


async def authenticate_google_user(db: AsyncSession, code: str, settings: Settings) -> User:
    """Exchange a Google authorization code and find or create the matching user (committed)."""
    if not settings.google_client_id.strip() or not settings.google_client_secret.strip():
        raise AppError(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OAuth is not configured.",
        )

    async with httpx.AsyncClient(timeout=15.0) as client:
        token_resp = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": settings.google_client_id.strip(),
                "client_secret": settings.google_client_secret.strip(),
                "redirect_uri": settings.google_redirect_uri.strip(),
                "grant_type": "authorization_code",
            },
        )
        if token_resp.status_code >= 400:
            logger.warning("google_token_exchange_failed", status=token_resp.status_code)
            raise AppError(status_code=status.HTTP_401_UNAUTHORIZED, detail="Google sign-in failed.")
        tokens = token_resp.json()
        access_tok = tokens.get("access_token")
        if not access_tok:
            raise AppError(status_code=status.HTTP_401_UNAUTHORIZED, detail="Google sign-in failed.")

        userinfo_resp = await client.get(
            "https://openidconnect.googleapis.com/v1/userinfo",
            headers={"Authorization": f"Bearer {access_tok}"},
        )
        if userinfo_resp.status_code >= 400:
            raise AppError(status_code=status.HTTP_401_UNAUTHORIZED, detail="Google sign-in failed.")
        profile = userinfo_resp.json()

    google_sub = str(profile.get("sub") or "").strip()
    email = str(profile.get("email") or "").strip().lower()
    if not google_sub or not email:
        raise AppError(status_code=status.HTTP_401_UNAUTHORIZED, detail="Google profile incomplete.")

    user = (
        await db.execute(select(User).where(User.google_sub == google_sub))
    ).scalar_one_or_none()
    if user is None:
        user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()

    if user is None:
        user = User(
            email=email,
            google_sub=google_sub,
            display_name=str(profile.get("name") or email.split("@")[0])[:120],
            avatar_url=str(profile.get("picture") or "")[:500] or None,
            plan="free",
            role="user",
            theme_mode="auto",
        )
        db.add(user)
        await db.flush()
        db.add(DetoxTimer(user_id=user.id, is_running=False, accumulated_ms=0, urges_defeated=0))
    else:
        user.google_sub = google_sub
        if profile.get("picture"):
            user.avatar_url = str(profile["picture"])[:500]

    await db.commit()
    return user


async def handle_google_oauth_callback(
    db: AsyncSession,
    code: str,
    response: Response,
    settings: Settings,
) -> tuple[User, str]:
    """Browser flow: sign the user in by setting session cookies on the redirect response."""
    user = await authenticate_google_user(db, code, settings)
    access_token = await _issue_session_tokens(db, user, response, settings)
    return user, access_token


async def exchange_app_handoff(
    db: AsyncSession,
    code: str,
    verifier: str,
    response: Response,
    settings: Settings,
) -> tuple[User, str]:
    """Android flow: swap a PKCE-bound handoff code for a normal session in the app's WebView."""
    try:
        user_id = verify_app_handoff_code(code, verifier, settings)
    except (jwt.PyJWTError, ValueError) as exc:
        raise AppError(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google sign-in expired. Please try again.",
        ) from exc
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        raise AppError(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account not found.")
    access_token = await _issue_session_tokens(db, user, response, settings)
    return user, access_token


async def update_user_profile(
    db: AsyncSession,
    user_id: uuid.UUID,
    display_name: str | None,
    theme_mode: str | None,
) -> User:
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        raise AppError(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if display_name is not None:
        user.display_name = display_name.strip()[:120]
    if theme_mode is not None:
        user.theme_mode = theme_mode
    await db.commit()
    await db.refresh(user)
    return user
