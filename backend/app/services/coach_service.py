"""AI Coach behavioral summarization and gateway dispatch service (L02, L08)."""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.llm.gateway import LLMContext, LLMResult, generate
from app.models.detox import AiCoachReport
from app.services.detox_service import compute_analytics_summary, get_or_create_timer, list_laps


async def generate_pattern_coach_insight(
    db: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    plan: str,
    include_notes: bool = False,
    focus_question: str = "",
) -> LLMResult:
    """Build privacy-controlled detox summary, run through LLM Gateway, and persist report."""
    timer = await get_or_create_timer(db, user_id)
    laps = await list_laps(db, user_id)
    summary = compute_analytics_summary(timer, laps)

    top_trigger = summary.top_triggers[0].name if summary.top_triggers else "Boredom"
    top_platform = summary.top_platforms[0].name if summary.top_platforms else "Social media"

    structured_lines = [
        f"total_relapses={summary.total_relapses}",
        f"urges_defeated={summary.urges_defeated}",
        f"longest_hours={round(summary.longest_past_ms / 3_600_000.0, 1)}",
        f"peak_window={summary.peak_bucket.key}",
        f"top_trigger={top_trigger}",
        f"top_platform={top_platform}",
        f"negative_after_pct={summary.negative_after_pct}%",
    ]

    notes_lines: list[str] = []
    if focus_question.strip():
        notes_lines.append(f"Question: {focus_question.strip()}")
    if include_notes:
        for lap in laps[:5]:
            if lap.what_happened_before or lap.next_time_plan:
                notes_lines.append(
                    f"- [{lap.time_of_day_bucket} / {lap.platform}] "
                    f"context={lap.what_happened_before} | plan={lap.next_time_plan}"
                )

    result = await generate(
        db=db,
        settings=settings,
        ctx=LLMContext(
            user_id=user_id,
            plan=plan,
            feature="pattern_coach",
            structured_summary="\n".join(structured_lines),
            untrusted_context="\n".join(notes_lines) if notes_lines else "No raw journal notes shared.",
            max_tokens=450,
        ),
    )

    db.add(
        AiCoachReport(
            user_id=user_id,
            feature="pattern_coach",
            prompt_version=result.prompt_version,
            model=result.model,
            summary_md=result.text,
        )
    )
    await db.commit()
    return result


async def generate_urge_check_insight(
    db: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    plan: str,
    current_trigger: str = "",
    include_notes: bool = False,
) -> LLMResult:
    """Short 90-second wave companion insight routed through the LLM Gateway."""
    timer = await get_or_create_timer(db, user_id)
    laps = await list_laps(db, user_id)
    summary = compute_analytics_summary(timer, laps)

    top_trigger = current_trigger.strip() or (
        summary.top_triggers[0].name if summary.top_triggers else "Boredom"
    )
    top_platform = summary.top_platforms[0].name if summary.top_platforms else "Social media"

    structured_lines = [
        f"peak_window={summary.peak_bucket.key}",
        f"top_trigger={top_trigger}",
        f"top_platform={top_platform}",
        f"negative_after_pct={summary.negative_after_pct}%",
        f"urges_defeated={summary.urges_defeated}",
    ]

    untrusted = ""
    if include_notes and laps:
        untrusted = "Recent next-time plan: " + (laps[0].next_time_plan or "")
    elif current_trigger.strip():
        untrusted = f"Current trigger note: {current_trigger.strip()}"

    return await generate(
        db=db,
        settings=settings,
        ctx=LLMContext(
            user_id=user_id,
            plan=plan,
            feature="urge_check",
            structured_summary="\n".join(structured_lines),
            untrusted_context=untrusted or "Ride the 90-second wave.",
            max_tokens=220,
        ),
    )
