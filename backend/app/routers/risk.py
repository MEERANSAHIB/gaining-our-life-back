"""Relapse-risk weekly hazard profile endpoint (F5)."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_user
from app.models.user import User
from app.services import risk_service

router = APIRouter(prefix="/insights", tags=["insights"])


@router.get("/risk")
async def read_risk_profile(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    profile = await risk_service.get_or_compute_risk_profile(db, user.id)
    return {
        "model_version": profile.model_version,
        "heatmap": list(profile.heatmap or []),
        "top_windows": list(profile.top_windows or []),
        "metrics": dict(profile.metrics or {}),
        "computed_at": profile.computed_at.isoformat(),
    }
