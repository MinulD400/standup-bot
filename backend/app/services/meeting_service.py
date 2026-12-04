from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.standup_agent import StandupAgent
from app.integrations.teams_client import AdapterError, AdapterNotConfigured
from app.models.models import Meeting, Participant
from app.schemas.api import AdapterEventIn, MeetingCreate
from app.schemas.standup import AgentTurn, ConversationState, ParticipantRef, ParticipantUpdate
from app.services.container import Container
from app.services.errors import ConflictError, NotFoundError, ServiceUnavailableError
from app.services.session_service import StandupSession

log = logging.getLogger("dsa.meetings")


def create_meeting(db: Session, data: MeetingCreate) -> Meeting:
    meeting = Meeting(title=data.title, join_url=data.join_url, participant_ids=list(data.participant_ids))
    db.add(meeting)
    db.commit()
    db.refresh(meeting)
    return meeting


def get_meeting(db: Session, meeting_id: str) -> Meeting:
    meeting = db.get(Meeting, meeting_id)
    if meeting is None:
        raise NotFoundError("Meeting not found.")
    return meeting


def list_meetings(db: Session) -> list[Meeting]:
    return list(db.scalars(select(Meeting).order_by(Meeting.created_at.desc())))


def _participants_for(db: Session, meeting: Meeting) -> list[ParticipantRef]:
    query = select(Participant).where(Participant.active.is_(True)).order_by(Participant.id)
    if meeting.participant_ids:
        query = query.where(Participant.id.in_(meeting.participant_ids))
    return [ParticipantRef(display_name=p.display_name, jira_account_id=p.jira_account_id) for p in db.scalars(query)]


def session_snapshot(container: Container, meeting_id: str) -> dict | None:
    session = container.sessions.get(meeting_id)
    return session.agent.snapshot() if session else None


def request_join(container: Container, db: Session, meeting: Meeting) -> Meeting:
    if not meeting.join_url:
        raise ConflictError("This meeting has no Teams join URL.")
    try:
        result = container.adapter.request_join(meeting.id, meeting.join_url)
    except AdapterNotConfigured as exc:
        raise ServiceUnavailableError(str(exc)) from exc
    except AdapterError as exc:
        raise ServiceUnavailableError(str(exc)) from exc
    meeting.adapter_call_id = result.get("callId")
    meeting.status = "joining"
    db.commit()
    container.hub.publish(meeting.id, {"type": "meeting_status", "status": meeting.status})
    return meeting


def apply_adapter_event(container: Container, db: Session, meeting: Meeting, event: AdapterEventIn) -> Meeting:
    if event.type == "joined":
        meeting.status = "live" if container.sessions.get(meeting.id) else "joined"
        meeting.adapter_call_id = event.call_id or meeting.adapter_call_id
    elif event.type == "left":
        meeting.status = "completed" if meeting.status in ("live", "joined", "joining") else meeting.status
        meeting.ended_at = datetime.now(timezone.utc)
    elif event.type == "error":
        container.hub.publish(meeting.id, {"type": "adapter_error", "detail": event.detail or "Unknown adapter error"})
    db.commit()
    container.hub.publish(meeting.id, {"type": "meeting_status", "status": meeting.status})
    return meeting


def start_session(container: Container, db: Session, meeting: Meeting) -> AgentTurn:
    if meeting.status == "approved":
        raise ConflictError("This meeting has already been approved.")
    participants = _participants_for(db, meeting)

    def on_event(kind: str, payload: dict) -> None:
        container.hub.publish(meeting.id, {"type": kind, **payload})

    agent = StandupAgent(participants, container.jira, container.extractor, on_event=on_event)
    container.sessions.put(StandupSession(meeting_id=meeting.id, agent=agent))
    turn = agent.begin()
    meeting.status = "live"
    meeting.started_at = meeting.started_at or datetime.now(timezone.utc)
    db.commit()
    container.hub.publish(meeting.id, {"type": "meeting_status", "status": meeting.status})
    _speak_if_connected(container, meeting, turn)
    return turn


def handle_utterance(container: Container, db: Session, meeting: Meeting, speaker: str | None, text: str) -> AgentTurn:
    session = container.sessions.get(meeting.id)
    if session is None:
        raise ConflictError("The standup has not been started for this meeting.")
    with session.lock:
        turn = session.agent.handle_utterance(speaker, text)
    if turn.state == ConversationState.SESSION_COMPLETE and meeting.status != "completed":
        meeting.status = "completed"
        meeting.ended_at = datetime.now(timezone.utc)
        db.commit()
        container.hub.publish(meeting.id, {"type": "meeting_status", "status": meeting.status})
    return turn


def speak_turn(container: Container, meeting: Meeting, turn: AgentTurn) -> None:
    _speak_if_connected(container, meeting, turn)


def _speak_if_connected(container: Container, meeting: Meeting, turn: AgentTurn) -> None:
    if not (turn.say and meeting.adapter_call_id and container.adapter.configured):
        return
    try:
        container.adapter.speak(meeting.adapter_call_id, turn.say)
    except (AdapterError, AdapterNotConfigured) as exc:
        log.warning("Could not speak through the Teams adapter: %s", exc)


def get_updates(container: Container, meeting_id: str) -> list[ParticipantUpdate]:
    session = container.sessions.get(meeting_id)
    if session is None:
        raise NotFoundError("No active session data for this meeting (it may not have started, or was already approved).")
    return list(session.agent.updates.values())


def replace_update(container: Container, meeting_id: str, participant: str, update: ParticipantUpdate) -> ParticipantUpdate:
    session = container.sessions.get(meeting_id)
    if session is None or participant not in session.agent.updates:
        raise NotFoundError("Participant update not found.")
    update.participant = participant
    with session.lock:
        session.agent.updates[participant] = update
    container.hub.publish(meeting_id, {"type": "update", "participant": participant, "edited": True})
    return update
