"""Liveness (/health) and Neon-verified readiness (/ready) endpoints (L02, L11)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db

router = APIRouter(tags=["health"])


@router.get("/health")
async def liveness(settings: Settings = Depends(get_settings)) -> dict[str, str]:
    """Process-only liveness probe (zero DB calls so Neon auto-suspend stays intact)."""
    return {
        "status": "ok",
        "environment": settings.app_env,
        "maintenance_mode": settings.maintenance_mode,
    }


@router.get("/ready")
async def readiness(
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> JSONResponse:
    """Verify Neon Postgres pool connectivity for deploy smoke checks."""
    try:
        await db.execute(text("SELECT 1"))
    except Exception:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "degraded", "database": "unreachable"},
        )

    return JSONResponse(
        status_code=status.HTTP_200_OK,
        content={
            "status": "ready",
            "database": "ok",
            "cache_backend": "redis" if settings.uses_redis else "postgres",
            "llm_mode": "fake" if settings.llm_fake else ("gemini" if settings.gemini_api_key else "deterministic"),
        },
    )
