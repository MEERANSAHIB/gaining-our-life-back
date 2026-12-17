"""Authentication router (register, login, refresh, logout, Google OAuth, profile) (L04)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.limits.service import enforce_rate_limit, get_client_ip
from app.models.user import User
from app.schemas.auth import (
    AuthTokenResponse,
    LoginRequest,
    RegisterRequest,
    UpdateProfileRequest,
    UserProfileOut,
)
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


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
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RedirectResponse:
    ip = get_client_ip(request)
    await enforce_rate_limit(db, f"auth_google:{ip}", limit=10, window_seconds=60, settings=settings)
    url, state = auth_service.build_google_authorize_url(settings)
    redirect = RedirectResponse(url=url, status_code=status.HTTP_302_FOUND)
    redirect.set_cookie(
        key="lifeback_oauth_state",
        value=state,
        httponly=True,
        secure=settings.effective_cookie_secure,
        samesite="lax",
        max_age=600,
        path="/api/v1/auth",
    )
    return redirect


@router.get("/google/callback")
async def google_callback(
    request: Request,
    code: str = Query(min_length=4, max_length=1024),
    state: str = Query(min_length=4, max_length=256),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RedirectResponse:
    expected_state = request.cookies.get("lifeback_oauth_state")
    if not expected_state or expected_state != state:
        return RedirectResponse(url=f"{settings.frontend_url}/?auth_error=oauth_state", status_code=302)

    redirect = RedirectResponse(url=f"{settings.frontend_url}/", status_code=status.HTTP_302_FOUND)
    await auth_service.handle_google_oauth_callback(
        db=db, code=code, response=redirect, settings=settings
    )
    redirect.delete_cookie(key="lifeback_oauth_state", path="/api/v1/auth")
    return redirect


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
