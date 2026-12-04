"""Logins with passwords kept in .env.

  DSA_ADMIN_PASSWORD  protects the organiser dashboard and its API
  DSA_USERS           "Full Name=password;Other Name=password" for joining the meeting room
Either can be left empty, which leaves that part open (local development).
"""
from __future__ import annotations

import hmac
import secrets
import time

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from starlette.requests import HTTPConnection
from starlette.responses import JSONResponse

COOKIE = "dsa_session"
SESSION_SECONDS = 12 * 3600
MAX_FAILURES, LOCK_SECONDS = 5, 60


def parse_users(raw: str) -> dict[str, str]:
    users = {}
    for entry in raw.split(";"):
        name, separator, password = entry.partition("=")
        if separator and name.strip() and password.strip():
            users[name.strip()] = password.strip()
    return users


def matches(given: str, expected: str | None) -> bool:
    return bool(expected) and hmac.compare_digest(given.encode(), expected.encode())


class AuthState:
    """Dashboard sessions and failed attempts, in memory (a restart signs everyone out)."""

    def __init__(self) -> None:
        self.sessions: dict[str, float] = {}  # token -> expiry
        self._failures: dict[str, tuple[int, float]] = {}

    def check(self, who: str, given: str, expected: str | None) -> bool:
        count, since = self._failures.get(who, (0, 0.0))
        if count >= MAX_FAILURES:
            if time.monotonic() - since < LOCK_SECONDS:
                raise HTTPException(status_code=429, detail="Too many wrong passwords. Wait a minute.")
            count = 0
        if matches(given, expected):
            self._failures.pop(who, None)
            return True
        self._failures[who] = (count + 1, time.monotonic())
        return False

    def signed_in(self, token: str | None) -> bool:
        return bool(token) and self.sessions.get(token, 0) > time.time()


router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginIn(BaseModel):
    password: str = Field(max_length=200)


@router.get("/status")
def status(request: Request):
    required = bool(request.app.state.container.settings.admin_password)
    return {"required": required, "signed_in": not required or request.app.state.auth.signed_in(request.cookies.get(COOKIE))}


@router.post("/login", status_code=204)
def login(data: LoginIn, request: Request, response: Response):
    auth: AuthState = request.app.state.auth
    if not auth.check("admin", data.password, request.app.state.container.settings.admin_password):
        raise HTTPException(status_code=401, detail="Wrong password.")
    token = secrets.token_urlsafe(32)
    auth.sessions[token] = time.time() + SESSION_SECONDS
    https = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
    response.set_cookie(COOKIE, token, max_age=SESSION_SECONDS, httponly=True, samesite="strict", secure=https)


# The meeting room has its own login; everything else under /api and /ws belongs to the organiser.
_OPEN = ("/api/auth/", "/api/room", "/ws/room", "/api/health")
_ADAPTER = ("/heard", "/user-speaking", "/adapter-events")


class DashboardGuard:
    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket") and self._blocked(HTTPConnection(scope), scope["path"]):
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": 1008})
            else:
                await JSONResponse({"detail": "Sign in to the dashboard."}, status_code=401)(scope, receive, send)
            return
        await self.app(scope, receive, send)

    @staticmethod
    def _blocked(connection: HTTPConnection, path: str) -> bool:
        settings = connection.app.state.container.settings
        if not settings.admin_password or not path.startswith(("/api/", "/ws/")) or path.startswith(_OPEN):
            return False
        if path.endswith(_ADAPTER) and matches(connection.headers.get("x-adapter-key", ""), settings.adapter_shared_secret):
            return False
        return not connection.app.state.auth.signed_in(connection.cookies.get(COOKIE))
