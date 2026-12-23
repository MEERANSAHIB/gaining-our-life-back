"""Accountability squad service — single audited cross-user read boundary via system_session (F3)."""

from __future__ import annotations

import hashlib
import json
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.database import system_session
from app.exceptions import AppError
from app.models.detox import DetoxLap, DetoxTimer
from app.models.squads import Squad, SquadEvent, SquadMember
from app.models.user import User
from app.schemas.squads import (
    SquadMemberStatusOut,
    SquadStatusOut,
    SquadSummaryOut,
)
from app.services.push_service import send_to_user_devices
from app.services.settings_service import resolve_zoneinfo

# Crockford base32 without confusing 0/O/1/I.
CROCKFORD_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"
MAX_SQUADS_PER_USER = 3
MAX_MEMBERS_PER_SQUAD = 8


def generate_invite_code() -> str:
    return "".join(secrets.choice(CROCKFORD_ALPHABET) for _ in range(6))


def _invite_url(settings: Settings, code: str) -> str:
    base = settings.frontend_url.rstrip("/")
    return f"{base}/join/{code}"


def _clean_name(name: str) -> str:
    cleaned = "".join(ch for ch in name if ch.isprintable()).strip()[:40]
    if len(cleaned) < 2:
        raise AppError(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Squad name must be at least 2 printable characters.",
        )
    return cleaned


async def _require_membership(
    db: AsyncSession, squad_id: uuid.UUID, user_id: uuid.UUID
) -> tuple[Squad, SquadMember]:
    squad = (await db.execute(select(Squad).where(Squad.id == squad_id))).scalar_one_or_none()
    member = (
        await db.execute(
            select(SquadMember).where(
                SquadMember.squad_id == squad_id,
                SquadMember.user_id == user_id,
            )
        )
    ).scalar_one_or_none()
    if squad is None or member is None:
        # Always 404 for non-members to avoid leaking squad existence.
        raise AppError(status_code=status.HTTP_404_NOT_FOUND, detail="Squad not found.")
    return squad, member


async def create_squad(
    user_id: uuid.UUID,
    name: str,
    settings: Settings,
) -> SquadSummaryOut:
    cleaned_name = _clean_name(name)
    async with system_session() as db:
        count = int(
            (
                await db.execute(
                    select(func.count(SquadMember.squad_id)).where(SquadMember.user_id == user_id)
                )
            ).scalar_one()
            or 0
        )
        if count >= MAX_SQUADS_PER_USER:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"You can belong to at most {MAX_SQUADS_PER_USER} squads.",
            )

        user_tz = (
            await db.execute(select(User.timezone).where(User.id == user_id))
        ).scalar_one_or_none() or "Asia/Kolkata"

        code = generate_invite_code()
        while (
            await db.execute(select(Squad.id).where(Squad.invite_code == code))
        ).scalar_one_or_none() is not None:
            code = generate_invite_code()

        squad = Squad(
            name=cleaned_name,
            invite_code=code,
            created_by=user_id,
            timezone=user_tz,
            streak_days=0,
        )
        db.add(squad)
        await db.flush()

        member = SquadMember(
            squad_id=squad.id,
            user_id=user_id,
            role="owner",
            share_level="time",
        )
        db.add(member)
        db.add(
            SquadEvent(
                squad_id=squad.id,
                actor_id=user_id,
                kind="created",
                payload={"name": cleaned_name},
            )
        )
        await db.commit()
        await db.refresh(squad)
        return SquadSummaryOut(
            id=squad.id,
            name=squad.name,
            invite_code=squad.invite_code,
            invite_url=_invite_url(settings, squad.invite_code),
            role="owner",
            share_level="time",
            member_count=1,
            streak_days=squad.streak_days,
            created_at=squad.created_at,
        )


async def list_my_squads(user_id: uuid.UUID, settings: Settings) -> list[SquadSummaryOut]:
    async with system_session() as db:
        rows = (
            await db.execute(
                select(Squad, SquadMember)
                .join(SquadMember, SquadMember.squad_id == Squad.id)
                .where(SquadMember.user_id == user_id)
                .order_by(Squad.created_at.desc())
            )
        ).all()
        out: list[SquadSummaryOut] = []
        for squad, member in rows:
            member_count = int(
                (
                    await db.execute(
                        select(func.count(SquadMember.user_id)).where(
                            SquadMember.squad_id == squad.id
                        )
                    )
                ).scalar_one()
                or 0
            )
            out.append(
                SquadSummaryOut(
                    id=squad.id,
                    name=squad.name,
                    invite_code=squad.invite_code,
                    invite_url=_invite_url(settings, squad.invite_code),
                    role=member.role,
                    share_level=member.share_level,
                    member_count=member_count,
                    streak_days=squad.streak_days,
                    created_at=squad.created_at,
                )
            )
        return out


async def join_squad(user_id: uuid.UUID, raw_code: str, settings: Settings) -> SquadSummaryOut:
    code = raw_code.strip().upper()
    async with system_session() as db:
        squad = (
            await db.execute(select(Squad).where(Squad.invite_code == code))
        ).scalar_one_or_none()
        if squad is None:
            raise AppError(status_code=status.HTTP_404_NOT_FOUND, detail="Invalid invite code.")

        already = (
            await db.execute(
                select(SquadMember).where(
                    SquadMember.squad_id == squad.id,
                    SquadMember.user_id == user_id,
                )
            )
        ).scalar_one_or_none()
        if already is not None:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                detail="You are already in this squad.",
            )

        user_squads = int(
            (
                await db.execute(
                    select(func.count(SquadMember.squad_id)).where(SquadMember.user_id == user_id)
                )
            ).scalar_one()
            or 0
        )
        if user_squads >= MAX_SQUADS_PER_USER:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"You can belong to at most {MAX_SQUADS_PER_USER} squads.",
            )

        member_count = int(
            (
                await db.execute(
                    select(func.count(SquadMember.user_id)).where(SquadMember.squad_id == squad.id)
                )
            ).scalar_one()
            or 0
        )
        if member_count >= MAX_MEMBERS_PER_SQUAD:
            raise AppError(
                status_code=status.HTTP_409_CONFLICT,
                detail="This squad is full.",
            )

        db.add(
            SquadMember(
                squad_id=squad.id,
                user_id=user_id,
                role="member",
                share_level="time",
            )
        )
        db.add(SquadEvent(squad_id=squad.id, actor_id=user_id, kind="joined", payload={}))
        await db.commit()
        return SquadSummaryOut(
            id=squad.id,
            name=squad.name,
            invite_code=squad.invite_code,
            invite_url=_invite_url(settings, squad.invite_code),
            role="member",
            share_level="time",
            member_count=member_count + 1,
            streak_days=squad.streak_days,
            created_at=squad.created_at,
        )


async def member_status(
    squad_id: uuid.UUID,
    caller_id: uuid.UUID,
    settings: Settings,
) -> tuple[SquadStatusOut, str]:
    """Audited cross-user reader returning strictly share_level-permitted fields plus ETag."""
    async with system_session() as db:
        squad, _ = await _require_membership(db, squad_id, caller_id)
        rows = (
            await db.execute(
                select(SquadMember, User, DetoxTimer)
                .join(User, User.id == SquadMember.user_id)
                .outerjoin(DetoxTimer, DetoxTimer.user_id == SquadMember.user_id)
                .where(SquadMember.squad_id == squad_id)
                .order_by(SquadMember.joined_at.asc())
            )
        ).all()

        tz = resolve_zoneinfo(squad.timezone)
        local_day_start = datetime.now(tz=tz).replace(hour=0, minute=0, second=0, microsecond=0)
        day_start_ms = int(local_day_start.astimezone(UTC).timestamp() * 1000)

        members_out: list[SquadMemberStatusOut] = []
        for member, user, timer in rows:
            relapses_today: int | None = None
            urges_defeated: int | None = None

            if member.share_level in {"relapses", "urges"}:
                relapses_today = int(
                    (
                        await db.execute(
                            select(func.count(DetoxLap.id)).where(
                                DetoxLap.user_id == user.id,
                                DetoxLap.relapsed_at_ms >= day_start_ms,
                            )
                        )
                    ).scalar_one()
                    or 0
                )
            if member.share_level == "urges":
                urges_defeated = timer.urges_defeated if timer is not None else 0

            members_out.append(
                SquadMemberStatusOut(
                    user_id=user.id,
                    display_name=user.display_name,
                    avatar_url=user.avatar_url,
                    role=member.role,
                    share_level=member.share_level,
                    is_running=bool(timer.is_running) if timer is not None else False,
                    current_lap_start_ms=timer.current_lap_start_ms if timer is not None else None,
                    accumulated_ms=timer.accumulated_ms if timer is not None else 0,
                    relapses_today=relapses_today,
                    urges_defeated=urges_defeated,
                )
            )

        out = SquadStatusOut(
            id=squad.id,
            name=squad.name,
            invite_code=squad.invite_code,
            invite_url=_invite_url(settings, squad.invite_code),
            streak_days=squad.streak_days,
            members=members_out,
        )
        etag = '"' + hashlib.sha256(
            json.dumps(out.model_dump(mode="json"), sort_keys=True).encode("utf-8")
        ).hexdigest()[:16] + '"'
        return out, etag


async def list_feed(
    squad_id: uuid.UUID,
    caller_id: uuid.UUID,
    before: datetime | None = None,
) -> list[dict[str, object]]:
    async with system_session() as db:
        await _require_membership(db, squad_id, caller_id)
        stmt = (
            select(SquadEvent)
            .where(SquadEvent.squad_id == squad_id)
            .order_by(SquadEvent.created_at.desc())
            .limit(30)
        )
        if before is not None:
            stmt = stmt.where(SquadEvent.created_at < before)
        events = list((await db.execute(stmt)).scalars().all())

        current_ids = set(
            (
                await db.execute(
                    select(SquadMember.user_id).where(SquadMember.squad_id == squad_id)
                )
            )
            .scalars()
            .all()
        )
        name_rows = (
            await db.execute(select(User.id, User.display_name).where(User.id.in_(current_ids)))
        ).all()
        names = {uid: dname for uid, dname in name_rows}

        return [
            {
                "id": ev.id,
                "kind": ev.kind,
                "actor_name": (
                    names.get(ev.actor_id, "Former member") if ev.actor_id else "Former member"
                ),
                "target_name": (
                    names.get(ev.target_id, "Former member") if ev.target_id else None
                ),
                "payload": ev.payload or {},
                "created_at": ev.created_at,
            }
            for ev in events
        ]


async def send_cheer(
    squad_id: uuid.UUID,
    actor_id: uuid.UUID,
    to_user_id: uuid.UUID,
    preset: str,
    settings: Settings,
) -> None:
    async with system_session() as db:
        squad, _ = await _require_membership(db, squad_id, actor_id)
        await _require_membership(db, squad_id, to_user_id)
        actor_name = (
            await db.execute(select(User.display_name).where(User.id == actor_id))
        ).scalar_one_or_none() or "A squadmate"

        db.add(
            SquadEvent(
                squad_id=squad.id,
                actor_id=actor_id,
                target_id=to_user_id,
                kind="cheer",
                payload={"preset": preset},
            )
        )
        await db.commit()
        await send_to_user_devices(
            db,
            settings,
            to_user_id,
            title=f"{actor_name} cheered you on",
            body=preset,
            data={"action": "open", "squad_id": str(squad_id)},
        )


async def send_nudge(
    squad_id: uuid.UUID,
    actor_id: uuid.UUID,
    to_user_id: uuid.UUID,
    settings: Settings,
) -> None:
    async with system_session() as db:
        squad, _ = await _require_membership(db, squad_id, actor_id)
        await _require_membership(db, squad_id, to_user_id)
        since = datetime.now(UTC) - timedelta(hours=24)
        recent = (
            await db.execute(
                select(SquadEvent.id).where(
                    SquadEvent.squad_id == squad_id,
                    SquadEvent.actor_id == actor_id,
                    SquadEvent.target_id == to_user_id,
                    SquadEvent.kind == "nudge",
                    SquadEvent.created_at >= since,
                )
            )
        ).scalar_one_or_none()
        if recent is not None:
            raise AppError(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="You can nudge each squadmate once per day.",
            )

        actor_name = (
            await db.execute(select(User.display_name).where(User.id == actor_id))
        ).scalar_one_or_none() or "A squadmate"

        db.add(
            SquadEvent(
                squad_id=squad.id,
                actor_id=actor_id,
                target_id=to_user_id,
                kind="nudge",
                payload={},
            )
        )
        await db.commit()
        await send_to_user_devices(
            db,
            settings,
            to_user_id,
            title=f"{actor_name} is thinking of you",
            body="Stay steady on your lap today.",
            data={"action": "open", "squad_id": str(squad_id)},
            high_priority=True,
        )


async def update_my_membership(
    squad_id: uuid.UUID,
    user_id: uuid.UUID,
    share_level: str | None,
    muted_until: datetime | None,
) -> None:
    async with system_session() as db:
        _, member = await _require_membership(db, squad_id, user_id)
        if share_level is not None:
            member.share_level = share_level
        if muted_until is not None:
            member.muted_until = muted_until
        await db.commit()


async def leave_squad(squad_id: uuid.UUID, user_id: uuid.UUID) -> None:
    async with system_session() as db:
        squad, member = await _require_membership(db, squad_id, user_id)
        was_owner = member.role == "owner"
        await db.delete(member)
        await db.flush()

        remaining = list(
            (
                await db.execute(
                    select(SquadMember)
                    .where(SquadMember.squad_id == squad_id)
                    .order_by(SquadMember.joined_at.asc())
                )
            )
            .scalars()
            .all()
        )
        if not remaining:
            await db.delete(squad)
        elif was_owner:
            remaining[0].role = "owner"
            squad.created_by = remaining[0].user_id
        await db.commit()


async def rotate_invite_code(
    squad_id: uuid.UUID, user_id: uuid.UUID, settings: Settings
) -> dict[str, str]:
    async with system_session() as db:
        squad, member = await _require_membership(db, squad_id, user_id)
        if member.role != "owner":
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the squad owner can rotate the invite code.",
            )
        code = generate_invite_code()
        while (
            await db.execute(select(Squad.id).where(Squad.invite_code == code))
        ).scalar_one_or_none() is not None:
            code = generate_invite_code()
        squad.invite_code = code
        await db.commit()
        return {"invite_code": code, "invite_url": _invite_url(settings, code)}


async def remove_member(squad_id: uuid.UUID, caller_id: uuid.UUID, target_uid: uuid.UUID) -> None:
    async with system_session() as db:
        _, caller = await _require_membership(db, squad_id, caller_id)
        if caller.role != "owner":
            raise AppError(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the squad owner can remove members.",
            )
        if caller_id == target_uid:
            raise AppError(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Use leave to remove yourself from the squad.",
            )
        await db.execute(
            delete(SquadMember).where(
                SquadMember.squad_id == squad_id,
                SquadMember.user_id == target_uid,
            )
        )
        await db.commit()
