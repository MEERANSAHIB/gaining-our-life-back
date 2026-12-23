"""Accountability squad endpoints with ETag polling and rate limits (F3)."""

from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user
from app.limits.service import enforce_rate_limit, get_client_ip
from app.models.user import User
from app.schemas.squads import (
    CheerRequest,
    NudgeRequest,
    SquadCreateRequest,
    SquadEventOut,
    SquadJoinRequest,
    SquadMemberPatchRequest,
    SquadStatusOut,
    SquadSummaryOut,
)
from app.services import squad_service

router = APIRouter(prefix="/squads", tags=["squads"])


@router.post("", response_model=SquadSummaryOut, status_code=status.HTTP_201_CREATED)
async def create_squad(
    body: SquadCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SquadSummaryOut:
    await enforce_rate_limit(db, f"squad_create:{user.id}", limit=10, window_seconds=3600, settings=settings)
    return await squad_service.create_squad(user.id, body.name, settings)


@router.get("", response_model=list[SquadSummaryOut])
async def list_squads(
    user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> list[SquadSummaryOut]:
    return await squad_service.list_my_squads(user.id, settings)


@router.post("/join", response_model=SquadSummaryOut)
async def join_squad(
    body: SquadJoinRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SquadSummaryOut:
    ip = get_client_ip(request)
    await enforce_rate_limit(db, f"squad_join:{ip}", limit=5, window_seconds=3600, settings=settings)
    return await squad_service.join_squad(user.id, body.code, settings)


@router.get("/{squad_id}/status", response_model=SquadStatusOut)
async def read_squad_status(
    squad_id: uuid.UUID,
    response: Response,
    if_none_match: str | None = Header(default=None, alias="If-None-Match"),
    user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> SquadStatusOut | Response:
    data, etag = await squad_service.member_status(squad_id, user.id, settings)
    if if_none_match and if_none_match == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers={"ETag": etag})
    response.headers["ETag"] = etag
    return data


@router.get("/{squad_id}/feed", response_model=list[SquadEventOut])
async def read_squad_feed(
    squad_id: uuid.UUID,
    before: datetime | None = Query(default=None),
    user: User = Depends(get_current_user),
) -> list[SquadEventOut]:
    rows = await squad_service.list_feed(squad_id, user.id, before=before)
    return [SquadEventOut.model_validate(r) for r in rows]


@router.post("/{squad_id}/cheer", status_code=status.HTTP_204_NO_CONTENT)
async def cheer_member(
    squad_id: uuid.UUID,
    body: CheerRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> None:
    await enforce_rate_limit(db, f"squad_cheer:{user.id}", limit=20, window_seconds=60, settings=settings)
    await squad_service.send_cheer(squad_id, user.id, body.to_user_id, body.preset, settings)


@router.post("/{squad_id}/nudge", status_code=status.HTTP_204_NO_CONTENT)
async def nudge_member(
    squad_id: uuid.UUID,
    body: NudgeRequest,
    user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> None:
    await squad_service.send_nudge(squad_id, user.id, body.to_user_id, settings)


@router.patch("/{squad_id}/me", status_code=status.HTTP_204_NO_CONTENT)
async def patch_my_squad_prefs(
    squad_id: uuid.UUID,
    body: SquadMemberPatchRequest,
    user: User = Depends(get_current_user),
) -> None:
    await squad_service.update_my_membership(squad_id, user.id, body.share_level, body.muted_until)


@router.post("/{squad_id}/leave", status_code=status.HTTP_204_NO_CONTENT)
async def leave_squad(
    squad_id: uuid.UUID,
    user: User = Depends(get_current_user),
) -> None:
    await squad_service.leave_squad(squad_id, user.id)


@router.post("/{squad_id}/invite/rotate")
async def rotate_invite(
    squad_id: uuid.UUID,
    user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> dict[str, str]:
    return await squad_service.rotate_invite_code(squad_id, user.id, settings)


@router.delete("/{squad_id}/members/{uid}", status_code=status.HTTP_204_NO_CONTENT)
async def kick_member(
    squad_id: uuid.UUID,
    uid: uuid.UUID,
    user: User = Depends(get_current_user),
) -> None:
    await squad_service.remove_member(squad_id, user.id, uid)
