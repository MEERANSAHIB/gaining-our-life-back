"""FastAPI application entrypoint with strict 13-layer middleware & router wiring."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, get_settings
from app.exceptions import register_exception_handlers
from app.observability import RequestIdMiddleware, configure_logging, init_sentry
from app.recovery import MaintenanceModeMiddleware
from app.routers import (
    ai_coach,
    analytics,
    app_version,
    auth,
    coach,
    health,
    internal,
    jobs,
    journal,
    keys,
    laps,
    push,
    risk,
    screen_time,
    share,
    squads,
    sync,
    timer,
    urges,
    usage,
)
from app.routers import settings as settings_router
from app.security import SecurityHeadersMiddleware


def create_app(settings: Settings | None = None) -> FastAPI:
    s = settings or get_settings()
    configure_logging(s)
    init_sentry(s)

    app = FastAPI(
        title=s.app_name,
        version="2.0.0",
        docs_url=None if s.is_production else "/docs",
        redoc_url=None if s.is_production else "/redoc",
        openapi_url=None if s.is_production else "/openapi.json",
    )
    app.dependency_overrides[get_settings] = lambda: s

    # Middleware order: last added runs OUTERMOST (RequestId -> CORS -> Maintenance -> SecurityHeaders).
    app.add_middleware(SecurityHeadersMiddleware, settings=s)
    app.add_middleware(MaintenanceModeMiddleware, settings=s)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
        expose_headers=["X-Request-ID", "Retry-After"],
    )
    app.add_middleware(RequestIdMiddleware)

    register_exception_handlers(app)

    app.include_router(health.router)
    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(timer.router, prefix="/api/v1")
    app.include_router(laps.router, prefix="/api/v1")
    app.include_router(analytics.router, prefix="/api/v1")
    app.include_router(ai_coach.router, prefix="/api/v1")
    app.include_router(usage.router, prefix="/api/v1")
    app.include_router(jobs.router, prefix="/api/v1")
    app.include_router(settings_router.router, prefix="/api/v1")
    app.include_router(urges.router, prefix="/api/v1")
    app.include_router(screen_time.router, prefix="/api/v1")
    app.include_router(push.router, prefix="/api/v1")
    app.include_router(squads.router, prefix="/api/v1")
    app.include_router(share.api_router, prefix="/api/v1")
    app.include_router(share.public_router)
    app.include_router(journal.router, prefix="/api/v1")
    app.include_router(risk.router, prefix="/api/v1")
    app.include_router(coach.router, prefix="/api/v1")
    app.include_router(keys.router, prefix="/api/v1")
    app.include_router(sync.router, prefix="/api/v1")
    app.include_router(internal.router, prefix="/api/v1")
    app.include_router(app_version.router, prefix="/api/v1")

    return app


app = create_app()
