"""Live dashboard events over WebSockets. Events carry state and progress only, never speech."""
from __future__ import annotations

import asyncio
import threading
from dataclasses import dataclass
from typing import Any


@dataclass
class Subscriber:
    queue: asyncio.Queue
    loop: asyncio.AbstractEventLoop


class EventHub:
    def __init__(self) -> None:
        self._subs: dict[str, list[Subscriber]] = {}
        self._lock = threading.Lock()

    def subscribe(self, meeting_id: str) -> Subscriber:
        sub = Subscriber(queue=asyncio.Queue(), loop=asyncio.get_running_loop())
        with self._lock:
            self._subs.setdefault(meeting_id, []).append(sub)
        return sub

    def unsubscribe(self, meeting_id: str, sub: Subscriber) -> None:
        with self._lock:
            if sub in self._subs.get(meeting_id, []):
                self._subs[meeting_id].remove(sub)

    def publish(self, meeting_id: str, event: dict[str, Any]) -> None:
        """Thread-safe: callable from sync request handlers running in the worker thread pool."""
        with self._lock:
            targets = list(self._subs.get(meeting_id, []))
        for sub in targets:
            try:
                sub.loop.call_soon_threadsafe(sub.queue.put_nowait, event)
            except RuntimeError:
                pass  # event loop already closed
