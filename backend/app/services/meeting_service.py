from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.agents.conversation_agent import ConversationAgent
from app.agents.scripted_agent import ScriptedAgent
from app.agents.standup_agent import StandupAgent
from app.agents.team_agent import TeamAgent
from app.integrations.teams_client import AdapterError, AdapterNotConfigured
from app.models.models import Meeting, Participant, Report
from app.schemas.api import AdapterEventIn, MeetingCreate
from app.schemas.standup import AgentTurn, ConversationState, ParticipantRef, ParticipantUpdate
from app.services import report_service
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


def delete_meeting(container: Container, db: Session, meeting_id: str) -> None:
    meeting = get_meeting(db, meeting_id)
    container.sessions.pop(meeting_id, None)
    db.execute(delete(Report).where(Report.meeting_id == meeting_id))
    db.delete(meeting)
    db.commit()


def clear_meetings(container: Container, db: Session) -> int:
    container.sessions.clear()
    container.reports.clear()
    db.execute(delete(Report))
    result = db.execute(delete(Meeting))
    db.commit()
    return int(result.rowcount or 0)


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
    if meeting.status == "joining":
        # A second request would send a second bot and lose track of the first.
        raise ConflictError("A bot has already been asked to join. Create a new session to send another.")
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

    # Without a Teams link the AI leads, one person at a time. Teams meetings keep the fixed questions.
    if container.writer is not None and participants and not meeting.join_url:
        agent = (
            ScriptedAgent(participants[0], container.jira, container.writer, on_event=on_event)
            if len(participants) == 1
            else TeamAgent(participants, container.jira, container.writer, on_event=on_event)
        )
        turn = agent.begin()
    else:
        agent = StandupAgent(participants, container.jira, container.extractor, on_event=on_event)
        turn = _word(container, agent.begin())
    container.sessions.put(StandupSession(meeting_id=meeting.id, agent=agent))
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
    if not isinstance(session.agent, (ConversationAgent, TeamAgent)):  # its words already come from the AI
        turn = _word(container, turn, heard=text)
    _complete_if_over(container, db, meeting, turn)
    report_service.save_record(container, db, meeting)
    return turn


def skip_current(container: Container, db: Session, meeting: Meeting) -> AgentTurn:
    """Move past the person whose turn it is."""
    session = container.sessions.get(meeting.id)
    if session is None:
        raise ConflictError("The standup has not been started for this meeting.")
    with session.lock:
        agent = session.agent
        if isinstance(agent, TeamAgent):
            turn = agent.skip()
        elif isinstance(agent, ConversationAgent):  # only one person, so skipping them ends it
            agent.updates[agent.current.display_name].skipped = True
            turn = agent.handle_utterance(None, "goodbye")
        else:
            turn = agent.handle_utterance(None, "skip")
    _complete_if_over(container, db, meeting, turn)
    report_service.save_record(container, db, meeting)
    return turn


def _complete_if_over(container: Container, db: Session, meeting: Meeting, turn: AgentTurn) -> None:
    if turn.state == ConversationState.SESSION_COMPLETE and meeting.status != "completed":
        meeting.status = "completed"
        meeting.ended_at = datetime.now(timezone.utc)
        db.commit()
        container.hub.publish(meeting.id, {"type": "meeting_status", "status": meeting.status})
        report_service.save_draft(container, meeting)  # the organiser sees it straight away


def _word(container: Container, turn: AgentTurn, heard: str | None = None) -> AgentTurn:
    """Let the AI model phrase the next line, when one is configured."""
    if container.writer is None or not turn.say:
        return turn
    return turn.model_copy(update={"say": container.writer.say(turn.say, heard)})


def speak_turn(container: Container, meeting: Meeting, turn: AgentTurn) -> None:
    _speak_if_connected(container, meeting, turn)


def _speak_if_connected(container: Container, meeting: Meeting, turn: AgentTurn) -> None:
    if not (turn.say and meeting.adapter_call_id and container.adapter.configured):
        return
    try:
        container.adapter.speak(meeting.adapter_call_id, turn.say)
    except (AdapterError, AdapterNotConfigured) as exc:
        log.warning("Could not speak through the Teams adapter: %s", exc)
        publish_turn(container, meeting.id, "silent", turn.say)
    else:
        publish_turn(container, meeting.id, "bot", turn.say)


def publish_turn(container: Container, meeting_id: str, who: str, text: str | None = None) -> None:
    """Tell the dashboard whose turn it is. Only the assistant's own lines are ever included."""
    container.hub.publish(meeting_id, {"type": "turn", "who": who, "text": text})


def user_started_speaking(container: Container, meeting: Meeting) -> None:
    """Stop the bot so it does not talk over the participant."""
    publish_turn(container, meeting.id, "user")
    stop = getattr(container.adapter, "stop_speaking", None)
    if stop and meeting.adapter_call_id and container.adapter.configured:
        try:
            stop(meeting.adapter_call_id)
        except (AdapterError, AdapterNotConfigured) as exc:
            log.warning("Could not stop the bot's audio: %s", exc)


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
