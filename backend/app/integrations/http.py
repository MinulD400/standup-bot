"""One shared way to build HTTP clients that stay connected between turns."""
from __future__ import annotations

import httpx

# The library's default drops an idle connection after 5 seconds, which is shorter than most answers.
KEEP_OPEN = httpx.Limits(max_keepalive_connections=10, keepalive_expiry=60.0)


def kept_open(timeout: float, transport: httpx.BaseTransport | None = None) -> httpx.Client:
    return httpx.Client(timeout=timeout, transport=transport, limits=KEEP_OPEN)
