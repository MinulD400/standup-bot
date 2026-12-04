"""One standup for several people: each gets their own AI-led conversation, one after another.

Offers the same interface as StandupAgent, so there is one session and one combined report.
"""
from __future__ import annotations

from concurrent.futures import Future, ThreadPoolExecutor
from typing import Any, Callable

from app.agents.progress import step
from app.agents.conversation_agent import ChatModel, ConversationAgent
from app.agents.scripted_agent import ScriptedAgent
from app.integrations.jira_client import JiraSource
from app.schemas.standup import AgentTurn, ConversationState, ParticipantRef


_ahead = ThreadPoolExecutor(max_workers=4, thread_name_prefix="prepare")


class TeamAgent:
    def __init__(
        self,
        participants: list[ParticipantRef],
        jira: JiraSource | None,
        model: ChatModel,
        on_event: Callable[[str, dict[str, Any]], None] | None = None,
    ) -> None:
        self.participants = participants
        self._on_event = on_event

        def forward(kind: str, payload: dict[str, Any]) -> None:
            if on_event and kind != "state":  # each person's own state would hide the others
                on_event(kind, payload)

        self._agents = [ScriptedAgent(p, jira, model, on_event=forward) for p in participants]
        self.updates = {name: u for a in self._agents for name, u in a.updates.items()}
        self._index = 0
        self._preparing: dict[int, Future] = {}

    @property
    def _active(self) -> ConversationAgent | None:
        return self._agents[self._index] if self._index < len(self._agents) else None

    @property
    def current(self) -> ParticipantRef | None:
        return self._active.current if self._active else None

    @property
    def state(self) -> ConversationState:
        return self._active.state if self._active else ConversationState.SESSION_COMPLETE

    @property
    def jira_available(self) -> bool:
        return all(a.jira_available for a in self._agents)

    def known_keys(self) -> list[str]:
        return self._active.known_keys() if self._active else []

    def progress(self) -> dict[str, Any]:
        return {"completed": self._index, "total": len(self.participants), "current_index": self._index}

    def snapshot(self) -> dict[str, Any]:
        return {
            "state": self.state.value,
            "current_speaker": self.current.display_name if self.current else None,
            "progress": self.progress(),
            "jira_available": self.jira_available,
            "participants": [
                {
                    "name": p.display_name,
                    "status": "skipped" if self.updates[p.display_name].skipped
                    else "done" if i < self._index else "active" if i == self._index else "waiting",
                }
                for i, p in enumerate(self.participants)
            ],
        }

    def begin(self) -> AgentTurn:
        turn = self._agents[0].begin()
        self._prepare_next()
        self._emit_state()
        return turn

    def handle_utterance(self, speaker: str | None, text: str) -> AgentTurn:
        if self._active is None:
            return AgentTurn(state=self.state, ignored=True)
        self._prepare_next()  # runs while the current reply is being written
        turn = self._active.handle_utterance(speaker, text)
        if turn.complete:
            return self._next(turn.say)
        self._emit_state()
        return turn

    def skip(self) -> AgentTurn:
        if self._active is None:
            return AgentTurn(state=self.state, ignored=True)
        self.updates[self._active.current.display_name].skipped = True
        return self._next("Okay, let's move on.")

    def _next(self, say: str | None) -> AgentTurn:
        self._index += 1
        if self._active is None:
            self._emit_state()
            return AgentTurn(say=f"{say or ''} That's everyone. Thank you all.".strip(), state=self.state, complete=True)
        job = self._preparing.pop(self._index, None)
        if job:
            if not job.done():
                step(f"Searching Jira for {self._active.current.display_name}'s tickets")
            job.exception()  # wait for it; begin() reads again if it failed
        first = self._active.begin()
        self._prepare_next()
        self._emit_state()
        return first.model_copy(update={"say": f"{say or ''} {first.say}".strip()})

    def _prepare_next(self) -> None:
        index = self._index + 1
        if index < len(self._agents):
            job = self._preparing.get(index)
            if job is None or job.done():
                self._preparing[index] = _ahead.submit(self._agents[index].prepare)

    def _emit_state(self) -> None:
        if self._on_event:
            self._on_event("state", self.snapshot())
