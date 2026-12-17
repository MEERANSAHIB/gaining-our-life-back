"""Password hashing, short-lived JWT access tokens, and hashed refresh tokens (L04)."""

from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt

from app.config import Settings, get_settings

JWT_ALGORITHM = "HS256"


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using bcrypt."""
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(plain_password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def hash_refresh_token(raw_token: str) -> str:
    """SHA-256 hash opaque refresh token before storing in Postgres."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_refresh_token() -> str:
    """Generate a high-entropy URL-safe opaque refresh token."""
    return secrets.token_urlsafe(48)


def create_access_token(
    user_id: uuid.UUID,
    email: str,
    role: str,
    plan: str,
    settings: Settings | None = None,
) -> str:
    """Create a signed JWT access token."""
    s = settings or get_settings()
    now = datetime.now(UTC)
    exp = now + timedelta(minutes=s.access_token_expire_minutes)
    payload = {
        "sub": str(user_id),
        "email": email,
        "role": role,
        "plan": plan,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return str(jwt.encode(payload, s.secret_key, algorithm=JWT_ALGORITHM))


def decode_access_token(token: str, settings: Settings | None = None) -> dict[str, object]:
    """Decode and validate an access JWT, raising jwt.PyJWTError on invalid/expired tokens."""
    s = settings or get_settings()
    decoded = jwt.decode(token, s.secret_key, algorithms=[JWT_ALGORITHM])
    if decoded.get("type") != "access":
        raise jwt.InvalidTokenError("Unexpected token type")
    return dict(decoded)
