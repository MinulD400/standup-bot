"""The only part of the app meant to be reachable from the internet: receives Recall.ai transcripts.

Run beside the backend, then publish port 8001 (not 8000):
    python -m uvicorn app.listener:create_listener --factory --port 8001 --no-access-log

It waits until a speaker pauses, then hands the whole turn to the backend. Transcript text is held
in memory only and is never logged.

The secret token in the address is what keeps strangers out. Before real use, also verify Recall's
request signature.
"""
from __future__ import annotations

import hmac
import logging
import os
import threading
from typing import Any, Callable

import httpx
from fastapi import FastAPI, HTTPException

from app.config import load_dotenv
from app.integrations.recall_client import BOT_NAME

log = logging.getLogger("dsa.listener")

PAUSE_SECONDS = 2.5  # silence that ends a turn

Forward = Callable[[str, str | None, str], None]


class TurnBuffer:
    """Joins the pieces of one person's speech and forwards them after a pause."""

    def __init__(
        self, forward: Forward, pause: float = PAUSE_SECONDS, on_start: Callable[[str], None] | None = None
    ) -> None:
        self._on_start = on_start
        self._interrupted: set[tuple[str, str]] = set()
        self._forward = forward
        self._pause = pause
        self._lock = threading.Lock()
        self._turns: dict[tuple[str, str], list[str]] = {}
        self._timers: dict[tuple[str, str], threading.Timer] = {}

    def add(self, meeting_id: str, speaker: str, text: str, final: bool) -> None:
        key = (meeting_id, speaker)
        with self._lock:
            parts = self._turns.setdefault(key, [])
            if final:
                parts.append(text)
            # Partial results only show the person is still talking, so they restart the wait.
            if key in self._timers:
                self._timers.pop(key).cancel()
            timer = threading.Timer(self._pause, self._flush, args=(key,))
            timer.daemon = True
            self._timers[key] = timer
            timer.start()
            # Two words or more, so a cough or a stray "um" does not cut the bot off.
            started = key not in self._interrupted and len(text.split()) >= 2
            if started:
                self._interrupted.add(key)
        if started and self._on_start:
            threading.Thread(target=self._on_start, args=(meeting_id,), daemon=True).start()

    def _flush(self, key: tuple[str, str]) -> None:
        with self._lock:
            parts = self._turns.pop(key, [])
            self._timers.pop(key, None)
            self._interrupted.discard(key)
        if parts:
            meeting_id, speaker = key
            self._forward(meeting_id, speaker or None, " ".join(parts))


def backend_forwarder(base_url: str, secret: str) -> Forward:
    def forward(meeting_id: str, speaker: str | None, text: str) -> None:
        try:
            response = httpx.post(
                f"{base_url}/api/meetings/{meeting_id}/heard",
                json={"speaker": speaker, "text": text},
                headers={"X-Adapter-Key": secret} if secret else {},
                timeout=90.0,
            )
            log.warning("Heard a turn; backend replied HTTP %s", response.status_code)
        except httpx.HTTPError as exc:
            log.warning("Could not reach the backend (%s)", type(exc).__name__)

    return forward


def backend_interrupter(base_url: str, secret: str) -> Callable[[str], None]:
    def interrupt(meeting_id: str) -> None:
        try:
            httpx.post(
                f"{base_url}/api/meetings/{meeting_id}/user-speaking",
                headers={"X-Adapter-Key": secret} if secret else {},
                timeout=20.0,
            )
        except httpx.HTTPError as exc:
            log.warning("Could not reach the backend (%s)", type(exc).__name__)

    return interrupt


def create_listener(token: str | None = None, buffer: TurnBuffer | None = None) -> FastAPI:
    if token is None:
        load_dotenv()
        token = os.environ.get("DSA_WEBHOOK_TOKEN", "").strip()
    if len(token) < 20:
        raise RuntimeError("Set DSA_WEBHOOK_TOKEN in .env to a long random value.")
    if buffer is None:
        backend = os.environ.get("DSA_BACKEND_URL", "http://127.0.0.1:8000")
        secret = os.environ.get("ADAPTER_SHARED_SECRET", "").strip()
        buffer = TurnBuffer(backend_forwarder(backend, secret), on_start=backend_interrupter(backend, secret))
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @app.post("/recall/{supplied}/{meeting_id}")
    def receive(supplied: str, meeting_id: str, event: dict[str, Any]):
        if not hmac.compare_digest(supplied.encode(), token.encode()):
            raise HTTPException(status_code=404)
        kind = event.get("event")
        if kind not in ("transcript.data", "transcript.partial_data") or not meeting_id.isalnum():
            return {"ok": True}
        data = ((event.get("data") or {}).get("data")) or {}
        speaker = ((data.get("participant") or {}).get("name")) or ""
        text = " ".join(str(w.get("text", "")) for w in data.get("words") or []).strip()
        if text and speaker != BOT_NAME:
            buffer.add(meeting_id, speaker, text, final=kind == "transcript.data")
        return {"ok": True}

    return app
