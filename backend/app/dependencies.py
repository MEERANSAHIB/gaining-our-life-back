"""FastAPI request dependencies: authenticated user resolution and RLS context (L04, L08)."""

from __future__ import annotations

import uuid

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import decode_access_token
from app.config import Settings, get_settings
from app.database import get_db, set_rls_user_context
from app.models.user import User

bearer_scheme = HTTPBearer(auto_error=False)


async def _resolve_user_from_request(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None,
    db: AsyncSession,
    settings: Settings,
) -> User | None:
    token: str | None = None
    if credentials is not None and credentials.scheme.lower() == "bearer":
        token = credentials.credentials
    elif request.cookies.get("lifeback_access"):
        token = request.cookies.get("lifeback_access")

    if not token:
        return None

    try:
        payload = decode_access_token(token, settings)
        uid_raw = str(payload.get("sub") or "")
        user_id = uuid.UUID(uid_raw)
    except (jwt.PyJWTError, ValueError):
        return None

    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        return None

    if settings.enable_db_rls:
        await set_rls_user_context(db, user.id)
    return user


async def get_optional_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User | None:
    """Return authenticated User if valid token is present, otherwise None."""
    return await _resolve_user_from_request(request, credentials, db, settings)


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    """Enforce authentication (401) and bind DB RLS user context."""
    user = await _resolve_user_from_request(request, credentials, db, settings)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def require_plan(*allowed_plans: str):  # type: ignore[no-untyped-def]
    """Server-side plan gate dependency (never trusts request body plan)."""

    async def checker(user: User = Depends(get_current_user)) -> User:
        if user.plan not in allowed_plans:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This feature requires a higher plan tier.",
            )
        return user

    return checker
