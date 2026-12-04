"""Client for the C#/.NET Teams voice adapter's internal API."""
from __future__ import annotations

from typing import Any

import httpx


class AdapterNotConfigured(Exception):
    pass


class AdapterError(Exception):
    pass


class TeamsAdapterClient:
    def __init__(self, base_url: str, shared_secret: str = "", transport: httpx.BaseTransport | None = None) -> None:
        self._base_url = base_url.rstrip("/")
        self._secret = shared_secret
        self._transport = transport

    @property
    def configured(self) -> bool:
        return bool(self._base_url)

    def _post(self, path: str, payload: dict[str, Any]) -> dict[str, Any]:
        if not self.configured:
            raise AdapterNotConfigured("The Teams adapter is not configured (set TEAMS_ADAPTER_URL).")
        headers = {"X-Adapter-Key": self._secret} if self._secret else {}
        try:
            with httpx.Client(base_url=self._base_url, headers=headers, transport=self._transport, timeout=20.0) as client:
                response = client.post(path, json=payload)
        except httpx.HTTPError as exc:
            raise AdapterError(f"Could not reach the Teams adapter: {exc}") from exc
        if response.status_code >= 400:
            raise AdapterError(f"Teams adapter returned HTTP {response.status_code}: {response.text[:200]}")
        return response.json() if response.content else {}

    def request_join(self, meeting_id: str, join_url: str) -> dict[str, Any]:
        return self._post("/api/calls/join", {"meetingId": meeting_id, "joinUrl": join_url})

    def speak(self, call_id: str, text: str) -> None:
        self._post(f"/api/calls/{call_id}/say", {"text": text})

    def leave(self, call_id: str) -> None:
        self._post(f"/api/calls/{call_id}/leave", {})
