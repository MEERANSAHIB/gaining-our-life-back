"""AI coach streaming chat (SSE) and memory management router (F6)."""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.limits.service import enforce_rate_limit
from app.llm.gateway import LLMContext, generate
from app.models.coach import CoachConversation, CoachMessage
from app.models.user import User, utcnow
from app.services import journal_service, memory_service

router = APIRouter(prefix="/coach", tags=["coach"])


class CoachChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1500)
    conversation_id: uuid.UUID | None = None


def _sse_event(event: str, data: dict[str, object]) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@router.post("/chat")
async def coach_chat_stream(
    body: CoachChatRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> StreamingResponse:
    await enforce_rate_limit(
        db,
        f"coach_chat_daily:{user.id}",
        limit=40,
        window_seconds=86400,
        settings=settings,
    )

    conv: CoachConversation | None = None
    if body.conversation_id is not None:
        conv = (
            await db.execute(
                select(CoachConversation).where(
                    CoachConversation.id == body.conversation_id,
                    CoachConversation.user_id == user.id,
                )
            )
        ).scalar_one_or_none()
        if conv is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    else:
        conv = CoachConversation(
            user_id=user.id,
            title=body.message.strip()[:60] or "Coach chat",
        )
        db.add(conv)
        await db.flush()

    db.add(
        CoachMessage(
            conversation_id=conv.id,
            user_id=user.id,
            role="user",
            content=body.message.strip(),
            tokens=max(1, len(body.message) // 4),
        )
    )
    conv.updated_at = utcnow()
    await db.commit()

    conv_id = conv.id
    crisis = journal_service.detect_crisis_text(body.message)
    if crisis:
        reply_text = (
            "It sounds like you're carrying a lot right now. You don't have to handle this alone. "
            "If you are in India, please reach out to Tele-MANAS at **14416** (free, 24/7) "
            "or contact someone you trust."
        )
        db.add(
            CoachMessage(
                conversation_id=conv_id,
                user_id=user.id,
                role="assistant",
                content=reply_text,
                tokens=0,
            )
        )
        await db.commit()

        async def crisis_stream() -> AsyncIterator[str]:
            yield _sse_event("delta", {"text": reply_text, "conversation_id": str(conv_id)})
            yield _sse_event("done", {"conversation_id": str(conv_id), "crisis_flagged": True})

        return StreamingResponse(crisis_stream(), media_type="text/event-stream")

    memories = await memory_service.search_memories(db, user.id, body.message, top_k=6)
    mem_block = "\n".join(f"- [{m.source_type}] {m.text}" for m in memories)
    result = await generate(
        db=db,
        settings=settings,
        ctx=LLMContext(
            user_id=user.id,
            plan=user.plan,
            feature="pattern_coach",
            structured_summary=f"memories_retrieved={len(memories)}",
            untrusted_context=(
                f"Retrieved memories:\n{mem_block or 'None yet.'}\n\nUser message: {body.message}"
            ),
            max_tokens=450,
        ),
    )

    db.add(
        CoachMessage(
            conversation_id=conv_id,
            user_id=user.id,
            role="assistant",
            content=result.text,
            tokens=result.output_tokens,
        )
    )
    await db.commit()

    async def token_stream() -> AsyncIterator[str]:
        words = result.text.split(" ")
        for i in range(0, len(words), 4):
            chunk = (" " if i > 0 else "") + " ".join(words[i : i + 4])
            yield _sse_event("delta", {"text": chunk, "conversation_id": str(conv_id)})
        yield _sse_event(
            "done",
            {
                "conversation_id": str(conv_id),
                "model": result.model,
                "cached": result.cached,
                "memories_used": len(memories),
            },
        )

    return StreamingResponse(token_stream(), media_type="text/event-stream")


@router.get("/conversations")
async def list_conversations(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    rows = list(
        (
            await db.execute(
                select(CoachConversation)
                .where(CoachConversation.user_id == user.id)
                .order_by(CoachConversation.updated_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return [
        {"id": str(c.id), "title": c.title, "updated_at": c.updated_at.isoformat()} for c in rows
    ]


@router.get("/conversations/{conversation_id}")
async def get_conversation(
    conversation_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    conv = (
        await db.execute(
            select(CoachConversation).where(
                CoachConversation.id == conversation_id,
                CoachConversation.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if conv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    msgs = list(
        (
            await db.execute(
                select(CoachMessage)
                .where(
                    CoachMessage.conversation_id == conversation_id,
                    CoachMessage.user_id == user.id,
                )
                .order_by(CoachMessage.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    return {
        "id": str(conv.id),
        "title": conv.title,
        "messages": [
            {"id": str(m.id), "role": m.role, "content": m.content, "tokens": m.tokens}
            for m in msgs
        ],
    }


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    conv = (
        await db.execute(
            select(CoachConversation).where(
                CoachConversation.id == conversation_id,
                CoachConversation.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if conv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    await db.delete(conv)
    await db.commit()


@router.get("/memories")
async def get_memories(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    rows = await memory_service.list_memories(db, user.id)
    return [
        {
            "id": str(m.id),
            "source_type": m.source_type,
            "source_id": str(m.source_id) if m.source_id else None,
            "text": m.text,
            "created_at": m.created_at.isoformat(),
        }
        for m in rows
    ]


@router.delete("/memories/{memory_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_memory(
    memory_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    deleted = await memory_service.delete_memory(db, user.id, memory_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Memory not found.")


@router.delete("/memories", status_code=status.HTTP_204_NO_CONTENT)
async def wipe_memories(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    await memory_service.clear_memories(db, user.id)
