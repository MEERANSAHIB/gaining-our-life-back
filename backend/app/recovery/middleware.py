"""Maintenance mode middleware allowing read-only or full-down degradation (L13)."""

from __future__ import annotations

from collections.abc import Awaitable, Callable

from fastapi import Request, Response, status
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.config import Settings

WRITE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


class MaintenanceModeMiddleware(BaseHTTPMiddleware):
    """Block mutations in `read_only` mode or non-health endpoints in `down` mode."""

    def __init__(self, app: object, settings: Settings) -> None:
        super().__init__(app)  # type: ignore[arg-type]
        self.settings = settings

    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        mode = self.settings.maintenance_mode
        path = request.url.path
        if path in {"/health", "/ready"} or mode == "normal":
            return await call_next(request)

        if mode == "down":
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={"detail": "LifeBack is temporarily down for maintenance. Please retry shortly."},
                headers={"Retry-After": "120"},
            )

        if mode == "read_only" and request.method in WRITE_METHODS:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={"detail": "LifeBack is temporarily in read-only mode during maintenance."},
                headers={"Retry-After": "60"},
            )

        return await call_next(request)
