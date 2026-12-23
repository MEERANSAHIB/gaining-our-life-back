"""Shareable milestone card links & public OG preview endpoints (F11)."""

from __future__ import annotations

import html
import io
import secrets
import struct
import uuid
import zlib
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.database import get_db, system_session
from app.dependencies import get_current_user
from app.limits.service import enforce_rate_limit
from app.models.detox import DetoxLap
from app.models.share import ShareLink
from app.models.user import User, utcnow

api_router = APIRouter(prefix="/share-links", tags=["share"])
public_router = APIRouter(prefix="/s", tags=["share-public"])


class ShareLinkCreateRequest(BaseModel):
    kind: Literal["milestone", "lap"]
    lap_id: uuid.UUID | None = None
    milestone_hours: int | None = Field(default=None, ge=1, le=87600)
    label: str = Field(default="", max_length=60)


class ShareLinkOut(BaseModel):
    token: str
    url: str
    kind: str
    snapshot: dict[str, Any]


def _render_fallback_png(width: int = 320, height: int = 168) -> bytes:
    """Zero-dependency valid PNG night-palette card (used when Pillow is not installed)."""
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        lamp_band = 52 <= y <= 62
        for x in range(width):
            if lamp_band and 40 <= x <= width - 40:
                rows.extend((242, 190, 74))  # lamp gold accent bar
            else:
                # subtle vertical gradient (#0B0F20 -> #151C36)
                t = y / max(1, height - 1)
                rows.extend((int(11 + 10 * t), int(15 + 13 * t), int(32 + 22 * t)))

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(rows)))
        + chunk(b"IEND", b"")
    )


def _render_og_png(title: str, subtitle: str) -> bytes:
    try:
        from PIL import Image, ImageDraw  # type: ignore[import-not-found]

        img = Image.new("RGB", (1200, 630), (11, 15, 32))
        draw = ImageDraw.Draw(img)
        draw.rectangle([72, 140, 220, 152], fill=(242, 190, 74))
        draw.text((72, 200), title[:48], fill=(230, 233, 244))
        draw.text((72, 270), subtitle[:72], fill=(167, 176, 201))
        draw.text((72, 520), "Gaining Our Life Back", fill=(242, 190, 74))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return buf.getvalue()
    except Exception:
        return _render_fallback_png()


@api_router.post("", response_model=ShareLinkOut, status_code=status.HTTP_201_CREATED)
async def create_share_link(
    body: ShareLinkCreateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ShareLinkOut:
    await enforce_rate_limit(db, f"share_create:{user.id}", limit=20, window_seconds=3600, settings=settings)

    snapshot: dict[str, Any]
    if body.kind == "lap" and body.lap_id is not None:
        lap = (
            await db.execute(
                select(DetoxLap).where(DetoxLap.id == body.lap_id, DetoxLap.user_id == user.id)
            )
        ).scalar_one_or_none()
        if lap is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lap not found.")
        # Strictly numeric/platform snapshot — zero journal text or notes ever exposed.
        snapshot = {
            "title": f"{float(lap.hours_avoided):.1f}h free",
            "subtitle": f"Clean lap completed (away from {lap.platform[:30]})",
            "hours_avoided": float(lap.hours_avoided),
            "platform": lap.platform[:30],
        }
    else:
        hrs = body.milestone_hours or 24
        label = body.label.strip()[:40] or f"{hrs}h milestone"
        snapshot = {
            "title": f"{label}",
            "subtitle": f"{hrs} hours social-media free on LifeBack",
            "milestone_hours": hrs,
        }

    token = secrets.token_urlsafe(7)[:10]
    png_bytes = _render_og_png(str(snapshot["title"]), str(snapshot["subtitle"]))
    row = ShareLink(
        token=token,
        user_id=user.id,
        kind=body.kind,
        snapshot=snapshot,
        png=png_bytes,
    )
    db.add(row)
    await db.commit()
    url = f"{settings.frontend_url.rstrip('/')}/s/{token}"
    return ShareLinkOut(token=token, url=url, kind=body.kind, snapshot=snapshot)


@api_router.delete("/{token}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_share_link(
    token: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    row = (
        await db.execute(
            select(ShareLink).where(ShareLink.token == token, ShareLink.user_id == user.id)
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Share link not found.")
    row.revoked_at = utcnow()
    await db.commit()


@public_router.get("/{token}.png")
async def read_share_png(token: str) -> Response:
    async with system_session() as db:
        row = (await db.execute(select(ShareLink).where(ShareLink.token == token))).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    if row.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This share link was revoked.")
    data = row.png or _render_fallback_png()
    return Response(
        content=data,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@public_router.get("/{token}", response_class=HTMLResponse)
async def read_share_page(token: str, settings: Settings = Depends(get_settings)) -> HTMLResponse:
    async with system_session() as db:
        row = (await db.execute(select(ShareLink).where(ShareLink.token == token))).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    if row.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This share link was revoked.")

    title = html.escape(str(row.snapshot.get("title") or "LifeBack milestone"), quote=True)
    desc = html.escape(str(row.snapshot.get("subtitle") or "Progress shared from LifeBack."), quote=True)
    base = settings.frontend_url.rstrip("/")
    og_img = html.escape(f"{base}/s/{token}.png", quote=True)
    home = html.escape(f"{base}/", quote=True)
    page = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} — Gaining Our Life Back</title>
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="{og_img}">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
<style>
body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:#0B0F20;color:#E6E9F4;font:16px/1.5 system-ui,sans-serif;text-align:center;padding:24px}}
a{{display:inline-block;margin-top:20px;padding:12px 22px;border-radius:999px;
background:#F2BE4A;color:#231800;font-weight:700;text-decoration:none}}
</style></head>
<body><main><h1>{title}</h1><p>{desc}</p><a href="{home}">Open LifeBack</a></main></body></html>"""
    return HTMLResponse(
        content=page,
        headers={"Cache-Control": "public, max-age=3600"},
    )
