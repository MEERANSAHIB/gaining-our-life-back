# Security Architecture & Threat Controls (L08)

## Authentication & Token Hygiene (L04)
- Passwords hashed with `bcrypt` (`rounds=12`).
- Refresh tokens are random 48-byte URL-safe tokens stored **only as SHA-256 hashes** in `refresh_tokens`, rotated on every `/api/v1/auth/refresh`, and bound to `httpOnly` + `Secure` (prod) + `SameSite=Lax` cookies.
- Protected endpoints resolve `user` exclusively from `get_current_user`; `user_id`, `role`, and `plan` in request payloads are ignored.

## Multi-Tenant Ownership & PostgreSQL RLS (L08)
- Every service query on `detox_timers`, `detox_laps`, `ai_coach_reports`, `usage_events`, and `background_jobs` filters explicitly by `user_id = current_user.id`. Cross-user lookups return `404` (never `403`) to prevent ID enumeration.
- Alembic migration `0002_security_rls.py` enables and forces PostgreSQL Row-Level Security (`ENABLE + FORCE ROW LEVEL SECURITY`) on all five user-owned tables, matching `user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid`.

## HTTP Headers, Caching & CORS
- `SecurityHeadersMiddleware` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security` (in production), and `Cache-Control: private, no-store` on all `/api/*` routes.
- `CORSMiddleware` allows only the explicit `BACKEND_CORS_ORIGINS` / `FRONTEND_URL` origins.

## LLM Prompt-Injection & XSS Protection (L01, L08)
- All user-supplied reflection text passes through `screen_and_wrap_untrusted_text()` (`injection_guard` hook #1) before reaching the LLM, flagging suspicious patterns and isolating user data inside `<USER_LOG_DATA>` delimiters.
- AI responses in React are rendered via `SafeMarkdown` (pure JSX parsing, zero `dangerouslySetInnerHTML`).
- CSV exports prefix cells starting with `=`, `+`, `-`, `@`, `\t`, `\r` with `'` to neutralize spreadsheet formula injection.

## Secret & Dependency Auditing
- `.pre-commit-config.yaml` configures `gitleaks` and `ruff`.
- CI runs `secret-hygiene` grep checks on `frontend/src` to verify zero API keys or secrets exist in client bundles.
