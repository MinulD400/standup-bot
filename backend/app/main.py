"""DSA - Daily Standup Assistant backend (FastAPI). Run: uvicorn app.main:app --reload"""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app import auth
from app.api import jira, meetings, participants, reports, room
from app.config import get_settings
from app.services.container import Container, build_container
from app.services.errors import ConflictError, NotFoundError, ServiceUnavailableError

# Output of `npm run build`. When present, this service also serves the dashboard.
_DASHBOARD = Path(__file__).resolve().parents[2] / "frontend" / "dist"


class _CachedFiles(StaticFiles):
    """Built files have a new name whenever they change, so browsers may keep them; the page itself is rechecked."""

    async def get_response(self, path: str, scope):
        response = await super().get_response(path, scope)
        hashed = path.replace("\\", "/").startswith("assets/")
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if hashed else "no-cache"
        return response


def create_app(container: Container | None = None) -> FastAPI:
    container = container or build_container(get_settings())
    app = FastAPI(title="DSA - Daily Standup Assistant", version="0.1.0")
    app.state.container = container

    app.state.auth = auth.AuthState()
    app.add_middleware(auth.DashboardGuard)
    app.add_middleware(GZipMiddleware, minimum_size=1000)  # matters over a slow tunnel
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(container.settings.cors_origins),
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(NotFoundError)
    async def _not_found(_: Request, exc: NotFoundError):
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    @app.exception_handler(ConflictError)
    async def _conflict(_: Request, exc: ConflictError):
        return JSONResponse(status_code=409, content={"detail": str(exc)})

    @app.exception_handler(ServiceUnavailableError)
    async def _unavailable(_: Request, exc: ServiceUnavailableError):
        return JSONResponse(status_code=503, content={"detail": str(exc)})

    @app.get("/api/health")
    def health():
        s = container.settings
        return {
            "status": "ok",
            "jira_configured": s.jira_configured,
            "jira_read_only": True,
            "teams_adapter_configured": container.adapter.configured,
            "ai": "llm" if s.llm_api_key else "rule-based",
            "persist_reports": s.persist_reports,
            "voice": None if container.voice is None else container.voice.usage,
            "simulation_enabled": s.enable_simulation,
        }

    for router in (participants.router, jira.router, meetings.router, meetings.ws_router, reports.router, room.router, room.ws_router, auth.router):
        app.include_router(router)
    # Mounted last so /api and /ws take priority over static files.
    if _DASHBOARD.is_dir():
        app.mount("/", _CachedFiles(directory=_DASHBOARD, html=True), name="dashboard")
    return app


# Run with:  uvicorn app.main:create_app --factory --reload
