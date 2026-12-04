from __future__ import annotations

import hmac
from collections.abc import Iterator

from fastapi import Depends, Header, HTTPException, Request
from sqlalchemy.orm import Session

from app.services.container import Container


def get_container(request: Request) -> Container:
    return request.app.state.container


def get_db(container: Container = Depends(get_container)) -> Iterator[Session]:
    db = container.session_factory()
    try:
        yield db
    finally:
        db.close()


def require_adapter_key(
    container: Container = Depends(get_container),
    x_adapter_key: str | None = Header(default=None),
) -> None:
    """The Teams adapter authenticates with a shared secret (when one is configured)."""
    secret = container.settings.adapter_shared_secret
    if secret and not hmac.compare_digest(x_adapter_key or "", secret):
        raise HTTPException(status_code=401, detail="Invalid adapter key.")
