# L04 Auth & Permissions Skill

> JWT access + refresh tokens, bcrypt, Google OAuth, roles and plans. Identity and permissions are decided on the server only.

---

## Rules

- Access token: 15-30 min, sent as `Authorization: Bearer`. Refresh token: 7 days, httpOnly + Secure + SameSite cookie, stored hashed in DB, rotated on use.
- Passwords hashed with bcrypt (passlib). Never logged, never returned.
- `user_id`, `role`, `plan` always come from the verified token + DB, never from the request body.
- Plan checks happen in a dependency (`require_plan`), not in the UI.
- OAuth requests minimum scopes (`openid email profile`).
- Admin endpoints require `role == "admin"` and are listed in `docs/SECURITY.md`.

---

## Structure

```
backend/app/
├── auth/
│   ├── security.py     # hash/verify password, create/verify JWT
│   ├── oauth.py        # Google OAuth (authlib)
│   └── permissions.py  # require_role, require_plan
├── routers/auth.py
├── schemas/auth.py
└── services/auth_service.py
```

User model fields (agree with L03): `id, email (unique, indexed), hashed_password (nullable for OAuth), full_name, role ('user'|'admin'), plan ('free'|'pro'), is_active, oauth_provider, created_at`.
RefreshToken: `id, user_id, token_hash, expires_at, revoked_at`.

---

## security.py

```python
from datetime import datetime, timedelta, timezone
from uuid import UUID
import jwt
from passlib.context import CryptContext
from app.config import settings

pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
ALGO = "HS256"

def hash_password(p: str) -> str: return pwd.hash(p)
def verify_password(p: str, h: str) -> bool: return pwd.verify(p, h)

def create_access_token(user_id: UUID, minutes: int = 30) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user_id), "type": "access", "iat": now, "exp": now + timedelta(minutes=minutes)}
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGO)

def decode_access_token(token: str) -> UUID:
    data = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGO])
    if data.get("type") != "access":
        raise jwt.InvalidTokenError("wrong token type")
    return UUID(data["sub"])
```

---

## get_current_user (implements the stub in dependencies.py)

```python
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import jwt

bearer = HTTPBearer(auto_error=False)

async def get_current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer),
                           db: AsyncSession = Depends(get_db)) -> User:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Login required")
    try:
        user_id = decode_access_token(creds.credentials)
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired")
    user = await db.get(User, user_id)
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Login required")
    return user
```

`get_optional_user` is the same dependency but returns `None` instead of raising when no token is sent (L09 uses it to rate-limit anonymous callers by IP).

---

## permissions.py

```python
def require_role(role: str):
    async def dep(user: User = Depends(get_current_user)) -> User:
        if user.role != role:
            raise ForbiddenError("Not allowed")
        return user
    return dep

PLAN_MODELS = {"free": {"small"}, "pro": {"small", "large"}}

def require_model_access(model_tier: str, user: User) -> None:
    if model_tier not in PLAN_MODELS.get(user.plan, set()):
        raise ForbiddenError("Upgrade to Pro to use this model")
```

---

## Endpoints

| Method | Path | Notes |
|--------|------|-------|
| POST | /auth/register | email + password (min 8), returns access token, sets refresh cookie |
| POST | /auth/login | same response; generic "Invalid email or password" on failure |
| POST | /auth/refresh | reads cookie, rotates refresh token, returns new access token |
| POST | /auth/logout | revokes refresh token, clears cookie |
| GET | /auth/me | current user (id, email, name, role, plan) |
| GET | /auth/google, /auth/google/callback | OAuth; create or link user by verified email |

Refresh cookie:

```python
response.set_cookie("refresh_token", raw_token, httponly=True, secure=settings.APP_ENV != "development",
                    samesite="lax", max_age=7 * 24 * 3600, path="/api/v1/auth")
```

---

## Frontend (built by L01 in Phase 2)

`AuthContext` (user, login, logout), `useAuth`, `ProtectedRoute`, `LoginPage`, `RegisterPage`, `GoogleLoginButton`. Role/plan are read from `/auth/me` for display only; the server still enforces them.

---

## Definition of Done (L04)

- [ ] Register, login, refresh (rotating), logout, me, Google OAuth all work
- [ ] Passwords bcrypt-hashed; refresh tokens stored hashed; cookie httpOnly + Secure in prod
- [ ] `get_current_user` used on every protected route; returns 401 correctly; `get_optional_user` available
- [ ] Plan/model and role checks enforced server-side, return 403
- [ ] No endpoint reads `user_id`, `role` or `plan` from the request body
- [ ] Login errors are generic; login endpoint rate-limited (via L09)
- [ ] Tests cover: wrong password, expired token, free user calling pro model, user A reading user B's item
