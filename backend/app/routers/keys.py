"""E2EE journal wrapped key endpoints (F10 — server never sees plaintext keys)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_user
from app.models.e2ee import UserKey
from app.models.user import User, utcnow

router = APIRouter(prefix="/keys", tags=["keys"])


class JournalKeyPutRequest(BaseModel):
    wrapped_dek: str = Field(min_length=12, max_length=2048)
    salt: str = Field(min_length=12, max_length=128)
    kdf: str = Field(default="PBKDF2-SHA256", max_length=32)
    kdf_params: dict[str, Any] = Field(default_factory=dict)
    recovery_wrapped_dek: str = Field(min_length=12, max_length=2048)
    check_blob: str = Field(min_length=12, max_length=2048)


@router.get("/journal")
async def get_journal_key(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    row = (
        await db.execute(select(UserKey).where(UserKey.user_id == user.id))
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No encryption key set.")
    return {
        "wrapped_dek": row.wrapped_dek,
        "salt": row.salt,
        "kdf": row.kdf,
        "kdf_params": row.kdf_params,
        "recovery_wrapped_dek": row.recovery_wrapped_dek,
        "check_blob": row.check_blob,
        "rotated_at": row.rotated_at.isoformat() if row.rotated_at else None,
    }


@router.put("/journal")
async def put_journal_key(
    body: JournalKeyPutRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    row = (
        await db.execute(select(UserKey).where(UserKey.user_id == user.id))
    ).scalar_one_or_none()
    if row is None:
        row = UserKey(
            user_id=user.id,
            wrapped_dek=body.wrapped_dek,
            salt=body.salt,
            kdf=body.kdf,
            kdf_params=body.kdf_params,
            recovery_wrapped_dek=body.recovery_wrapped_dek,
            check_blob=body.check_blob,
        )
        db.add(row)
    else:
        row.wrapped_dek = body.wrapped_dek
        row.salt = body.salt
        row.kdf = body.kdf
        row.kdf_params = body.kdf_params
        row.recovery_wrapped_dek = body.recovery_wrapped_dek
        row.check_blob = body.check_blob
        row.rotated_at = utcnow()
    await db.commit()
    await db.refresh(row)
    return {
        "wrapped_dek": row.wrapped_dek,
        "salt": row.salt,
        "kdf": row.kdf,
        "kdf_params": row.kdf_params,
        "recovery_wrapped_dek": row.recovery_wrapped_dek,
        "check_blob": row.check_blob,
        "rotated_at": row.rotated_at.isoformat() if row.rotated_at else None,
    }
