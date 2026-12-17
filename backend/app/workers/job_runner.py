"""Background job runner supporting arq (Redis) or free Postgres/BackgroundTasks mode (L06)."""

from __future__ import annotations

import uuid

import structlog
from app.config import Settings
from app.database import get_session_factory, set_rls_user_context
from app.exceptions import AppError
from app.models.ops import BackgroundJob
from app.services.coach_service import generate_pattern_coach_insight
from fastapi import BackgroundTasks, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

logger = structlog.get_logger(__name__)


async def create_and_enqueue_deep_audit(
    db: AsyncSession,
    background_tasks: BackgroundTasks,
    settings: Settings,
    user_id: uuid.UUID,
    plan: str,
) -> BackgroundJob:
    """Create a BackgroundJob row and dispatch to arq or FastAPI BackgroundTasks."""
    job = BackgroundJob(user_id=user_id, job_type="deep_pattern_audit", status="queued")
    db.add(job)
    await db.commit()
    await db.refresh(job)

    use_arq = settings.job_backend == "arq" or (
        settings.job_backend == "auto" and settings.uses_redis
    )
    if use_arq and settings.uses_redis:
        try:
            from arq import create_pool
            from arq.connections import RedisSettings

            pool = await create_pool(RedisSettings.from_dsn(settings.redis_url))
            await pool.enqueue_job(
                "run_deep_audit_task", str(job.id), str(user_id), plan, _job_id=str(job.id)
            )
            await pool.close()
            return job
        except Exception as exc:
            logger.warning("arq_enqueue_fallback_inprocess", error=str(exc))

    background_tasks.add_task(execute_deep_audit_job, job.id, user_id, plan, settings)
    return job


async def execute_deep_audit_job(
    job_id: uuid.UUID,
    user_id: uuid.UUID,
    plan: str,
    settings: Settings,
) -> None:
    """Execute idempotent deep audit job and store outcome in background_jobs."""
    factory = get_session_factory()
    async with factory() as db:
        if settings.enable_db_rls:
            await set_rls_user_context(db, user_id)
        job = (
            await db.execute(
                select(BackgroundJob).where(
                    BackgroundJob.id == job_id, BackgroundJob.user_id == user_id
                )
            )
        ).scalar_one_or_none()
        if job is None or job.status == "done":
            return

        job.status = "running"
        await db.commit()

        try:
            res = await generate_pattern_coach_insight(
                db=db,
                settings=settings,
                user_id=user_id,
                plan=plan,
                include_notes=False,
                focus_question="Weekly pattern summary and practical friction plan.",
            )
            job.status = "done"
            job.result_json = {
                "summary_md": res.text,
                "model": res.model,
                "cached": res.cached,
            }
            await db.commit()
        except Exception as exc:
            logger.error("background_job_failed", job_id=str(job_id), error=str(exc))
            job.status = "failed"
            job.error_message = str(exc)[:300]
            await db.commit()


async def get_owned_job(
    db: AsyncSession, user_id: uuid.UUID, job_id: uuid.UUID
) -> BackgroundJob:
    job = (
        await db.execute(
            select(BackgroundJob).where(
                BackgroundJob.id == job_id, BackgroundJob.user_id == user_id
            )
        )
    ).scalar_one_or_none()
    if job is None:
        raise AppError(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    return job
