"""Authentication & user profile Pydantic v2 schemas (L02, L04)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=1, max_length=120)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class AppHandoffExchangeRequest(BaseModel):
    """Android app: swap the deep-link handoff code for a session, proving the PKCE verifier."""

    code: str = Field(min_length=20, max_length=2048)
    verifier: str = Field(min_length=43, max_length=128, pattern=r"^[A-Za-z0-9\-._~]+$")


class UserProfileOut(BaseModel):
    id: uuid.UUID
    email: EmailStr
    display_name: str
    avatar_url: str | None
    plan: str
    role: str
    theme_mode: Literal["auto", "day", "night"]
    created_at: datetime


class UpdateProfileRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=120)
    theme_mode: Literal["auto", "day", "night"] | None = None


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in_seconds: int
    user: UserProfileOut
