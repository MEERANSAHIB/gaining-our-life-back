"""Application settings validated via Pydantic v2 (L02, L05, L08, L09)."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed environment settings with zero-cost Render + Neon defaults."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_env: Literal["development", "preview", "production", "test"] = "development"
    app_name: str = "Gaining Our Life Back API"
    frontend_url: str = "http://localhost:5173"
    backend_cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    maintenance_mode: Literal["normal", "read_only", "down"] = "normal"

    # Database (Neon pooled URL in production; local SQLite fallback for zero-setup dev)
    database_url: str = "sqlite+aiosqlite:///./lifeback_dev.db"
    db_pool_size: int = Field(default=3, ge=1, le=20)
    db_max_overflow: int = Field(default=2, ge=0, le=20)
    db_pool_recycle: int = Field(default=300, ge=30, le=3600)
    enable_db_rls: bool = True

    # Auth & JWT (L04)
    secret_key: str = Field(
        default="dev-only-change-before-deploy-at-least-32-chars",
        min_length=32,
    )
    access_token_expire_minutes: int = Field(default=15, ge=5, le=120)
    refresh_token_expire_days: int = Field(default=14, ge=1, le=60)
    cookie_secure: bool = False
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"

    # Google OAuth2 (optional)
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:5173/api/v1/auth/google/callback"

    # Free AI Coach Gateway (L02, L09, L11)
    gemini_api_key: str = ""
    llm_primary_model: str = "gemini-2.5-flash"
    llm_fallback_model: str = "gemini-2.5-flash-lite"
    llm_fake: bool = False
    llm_default_privacy_mode: Literal["aggregates_only", "include_notes"] = "aggregates_only"
    llm_timeout_seconds: float = Field(default=20.0, ge=2.0, le=60.0)
    free_ai_requests_per_min: int = Field(default=10, ge=1, le=120)
    free_ai_daily_messages: int = Field(default=30, ge=1, le=500)
    free_ai_daily_tokens: int = Field(default=50000, ge=500, le=1000000)
    pro_ai_requests_per_min: int = Field(default=30, ge=1, le=300)
    pro_ai_daily_messages: int = Field(default=500, ge=1, le=5000)
    pro_ai_daily_tokens: int = Field(default=1000000, ge=1000, le=10000000)

    # Redis (optional) + Postgres fallback (L06, L09, L10)
    redis_url: str = ""
    job_backend: Literal["auto", "postgres", "arq"] = "auto"

    # Observability (L12)
    sentry_dsn: str = ""
    log_level: str = "INFO"

    # Android App Versioning (P0 §2.4)
    app_latest_version_code: int = Field(default=1, ge=1)
    app_min_supported_version_code: int = Field(default=1, ge=1)
    app_download_url: str = "https://github.com/MEERANSAHIB/gaining-our-life-back/releases/latest"

    # Push Notifications & Cron Tick (F4)
    cron_secret: str = ""
    fcm_service_account_json: str = ""
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:admin@lifeback.local"

    @property
    def cors_origins_list(self) -> list[str]:
        origins = {o.strip().rstrip("/") for o in self.backend_cors_origins.split(",") if o.strip()}
        if self.frontend_url.strip():
            origins.add(self.frontend_url.strip().rstrip("/"))
        return sorted(origins)

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def effective_cookie_secure(self) -> bool:
        return self.cookie_secure or self.is_production

    @property
    def effective_cookie_samesite(self) -> Literal["lax", "strict", "none"]:
        if self.effective_cookie_secure and self.is_production and self.cookie_samesite == "lax":
            return "none"
        return self.cookie_samesite

    @property
    def uses_redis(self) -> bool:
        return bool(self.redis_url.strip())


@lru_cache
def get_settings() -> Settings:
    """Cached Settings instance."""
    return Settings()
