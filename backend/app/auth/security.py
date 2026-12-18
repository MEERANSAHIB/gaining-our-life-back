"""Password hashing, short-lived JWT access tokens, and hashed refresh tokens (L04)."""

from __future__ import annotations

import base64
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


# --- Native app sign-in handoff (Google OAuth in the Android app) -----------------------------
# Google blocks OAuth inside embedded WebViews, so the Android app runs the OAuth flow in a
# Chrome Custom Tab. The callback can't set cookies for the app's WebView, so it hands the app a
# short-lived signed code via a deep link. The code is bound to a PKCE challenge: only the app
# instance holding the matching verifier can exchange it, so another app that registers the same
# URL scheme and intercepts the link gains nothing.

APP_HANDOFF_TOKEN_TYPE = "app_handoff"
APP_HANDOFF_TTL_SECONDS = 120


def pkce_challenge_from_verifier(verifier: str) -> str:
    """RFC 7636 S256: base64url(sha256(verifier)) without padding."""
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")


def create_app_handoff_code(
    user_id: uuid.UUID,
    code_challenge: str,
    settings: Settings | None = None,
) -> str:
    """Sign a one-purpose, two-minute code that names the user and the PKCE challenge."""
    s = settings or get_settings()
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "chal": code_challenge,
        "type": APP_HANDOFF_TOKEN_TYPE,
        "jti": secrets.token_urlsafe(12),
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=APP_HANDOFF_TTL_SECONDS)).timestamp()),
    }
    return str(jwt.encode(payload, s.secret_key, algorithm=JWT_ALGORITHM))


def verify_app_handoff_code(code: str, verifier: str, settings: Settings | None = None) -> uuid.UUID:
    """Return the user id if the code is valid, unexpired and matches the verifier.

    Raises jwt.PyJWTError (or ValueError) on any mismatch.
    """
    s = settings or get_settings()
    decoded = jwt.decode(code, s.secret_key, algorithms=[JWT_ALGORITHM])
    if decoded.get("type") != APP_HANDOFF_TOKEN_TYPE:
        raise jwt.InvalidTokenError("Unexpected token type")
    expected = str(decoded.get("chal") or "")
    if not expected or not secrets.compare_digest(expected, pkce_challenge_from_verifier(verifier)):
        raise jwt.InvalidTokenError("PKCE verifier mismatch")
    return uuid.UUID(str(decoded["sub"]))
