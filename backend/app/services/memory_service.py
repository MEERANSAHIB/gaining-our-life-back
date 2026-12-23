"""Portable semantic memory store (cosine similarity + recency boost) for F6 AI Coach."""

from __future__ import annotations

import hashlib
import math
import re
import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.coach import CoachMemory

_TOKEN_RE = re.compile(r"[a-z0-9]+")
_DIM = 32  # compact hashed bag-of-words fallback when live Gemini embeddings are disabled


def fake_embed(text: str) -> list[float]:
    """Deterministic unit-normalized embedding for offline dev/tests ($0, zero network)."""
    vec = [0.0] * _DIM
    for token in _TOKEN_RE.findall(text.lower()):
        digest = hashlib.sha256(token.encode("utf-8")).digest()
        bucket = digest[0] % _DIM
        sign = 1.0 if digest[1] % 2 == 0 else -1.0
        vec[bucket] += sign
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0.0:
        return vec
    return [round(v / norm, 5) for v in vec]


def cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


async def add_memory(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    source_type: str,
    text: str,
    source_id: uuid.UUID | None = None,
    embedding: list[float] | None = None,
) -> CoachMemory:
    cleaned = text.strip()[:1000]
    vec = embedding if embedding is not None else fake_embed(cleaned)
    mem = CoachMemory(
        user_id=user_id,
        source_type=source_type[:20],
        source_id=source_id,
        text=cleaned,
        embedding_json=vec,
    )
    db.add(mem)
    await db.commit()
    await db.refresh(mem)
    return mem


async def search_memories(
    db: AsyncSession,
    user_id: uuid.UUID,
    query_text: str,
    top_k: int = 6,
) -> list[CoachMemory]:
    q_vec = fake_embed(query_text)
    rows = list(
        (
            await db.execute(
                select(CoachMemory)
                .where(CoachMemory.user_id == user_id)
                .order_by(CoachMemory.created_at.desc())
                .limit(200)
            )
        )
        .scalars()
        .all()
    )
    scored: list[tuple[float, CoachMemory]] = []
    for idx, mem in enumerate(rows):
        sim = cosine_similarity(q_vec, list(mem.embedding_json or []))
        recency = 0.05 * max(0.0, 1.0 - idx / max(1, len(rows)))
        scored.append((sim + recency, mem))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [m for _, m in scored[:top_k]]


async def list_memories(db: AsyncSession, user_id: uuid.UUID) -> list[CoachMemory]:
    return list(
        (
            await db.execute(
                select(CoachMemory)
                .where(CoachMemory.user_id == user_id)
                .order_by(CoachMemory.created_at.desc())
                .limit(100)
            )
        )
        .scalars()
        .all()
    )


async def delete_memory(db: AsyncSession, user_id: uuid.UUID, memory_id: uuid.UUID) -> bool:
    row = (
        await db.execute(
            select(CoachMemory).where(CoachMemory.id == memory_id, CoachMemory.user_id == user_id)
        )
    ).scalar_one_or_none()
    if row is None:
        return False
    await db.delete(row)
    await db.commit()
    return True


async def clear_memories(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(delete(CoachMemory).where(CoachMemory.user_id == user_id))
    await db.commit()


async def delete_memories_for_source(
    db: AsyncSession, user_id: uuid.UUID, source_id: uuid.UUID
) -> None:
    await db.execute(
        delete(CoachMemory).where(
            CoachMemory.user_id == user_id,
            CoachMemory.source_id == source_id,
        )
    )
