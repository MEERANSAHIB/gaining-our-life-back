"""ARQ worker entrypoint for Redis-backed background execution (L06)."""

from __future__ import annotations

import uuid
from typing import Any

from app.config import get_settings
from app.workers.job_runner import execute_deep_audit_job
from arq.connections import RedisSettings


async def run_deep_audit_task(
    ctx: dict[str, Any], job_id: str, user_id: str, plan: str
) -> None:
    _ = ctx
    settings = get_settings()
    await execute_deep_audit_job(uuid.UUID(job_id), uuid.UUID(user_id), plan, settings)


class WorkerSettings:
    functions = [run_deep_audit_task]
    job_timeout = 120
    max_tries = 3

    @staticmethod
    def redis_settings() -> RedisSettings:
        settings = get_settings()
        return RedisSettings.from_dsn(settings.redis_url or "redis://localhost:6379/0")
