"""Natural voice for the web portal through Groq's speech API.

Privacy: the assistant's own lines (which can include ticket titles) are sent to the provider.
"""
from __future__ import annotations

import httpx

from app.integrations.http import kept_open


KEPT_LINES = 60  # roughly 12 MB of audio


class Voice:
    def __init__(self, api_key: str, base_url: str, model: str, voice: str, transport: httpx.BaseTransport | None = None) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._voice = voice
        self._http = kept_open(30.0, transport)
        # What the provider said last time, for the Settings page. Empty until the voice has been used.
        self.usage: dict[str, str | int] = {}
        self._made: dict[str, bytes] = {}  # recent lines, so that a repeated one is not paid for twice

    def synthesize(self, text: str) -> bytes:
        """WAV audio for one short piece of text (the model accepts at most 200 characters)."""
        if text in self._made:
            return self._made[text]
        response = self._http.post(
            f"{self._base_url}/audio/speech",
            headers={"Authorization": f"Bearer {self._api_key}"},
            json={"model": self._model, "voice": self._voice, "input": text, "response_format": "wav"},
        )
        self._note_usage(response)
        response.raise_for_status()
        if len(self._made) >= KEPT_LINES:
            self._made.pop(next(iter(self._made)), None)  # the oldest
        self._made[text] = response.content
        return response.content

    def _note_usage(self, response: httpx.Response) -> None:
        usage: dict[str, str | int] = {}
        for name, header in (("requests_left", "x-ratelimit-remaining-requests"),
                             ("requests_limit", "x-ratelimit-limit-requests")):
            value = response.headers.get(header, "")
            if value.isdigit():
                usage[name] = int(value)
        if response.status_code >= 400:
            try:
                usage["error"] = str(response.json()["error"]["code"])[:60]
            except Exception:
                usage["error"] = f"HTTP {response.status_code}"
        self.usage = usage
