"""Async background job endpoints (L06)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.limits.service import enforce_rate_limit
from app.models.user import User
from app.schemas.ai import JobStatusOut
from app.workers.job_runner import create_and_enqueue_deep_audit, get_owned_job

router = APIRouter(prefix="/jobs", tags=["jobs"])


@router.post("/deep-audit", response_model=JobStatusOut, status_code=status.HTTP_202_ACCEPTED)
async def trigger_deep_audit(
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> JobStatusOut:
    await enforce_rate_limit(
        db=db,
        bucket_key=f"jobs_audit:{user.id}",
        limit=10,
        window_seconds=3600,
        settings=settings,
    )
    job = await create_and_enqueue_deep_audit(
        db=db,
        background_tasks=background_tasks,
        settings=settings,
        user_id=user.id,
        plan=user.plan,
    )
    return JobStatusOut(
        id=job.id,
        job_type=job.job_type,
        status=job.status,
        result_json=job.result_json,
        error_message=job.error_message,
        created_at=job.created_at,
        updated_at=job.updated_at,
    )


@router.get("/{job_id}", response_model=JobStatusOut)
async def read_job_status(
    job_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> JobStatusOut:
    job = await get_owned_job(db, user.id, job_id)
    return JobStatusOut(
        id=job.id,
        job_type=job.job_type,
        status=job.status,
        result_json=job.result_json,
        error_message=job.error_message,
        created_at=job.created_at,
        updated_at=job.updated_at,
    )
