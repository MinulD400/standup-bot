"""Joins a Teams meeting through Recall.ai and speaks into it.

Has the same interface as TeamsAdapterClient so the rest of the app does not care which is used.
Hearing the meeting needs a public listener address (see app/listener.py); without one the bot only
speaks and answers are typed in the dashboard.

Privacy: everything the bot says (including Jira ticket titles), the meeting recording and, when
listening, the transcript go to Recall.ai.
"""
from __future__ import annotations

import base64
import os
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Callable

import httpx

from app.integrations.teams_client import AdapterError, AdapterNotConfigured

BOT_NAME = "DSA (AI assistant)"
_TTS_SCRIPT =Path(__file__).with_name("tts.ps1")
_GREETING = "Hello, I am the D S A, an A I standup assistant. This meeting is being recorded."


def windows_tts(text: str) -> bytes:
    """Return MP3 audio for text using the voice built into Windows."""
    with tempfile.TemporaryDirectory() as folder:
        out = Path(folder) / "speech.mp3"
        try:
            subprocess.run(
                ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(_TTS_SCRIPT)],
                env={**os.environ, "DSA_TTS_TEXT": text, "DSA_TTS_OUT": str(out)},
                check=True,
                capture_output=True,
                timeout=60,
            )
            return out.read_bytes()
        except (OSError, subprocess.SubprocessError) as exc:
            raise AdapterError(f"Could not create speech audio: {exc}") from exc


class RecallClient:
    def __init__(
        self,
        api_key: str,
        region: str,
        synthesize: Callable[[str], bytes] = windows_tts,
        transport: httpx.BaseTransport | None = None,
        webhook_url: str = "",
        webhook_token: str = "",
    ) -> None:
        self._webhook_url = webhook_url.rstrip("/")
        self._webhook_token = webhook_token
        self._api_key = api_key
        self._region = region
        self._synthesize = synthesize
        self._transport = transport

    @property
    def configured(self) -> bool:
        return bool(self._api_key and self._region)

    def _post(self, path: str, payload: dict[str, Any] | None, method: str = "POST") -> dict[str, Any]:
        if not self.configured:
            raise AdapterNotConfigured("Recall.ai is not configured (set RECALL_API_KEY and RECALL_REGION).")
        try:
            with httpx.Client(
                base_url=f"https://{self._region}.recall.ai/api/v1",
                headers={"Authorization": f"Token {self._api_key}"},
                transport=self._transport,
                timeout=30.0,
            ) as client:
                response = client.request(method, path, json=payload)
        except httpx.HTTPError as exc:
            raise AdapterError(f"Could not reach Recall.ai: {exc}") from exc
        if response.status_code >= 400:
            raise AdapterError(f"Recall.ai returned HTTP {response.status_code}: {response.text[:300]}")
        return response.json() if response.content else {}

    def _clip(self, text: str) -> dict[str, str]:
        return {"kind": "mp3", "b64_data": base64.b64encode(self._synthesize(text)).decode("ascii")}

    def request_join(self, meeting_id: str, join_url: str) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "meeting_url": join_url,
            "bot_name": BOT_NAME,
            # Required by Recall before the output_audio endpoint can be used.
            "automatic_audio_output": {"in_call_recording": {"data": self._clip(_GREETING)}},
        }
        if self._webhook_url and self._webhook_token:
            payload["recording_config"] = {
                "transcript": {
                    "provider": {"recallai_streaming": {"mode": "prioritize_low_latency", "language_code": "en"}},
                    "diarization": {"use_separate_streams_when_available": True},
                },
                "realtime_endpoints": [
                    {
                        "type": "webhook",
                        "url": f"{self._webhook_url}/recall/{self._webhook_token}/{meeting_id}",
                        "events": ["transcript.data", "transcript.partial_data"],
                    }
                ],
            }
        return {"callId": self._post("/bot/", payload)["id"]}

    def speak(self, call_id: str, text: str) -> None:
        self._post(f"/bot/{call_id}/output_audio/", self._clip(text))

    def stop_speaking(self, call_id: str) -> None:
        self._post(f"/bot/{call_id}/output_audio/", None, method="DELETE")

    def leave(self, call_id: str) -> None:
        self._post(f"/bot/{call_id}/leave_call/", {})
