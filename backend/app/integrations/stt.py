"""Speech to text through an OpenAI-compatible transcription API (Groq Whisper by default).

Privacy: the recorded audio is sent to the configured provider. It is never written to disk here.
"""
from __future__ import annotations

import httpx

from app.integrations.http import kept_open


class TranscriptionError(Exception):
    pass


class Transcriber:
    def __init__(self, api_key: str, base_url: str, model: str, transport: httpx.BaseTransport | None = None) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._model = model
        self._http = kept_open(60.0, transport)  # kept open between answers

    def transcribe(self, audio: bytes, content_type: str, hint: str = "") -> str:
        extension = "mp4" if "mp4" in content_type else "ogg" if "ogg" in content_type else "webm"
        data = {"model": self._model, "language": "en", "temperature": "0"}
        if hint:
            data["prompt"] = hint  # helps with ticket keys such as ABC-123
        try:
            response = self._http.post(
                f"{self._base_url}/audio/transcriptions",
                headers={"Authorization": f"Bearer {self._api_key}"},
                data=data,
                files={"file": (f"speech.{extension}", audio, content_type)},
            )
            response.raise_for_status()
            return str(response.json().get("text", "")).strip()
        except (httpx.HTTPError, ValueError) as exc:
            status = getattr(getattr(exc, "response", None), "status_code", "")
            raise TranscriptionError(f"Speech recognition failed ({type(exc).__name__} {status}).".replace(" )", ")")) from exc
