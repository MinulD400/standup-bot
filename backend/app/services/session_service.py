from __future__ import annotations

import threading
from dataclasses import dataclass, field

from app.agents.conversation_agent import ConversationAgent
from app.agents.standup_agent import StandupAgent


@dataclass
class StandupSession:
    meeting_id: str
    agent: StandupAgent | ConversationAgent
    lock: threading.Lock = field(default_factory=threading.Lock)


class SessionStore:
    """In-memory only. Structured updates live here until the organiser approves them."""

    def __init__(self) -> None:
        self._sessions: dict[str, StandupSession] = {}
        self._lock = threading.Lock()

    def put(self, session: StandupSession) -> None:
        with self._lock:
            self._sessions[session.meeting_id] = session

    def get(self, meeting_id: str) -> StandupSession | None:
        with self._lock:
            return self._sessions.get(meeting_id)

    def remove(self, meeting_id: str) -> None:
        with self._lock:
            self._sessions.pop(meeting_id, None)
