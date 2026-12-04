"""Natural voice for the web portal through Groq's speech API.

Privacy: the assistant's own lines (which can include ticket titles) are sent to the provider.
"""
from __future__ import annotations

import httpx


class Voice:
    def __init__(self, api_key: str, base_url: str, model: str, voice: str, transport: httpx.BaseTransport | None = None) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._voice = voice
        self._transport = transport

    def synthesize(self, text: str) -> bytes:
        """WAV audio for one short piece of text (the model accepts at most 200 characters)."""
        with httpx.Client(timeout=30.0, transport=self._transport) as client:
            response = client.post(
                f"{self._base_url}/audio/speech",
                headers={"Authorization": f"Bearer {self._api_key}"},
                json={"model": self._model, "voice": self._voice, "input": text, "response_format": "wav"},
            )
            response.raise_for_status()
            return response.content
